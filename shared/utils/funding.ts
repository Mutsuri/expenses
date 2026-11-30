// โอนไปจ่ายบัตร: บอกว่าโอนก้อนไหนจ่ายของรายการไหน
// เก็บในหมวดของรายการโอน 'card-fund@<วันสรุปยอด>#<id รายการบนบัตร>,<id>' จึงไม่ต้องเพิ่มคอลัมน์ในชีต
import { ignoreCashShare, isCardFund, isCash, isCredit, ownAmount, type Account, type Transaction } from './stats'

/** id รายการบนบัตรที่โอนก้อนนี้จ่าย (ไม่ได้เลือก = ว่าง) */
export const fundItemIds = (category: string): string[] => category.split('#')[1]?.split(',').filter(Boolean) ?? []

/** หมวดของโอนไปจ่ายบัตร พร้อมรายการที่เลือก (แทนที่รายการเดิมในหมวด) */
export function withFundItems(category: string, ids: readonly string[]): string {
  const base = category.split('#')[0]!
  return ids.length ? `${base}#${ids.join(',')}` : base
}

/** วันสรุปยอดของโอนไปจ่ายบัตร */
export const fundStatementOf = (category: string) => category.split('#')[0]!.split('@')[1] ?? ''

export interface FundItem {
  tx: Transaction
  /** เงินที่ต้องเตรียมจ่ายของรายการนี้: หัก CashBack และช่วยออกที่คืนเข้าธนาคารแล้ว */
  need: number
  funded: number
  /** โอนที่กันเงินให้รายการนี้ */
  sources: { fund: Transaction; amount: number }[]
}

export interface Funding {
  items: Map<string, FundItem>
  /** โอนแต่ละก้อนจ่ายของรายการไหนเท่าไร */
  byFund: Map<string, { item: FundItem; amount: number }[]>
}

/**
 * จับคู่โอนกับรายการบนบัตร รายการเดียวรับได้หลายโอน โอนเดียวจ่ายได้หลายรายการ
 * ในโอนก้อนเดียวให้รายการที่พึ่งโอนก้อนนี้ก้อนเดียวก่อน ที่เหลือค่อยให้รายการที่มีโอนก้อนอื่นช่วยจ่าย
 * txs = รายการที่หัก CashBack แล้ว (netCashback)
 */
export function cardFunding(txs: Transaction[], accounts: readonly Account[]): Funding {
  const idsOf = (fn: (a: Account) => boolean) => new Set(accounts.filter(fn).map((a) => a.id))
  const cards = idsOf(isCredit)
  const items = new Map<string, FundItem>()
  for (const tx of ignoreCashShare(txs, cards, idsOf(isCash))) {
    if (tx.type !== 'expense' || !cards.has(tx.accountId)) continue
    const own = ownAmount(tx)
    const back = (tx.refunds ?? []).reduce((s, r) => s + r.amount, 0)
    items.set(tx.id, { tx, need: own + Math.max(0, tx.amount - own - back), funded: 0, sources: [] })
  }

  const funds = txs
    .filter((t) => isCardFund(t))
    .map((fund) => ({ fund, ids: [...new Set(fundItemIds(fund.category))].filter((id) => items.has(id)) }))
    .filter((f) => f.ids.length)
    .sort((a, b) => (a.fund.date === b.fund.date ? a.fund.createdAt - b.fund.createdAt : a.fund.date < b.fund.date ? -1 : 1))
  const refs = new Map<string, number>()
  for (const f of funds) for (const id of f.ids) refs.set(id, (refs.get(id) ?? 0) + 1)

  const byFund: Funding['byFund'] = new Map()
  for (const { fund, ids } of funds) {
    let left = fund.amount
    const parts: { item: FundItem; amount: number }[] = []
    for (const id of [...ids].sort((a, b) => refs.get(a)! - refs.get(b)!)) {
      const item = items.get(id)!
      const amount = Math.min(left, item.need - item.funded)
      if (amount <= 0) continue
      left -= amount
      item.funded += amount
      item.sources.push({ fund, amount })
      parts.push({ item, amount })
    }
    byFund.set(fund.id, parts)
  }
  return { items, byFund }
}
