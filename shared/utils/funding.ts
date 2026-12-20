// โอนไปจ่ายบัตร: บอกว่าโอนก้อนไหนจ่ายของรายการไหน
// เก็บในหมวดของรายการโอน 'card-fund@<วันสรุปยอด>#<id รายการบนบัตร>,<id>' จึงไม่ต้องเพิ่มคอลัมน์ในชีต
import { SAVINGS } from './categories'
import { cardRefunds, ignoreCashShare, isCardFund, isCash, isCredit, ownAmount, statementOfDate, type Account, type Earmarks, type Refund, type Transaction } from './stats'

/** id รายการบนบัตรที่โอนก้อนนี้จ่าย (ไม่ได้เลือก = ว่าง) */
export const fundItemIds = (category: string): string[] => category.split('#')[1]?.split(',').filter((id) => id && id !== SAVINGS) ?? []

/** หมวดของโอนไปจ่ายบัตร พร้อมรายการที่เลือก (แทนที่รายการเดิมในหมวด) */
export function withFundItems(category: string, ids: readonly string[]): string {
  const base = category.split('#')[0]!
  return ids.length ? `${base}#${ids.join(',')}` : base
}

/** ติดหรือเอาออกว่าโอนนี้ซื้อของโดยหักจากเงินเดิม (รายการที่เลือกไว้ยังอยู่) */
export const withSavings = (category: string, on: boolean): string => withFundItems(category, [...(on ? [SAVINGS] : []), ...fundItemIds(category)])

/** รายการบนบัตรที่รายรับก้อนนี้เอาไปจ่าย เช่น ขายของเก่าไปซื้อของใหม่ ('' = ไม่ได้เอาไปจ่ายบัตร) */
export const incomeItemOf = (t: Pick<Transaction, 'type' | 'refunds'>): string => (t.type === 'income' && t.refunds?.[0]?.forItem) || ''

/** วันสรุปยอดของโอนไปจ่ายบัตร */
export const fundStatementOf = (category: string) => category.split('#')[0]!.split('@')[1] ?? ''

export interface FundItem {
  tx: Transaction
  /** เงินที่ต้องเตรียมจ่ายของรายการนี้: หัก CashBack และช่วยออกที่คืนเข้าธนาคารไว้จ่ายบัตรแล้ว */
  need: number
  funded: number
  /** โอน รายรับ หรือเงินคืนของรายการอื่น ที่กันเงินให้รายการนี้ (เงินก้อนเดิมที่ย้ายบัญชีต่อนับที่ต้นทางที่เดียว) */
  sources: { fund: Transaction; accountId: string; pocket?: string; amount: number }[]
  /** เงินที่กันแล้วอยู่บัญชีไหนเท่าไร */
  held: Map<string, number>
}

export interface Funding extends Earmarks {
  items: Map<string, FundItem>
  /** โอน (หรือรายรับ) แต่ละก้อนจ่ายของรายการไหนเท่าไร */
  byFund: Map<string, { item: FundItem; amount: number }[]>
}

/**
 * จับคู่โอนกับรายการบนบัตร รายการเดียวรับได้หลายโอน โอนเดียวจ่ายได้หลายรายการ
 * ในโอนก้อนเดียวให้รายการที่พึ่งโอนก้อนนี้ก้อนเดียวก่อน ที่เหลือค่อยให้รายการที่มีโอนก้อนอื่นช่วยจ่าย
 * รายรับที่เอาไปจ่ายของบนบัตรนับก่อนโอนของวันเดียวกัน โอนต่อจากบัญชีที่กันเงินไว้แล้วเป็นการย้ายที่ ไม่ใช่กันเพิ่ม
 * txs = รายการที่หัก CashBack แล้ว (netCashback)
 */
export function cardFunding(txs: Transaction[], accounts: readonly Account[]): Funding {
  const idsOf = (fn: (a: Account) => boolean) => new Set(accounts.filter(fn).map((a) => a.id))
  const cards = idsOf(isCredit)
  const items = new Map<string, FundItem>()
  const view = ignoreCashShare(txs, cards, idsOf(isCash)).filter((t) => t.type === 'expense' && cards.has(t.accountId))
  const ids = new Set(view.map((t) => t.id))
  // เงินคืนที่เลือกไว้จ่ายของรายการอื่น ไม่ได้หักจากรายการที่ได้เงินคืน
  const forOther = (tx: Transaction, r: Refund) => (r.forItem && r.forItem !== tx.id && ids.has(r.forItem) ? r.forItem : '')
  const moved: { to: string; tx: Transaction; refund: Refund }[] = []
  for (const tx of view) {
    const own = ownAmount(tx)
    let back = 0
    for (const r of cardRefunds(tx).refunds ?? []) {
      const to = forOther(tx, r)
      if (to) moved.push({ to, tx, refund: r })
      else back += r.amount
    }
    items.set(tx.id, { tx, need: own + Math.max(0, tx.amount - own - back), funded: 0, sources: [], held: new Map() })
  }
  const hold = (item: FundItem, accountId: string, amount: number) => item.held.set(accountId, (item.held.get(accountId) ?? 0) + amount)
  for (const { to, tx, refund } of moved) {
    const item = items.get(to)!
    const amount = Math.min(refund.amount, item.need - item.funded)
    if (amount <= 0) continue
    item.funded += amount
    item.sources.push({ fund: tx, accountId: refund.accountId, pocket: refund.pocket, amount })
    hold(item, refund.accountId, amount)
  }

  const funds = txs
    .filter((t) => isCardFund(t) || incomeItemOf(t))
    .map((fund) => ({ fund, ids: [...new Set(isCardFund(fund) ? fundItemIds(fund.category) : [incomeItemOf(fund)])].filter((id) => items.has(id)) }))
    .filter((f) => f.ids.length)
    .sort((a, b) =>
      a.fund.date !== b.fund.date ? (a.fund.date < b.fund.date ? -1 : 1) : Number(isCardFund(a.fund)) - Number(isCardFund(b.fund)) || a.fund.createdAt - b.fund.createdAt,
    )
  const refs = new Map<string, number>()
  for (const f of funds) for (const id of f.ids) refs.set(id, (refs.get(id) ?? 0) + 1)

  const byFund: Funding['byFund'] = new Map()
  const income = new Map<string, { statement: string; amount: number }>()
  const relayed = new Map<string, number>()
  for (const { fund, ids } of funds) {
    let left = fund.amount
    const parts: { item: FundItem; amount: number }[] = []
    for (const id of [...ids].sort((a, b) => refs.get(a)! - refs.get(b)!)) {
      const item = items.get(id)!
      const here = item.held.get(fund.accountId) ?? 0
      const transfer = fund.type === 'transfer'
      const amount = Math.min(left, item.need - item.funded + (transfer ? here : 0))
      if (amount <= 0) continue
      left -= amount
      const relay = transfer ? Math.min(here, amount) : 0
      const added = amount - relay
      item.funded += added
      if (added) item.sources.push({ fund, accountId: fund.accountId, pocket: fund.pocket, amount: added })
      if (relay) {
        hold(item, fund.accountId, -relay)
        relayed.set(fund.id, (relayed.get(fund.id) ?? 0) + relay)
      }
      hold(item, transfer ? fund.toAccountId! : fund.accountId, amount)
      if (!transfer) income.set(fund.id, { statement: statementOfDate(item.tx.date), amount })
      parts.push({ item, amount })
    }
    byFund.set(fund.id, parts)
  }
  return { items, byFund, income, relayed }
}
