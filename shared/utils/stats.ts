import { CARD_FUND, CARD_PAY, REIMBURSE, SAVINGS, TRANSFER_IN, TRANSFER_OUT, type TxType } from './categories'
import type { Cycle } from './cycle'

export interface Account {
  id: string
  bankId: string
  name: string
  /** เลขบัญชี 4 ตัวท้าย (ไม่บังคับ) */
  last4: string
  /** ยอดเงินตอนเริ่มใช้แอป (สตางค์) */
  openingBalance: number
  /** บัญชีรับเงินเดือน (มีได้บัญชีเดียว) */
  salary?: boolean
  pockets?: Pocket[]
  createdAt: number
  /** เวลาแก้ไขล่าสุด ใช้ตัดสินตอน sync */
  updatedAt: number
}

export interface Pocket {
  id: string
  name: string
  main?: boolean
  /** ขึ้นรอบใหม่ ย้ายเงินที่เหลือไปกระเป๋านี้อัตโนมัติ ตั้งแต่รอบที่เริ่มหลัง sweepSince */
  sweepTo?: string
  sweepSince?: string
  /** บัญชีนี้เป็นบัญชีจ่ายบัตร (เก็บที่กระเป๋าหลัก จึงไม่ต้องเพิ่มคอลัมน์ในชีต) ดู withCardPayer */
  forCards?: boolean
}

/** โอนระหว่างบัญชีของตัวเอง ไม่นับเป็นรายรับหรือรายจ่าย */
export type TxKind = TxType | 'transfer'

export interface Transaction {
  id: string
  /** บัญชีของรายการ (ถ้าเป็นการโอน คือบัญชีต้นทาง) */
  accountId: string
  /** บัญชีปลายทาง เฉพาะการโอน */
  toAccountId?: string
  type: TxKind
  /** สตางค์ เป็นบวกเสมอ */
  amount: number
  category: string
  date: string
  note: string
  shared?: number
  /** เงินคืนของรายจ่าย หรือรายรับที่เอาไปจ่ายของบนบัตร (ก้อนเดียวเท่ายอดรายรับ ระบุ forItem) */
  refunds?: Refund[]
  /** CashBack ที่หักออกจาก amount แล้ว: มีเฉพาะรายการที่ผ่าน netCashback ใช้แสดงผล ไม่บันทึก */
  cashback?: number
  /** รายการที่แอปสร้างให้ (ย้ายเงินเหลืออัตโนมัติ) แก้ไขไม่ได้ ไม่บันทึก */
  auto?: boolean
  /** วันที่ใช้จัดเข้ารอบแทน txDate ปกติ และรายการเต็มของส่วนที่แบ่ง: มีเฉพาะรายการที่ผ่าน withBillCycles ไม่บันทึก */
  cycleDate?: string
  partOf?: { id: string; amount: number }
  pocket?: string
  /** กระเป๋าปลายทางการโอน หรือแบ่งหลายกระเป๋า '<กระเป๋า>=<สตางค์>,<กระเป๋า>=<สตางค์>' */
  toPocket?: string
  createdAt: number
  updatedAt: number
}

export interface Refund {
  accountId: string
  pocket?: string
  amount: number
  /** เงินคืนของรายการบนบัตร: ไว้จ่ายบัตรไหม (ไม่ระบุ = ใช่) */
  forCard?: boolean
  /** ไว้จ่ายของรายการบนบัตรอื่น (ไม่ระบุ = รายการที่ได้เงินคืนนี้) */
  forItem?: string
}

export const pocketsOf = (a?: Pick<Account, 'pockets'>): Pocket[] => (a?.pockets && a.pockets.length >= 2 ? a.pockets : [])

/** บัญชีพักเงินไว้จ่ายบัตรเครดิต (มีได้บัญชีเดียว) */
export const isCardPayer = (a: Account): boolean => inOverview(a) && !!a.pockets?.some((p) => p.forCards)

/** ตั้งหรือเลิกเป็นบัญชีจ่ายบัตร: บัญชีที่ไม่แยกกระเป๋าเก็บเป็นกระเป๋าเดียวที่ซ่อนอยู่ (pocketsOf ไม่นับ) */
export function withCardPayer(pockets: readonly Pocket[] | undefined, on: boolean): Pocket[] | undefined {
  const list = (pockets ?? []).map((p) => {
    const { forCards: _, ...rest } = p
    return rest as Pocket
  })
  if (list.length < 2) return on ? [{ id: 'main', name: '', main: true, forCards: true }] : undefined
  if (!on) return list
  const main = Math.max(0, list.findIndex((p) => p.main))
  return list.map((p, i) => (i === main ? { ...p, forCards: true } : p))
}

export function resolvePocket(account: Pick<Account, 'pockets'>, pocket?: string): string {
  const list = pocketsOf(account)
  if (!list.length) return ''
  return list.some((p) => p.id === pocket) ? pocket! : (list.find((p) => p.main) ?? list[0]!).id
}

export const isSplitPocket = (toPocket?: string) => !!toPocket?.includes('=')
export const joinPockets = (parts: { pocket: string; amount: number }[]) => parts.map((p) => `${p.pocket}=${p.amount}`).join(',')

/** เงินโอนเข้าบัญชีนี้ลงกระเป๋าไหนเท่าไร (รวมกันเท่ายอดโอนเสมอ ส่วนที่ไม่ลงตัวอยู่กระเป๋าแรก) */
export function toPocketParts(t: Pick<Transaction, 'amount' | 'toPocket'>, account: Pick<Account, 'pockets'>): { pocket: string; amount: number }[] {
  if (!isSplitPocket(t.toPocket)) return [{ pocket: resolvePocket(account, t.toPocket), amount: t.amount }]
  const parts = t.toPocket!.split(',').map((x) => {
    const [pocket, amount] = x.split('=')
    return { pocket: resolvePocket(account, pocket), amount: Number(amount) || 0 }
  })
  parts[0]!.amount += t.amount - parts.reduce((s, p) => s + p.amount, 0)
  return parts
}
const toPocketAmount = (t: Transaction, account: Account, pocketId: string) =>
  toPocketParts(t, account).reduce((s, p) => (p.pocket === pocketId ? s + p.amount : s), 0)

export function pocketAmount(t: Transaction, account: Account, pocketId: string): number {
  const at = (p?: string) => resolvePocket(account, p) === pocketId
  if (t.type === 'transfer') {
    let v = 0
    if (t.accountId === account.id && at(t.pocket)) v -= t.amount
    if (t.toAccountId === account.id) v += toPocketAmount(t, account, pocketId)
    return v
  }
  let v = t.accountId === account.id && at(t.pocket) ? (t.type === 'income' ? t.amount : -t.amount) : 0
  if (t.type === 'expense') v += (t.refunds ?? []).reduce((s, r) => (r.accountId === account.id && at(r.pocket) ? s + r.amount : s), 0)
  return v
}

export function touchesPocket(t: Transaction, account: Account, pocketId: string): boolean {
  const at = (p?: string) => resolvePocket(account, p) === pocketId
  if (t.accountId === account.id && at(t.pocket)) return true
  if (t.type === 'transfer') return t.toAccountId === account.id && toPocketAmount(t, account, pocketId) !== 0
  return t.type === 'expense' && !!t.refunds?.some((r) => r.accountId === account.id && at(r.pocket))
}

export function pocketBalance(account: Account, txs: Transaction[], pocketId: string, upTo?: string): number {
  let total = resolvePocket(account) === pocketId ? account.openingBalance : 0
  for (const t of txs) if (!upTo || t.date <= upTo) total += pocketAmount(t, account, pocketId)
  return total
}

export const isPocketMove = (t: Pick<Transaction, 'type' | 'accountId' | 'toAccountId'>) =>
  t.type === 'transfer' && t.accountId === t.toAccountId

export const ownAmount = (t: Pick<Transaction, 'type' | 'amount' | 'shared'>) =>
  t.type === 'expense' ? t.amount - Math.min(t.shared ?? 0, t.amount) : t.amount

export const refundIn = (t: Transaction, ids: ReadonlySet<string>) =>
  t.type === 'expense' ? (t.refunds ?? []).reduce((s, r) => (ids.has(r.accountId) ? s + r.amount : s), 0) : 0

/** เฉพาะเงินคืนที่ไว้จ่ายบัตร */
export const cardRefunds = (t: Transaction): Transaction => ({ ...t, refunds: t.refunds?.filter((r) => r.forCard !== false) })

export const refundFor = (t: Transaction, accountId: string) => refundIn(t, new Set([accountId]))

export const EXTRA_INCOME = 'other-inc'

export function refundExtraIn(t: Transaction, ids: ReadonlySet<string>): number {
  if (t.type !== 'expense' || !t.refunds?.length) return 0
  let covered = Math.min(t.shared ?? 0, t.amount)
  let extra = 0
  for (const r of t.refunds) {
    const back = Math.min(r.amount, covered)
    covered -= back
    if (ids.has(r.accountId)) extra += r.amount - back
  }
  return extra
}

export const refundExtraFor = (t: Transaction, accountId: string) => refundExtraIn(t, new Set([accountId]))

export type Cover = ReadonlyMap<string, number>

export const isReimburse = (t: Pick<Transaction, 'type' | 'category'>) => t.type === 'income' && t.category === REIMBURSE

export const coveredOf = (t: Transaction, cover?: Cover) => (isCardPay(t) ? Math.min(cover?.get(t.id) ?? 0, t.amount) : 0)

export const groupAmountOf = (t: Transaction, _as: TxType, _ids: ReadonlySet<string>, cover?: Cover) =>
  isCardPay(t) ? t.amount - coveredOf(t, cover) : ownAmount(t)

/** วันสรุปยอดของบิลที่รายการบนบัตรวันนี้อยู่ */
export const statementOfDate = (date: string) => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, d > 25 ? m : m - 1, 25)).toISOString().slice(0, 10)
}

export function cardPayCover(all: Transaction[]): Map<string, number> {
  const left = new Map<string, number>()
  for (const t of all) {
    if (t.type !== 'expense' || !t.shared) continue
    const key = `${t.accountId}@${statementOfDate(t.date)}`
    left.set(key, (left.get(key) ?? 0) + Math.min(t.shared, t.amount))
  }
  const cover = new Map<string, number>()
  if (!left.size) return cover
  const pays = all
    .filter((t) => isCardPay(t) && t.toAccountId)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
  for (const t of pays) {
    const key = `${t.toAccountId}@${billOf(t)}`
    const rest = left.get(key) ?? 0
    if (rest <= 0) continue
    const used = Math.min(rest, t.amount)
    left.set(key, rest - used)
    cover.set(t.id, used)
  }
  return cover
}

export interface CycleSummary {
  income: number
  expense: number
  /** รายรับ − รายจ่าย */
  net: number
  /** ยอดคงเหลือ ณ วันสุดท้ายของรอบ */
  closing: number
  /** บัตรเครดิตได้รับชำระ (ไม่ใช่รายรับของบัตร) ฝั่งบัญชีที่จ่ายนับเป็นรายจ่ายหมวดชำระบัตรแทน */
  cardPay: number
  /** เงินเข้า − ออกที่ไม่นับเป็นรายรับ/รายจ่าย (ช่วยออก/ได้คืน) แต่ทำให้ยอดคงเหลือเปลี่ยน */
  moved: number
  refunded: number
  /** โอนจากบัญชีเงินเดือนไปซื้อของ หักจากเงินเดิม (ไม่อยู่ในรายจ่าย แต่อยู่ใน moved) */
  savings: number
  byCategory: { type: TxType; category: string; amount: number }[]
}

/** โอนไปจ่ายบัตรเครดิต */
export const isCardPay = (t: Pick<Transaction, 'type' | 'category'>) => t.type === 'transfer' && t.category.startsWith(CARD_PAY)

/** โอนระหว่างบัญชีเพื่อเอาไปจ่ายบัตร (นับรอบเดียวกับบิล) */
export const isCardFund = (t: Pick<Transaction, 'type' | 'category'>) => t.type === 'transfer' && t.category.startsWith(CARD_FUND)

/** โอนไปซื้อของโดยหักจากเงินเดิม (มีผลเฉพาะบัญชีเงินเดือนที่โอนออก) */
export const isFromSavings = (t: Pick<Transaction, 'type' | 'category'>) =>
  t.type === 'transfer' && !!t.category.split('#')[1]?.split(',').includes(SAVINGS)

/**
 * วันที่ใช้จัดรายการเข้ารอบ: ชำระบัตร (และเงินที่โอนมาจ่ายบัตร)นับเป็นวันที่ 10 ของเดือนที่สรุปยอด (กลางรอบบัตร 26–25)
 * ให้อยู่รอบเดียวกับที่รูดบัตร ไม่ใช่รอบที่จ่าย (ของที่รูดวันเงินเดือนออกดู withBillCycles). รายการเก่าที่ไม่ได้เก็บวันสรุปยอด:
 * จ่ายวันที่ 1–15 = บิลเดือนก่อน, วันที่ 16 ขึ้นไป = บิลเดือนนี้
 */
export function txDate(t: Transaction): string {
  if (!isCardPay(t) && !isCardFund(t)) return t.date
  return t.cycleDate ?? `${billOf(t).slice(0, 8)}10`
}

/** วันสรุปยอดของบิลที่ชำระ (หรือโอนเงินมาจ่าย) */
export function billOf(t: Transaction): string {
  const statement = t.category.split('#')[0]!.split('@')[1]
  if (statement) return `${statement.slice(0, 8)}25`
  const [y, m, d] = t.date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, d <= 15 ? m - 2 : m - 1, 25)).toISOString().slice(0, 10)
}

/** id ของรายการที่บันทึกไว้จริง (รายการที่แบ่งเข้าสองรอบใช้ของรายการเต็ม) */
export const sourceId = (t: Transaction) => t.partOf?.id ?? t.id

/** รายการนี้เกี่ยวกับบัญชีนี้ไหม (รวมเป็นปลายทางการโอน) */
export const involves = (t: Transaction, accountId: string) =>
  t.accountId === accountId || t.toAccountId === accountId || !!t.refunds?.some((r) => r.accountId === accountId)

/** เงินเข้า (+) หรือออก (−) ของบัญชีนี้จากรายการนี้ */
export function signedFor(t: Transaction, accountId: string): number {
  if (t.type === 'transfer') {
    if (isPocketMove(t)) return 0
    if (t.accountId === accountId) return -t.amount
    if (t.toAccountId === accountId) return t.amount
    return 0
  }
  if (t.accountId !== accountId) return refundFor(t, accountId)
  return t.type === 'income' ? t.amount : -t.amount + refundFor(t, accountId)
}

export function balanceOf(account: Account, txs: Transaction[], upTo?: string): number {
  let total = account.openingBalance
  for (const t of txs) {
    if (!upTo || t.date <= upTo) total += signedFor(t, account.id)
  }
  return total
}

export function inCycle(txs: Transaction[], c: Pick<Cycle, 'start' | 'end'>): Transaction[] {
  return txs.filter((t) => {
    const d = txDate(t)
    return d >= c.start && d <= c.end
  })
}

/**
 * สรุปรายการ ถ้าใส่ accountId จะคิดการโอนจากมุมของบัญชีนั้น:
 * โอนออก/ชำระบัตร/โอนไปจ่ายบัตร = รายจ่าย, รับโอน = รายรับ (จากบัญชีรับเงินเดือน = หมวด 'salary')
 * ย้ายระหว่างกระเป๋าในบัญชีเดียวกันไม่นับ, moved = ส่วนที่คนอื่นช่วยออก (เงินเข้า-ออกที่ไม่ใช่รายรับ/รายจ่าย)
 */
export function summarize(
  txs: Transaction[],
  closing: number,
  accountId?: string,
  salaryIds: ReadonlySet<string> = new Set(),
  cover?: Cover,
): CycleSummary {
  let income = 0
  let expense = 0
  let cardPay = 0
  let moved = 0
  let refunded = 0
  let savings = 0
  const cats = new Map<string, { type: TxType; category: string; amount: number }>()
  const addCat = (type: TxType, category: string, amount: number) => {
    if (!amount) return
    const key = `${type}:${category}`
    const row = cats.get(key) ?? { type, category, amount: 0 }
    row.amount += amount
    cats.set(key, row)
  }
  for (const t of txs) {
    if (t.type === 'transfer') {
      if (!accountId || isPocketMove(t)) continue
      if (isCardPay(t) && t.toAccountId === accountId) {
        cardPay += t.amount
        continue
      }
      if (isCardPay(t) && t.accountId === accountId) {
        const covered = coveredOf(t, cover)
        expense += t.amount - covered
        moved -= covered
        addCat('expense', CARD_PAY, t.amount - covered)
        continue
      }
      if (t.accountId === accountId && salaryIds.has(accountId) && isFromSavings(t)) {
        savings += t.amount
        moved -= t.amount
      } else if (t.toAccountId === accountId && salaryIds.has(t.accountId)) {
        income += t.amount
        addCat('income', isFromSavings(t) ? SAVINGS : 'salary', t.amount)
      } else if (isCardFund(t) && t.accountId === accountId) {
        // โอนไปจ่ายบัตร: มองจากบัญชีนี้คือเงินที่จ่ายออกไปแล้ว (ภาพรวมไม่นับ เพราะนับตอนรูดบัตรแล้ว)
        expense += t.amount
        addCat('expense', CARD_FUND, t.amount)
      } else if (isCardFund(t) && t.toAccountId === accountId) {
        income += t.amount
        addCat('income', CARD_FUND, t.amount)
      } else if (t.accountId === accountId) {
        // โอนระหว่างบัญชี: เป็นรายจ่ายของบัญชีที่โอนและรายรับของบัญชีที่รับ (ภาพรวมไม่นับ เพราะเป็นเงินของตัวเอง)
        expense += t.amount
        addCat('expense', TRANSFER_OUT, t.amount)
      } else if (t.toAccountId === accountId) {
        income += t.amount
        addCat('income', TRANSFER_IN, t.amount)
      }
      continue
    }
    if (accountId && t.accountId !== accountId) {
      const extra = refundExtraFor(t, accountId)
      const refund = refundFor(t, accountId) - extra
      refunded += refund
      moved += refund
      income += extra
      addCat('income', EXTRA_INCOME, extra)
      continue
    }
    if (accountId) {
      const extra = refundExtraFor(t, accountId)
      const refund = refundFor(t, accountId) - extra
      refunded += refund
      moved += refund
      income += extra
      addCat('income', EXTRA_INCOME, extra)
    }
    if (isReimburse(t)) {
      refunded += t.amount
      moved += t.amount
      continue
    }
    const own = ownAmount(t)
    if (t.type === 'income') income += own
    else {
      expense += own
      moved -= t.amount - own
    }
    addCat(t.type, t.category, own)
  }
  const byCategory = [...cats.values()].sort((a, b) => b.amount - a.amount)
  return { income, expense, net: income - expense, closing, byCategory, cardPay, moved, refunded, savings }
}

export const isCash = (a: Pick<Account, 'bankId'>) => a.bankId === 'cash'

/**
 * เงินสด: เงินที่คนช่วยออกให้มาเป็นเงินได้คืนทั้งก้อน ส่วนที่เกินยอดช่วยออกก็ไม่นับเป็นรายรับ (ยอดคงเหลือไม่เปลี่ยน)
 * txs = รายการชุดเดียวกับที่ใช้สรุป
 */
export function refundsWhole(s: CycleSummary, txs: Transaction[], accountId: string): CycleSummary {
  const extra = txs.reduce((sum, t) => sum + refundExtraFor(t, accountId), 0)
  if (!extra) return s
  const byCategory = s.byCategory
    .map((c) => (c.type === 'income' && c.category === EXTRA_INCOME ? { ...c, amount: c.amount - extra } : c))
    .filter((c) => c.amount)
    .sort((a, b) => b.amount - a.amount)
  return { ...s, income: s.income - extra, net: s.net - extra, moved: s.moved + extra, refunded: s.refunded + extra, byCategory }
}

/** ยอดรูดบัตรที่จ่ายเอง = ใช้ไป − คนอื่นช่วยออก − CashBack */
export function cardOwnSpend(txs: Transaction[], cardIds: ReadonlySet<string>): number {
  let own = 0
  for (const t of txs) {
    if (t.type === 'transfer' || !cardIds.has(t.accountId)) continue
    own += t.type === 'expense' ? ownAmount(t) : -t.amount
  }
  return own
}

/**
 * รายจ่ายรวมของภาพรวม: นับบัตรทันทีที่รูด จึงตัดหมวดชำระบัตรออกจากฝั่งบัญชี กันนับซ้ำตอนจ่ายบิล
 * bank = จ่ายจากบัญชี (ไม่รวมชำระบัตร)
 */
export function totalSpend(bank: CycleSummary, cardOwn: number): { bank: number; card: number; total: number } {
  const paid = bank.byCategory.find((c) => c.type === 'expense' && c.category === CARD_PAY)?.amount ?? 0
  const rest = bank.expense - paid
  return { bank: rest, card: cardOwn, total: rest + cardOwn }
}

/**
 * เงินยกมาของภาพรวม ณ ต้นรอบ: เงินในบัญชี − บัตรที่รูดไว้ก่อนรอบนี้แต่ยังไม่ได้จ่าย
 * (รายจ่ายนับตอนรูดไปแล้ว เงินส่วนนั้นจึงไม่ใช่เงินเหลือ) ชำระบัตรจัดเข้ารอบตาม txDate
 * accounts = บัญชีในภาพรวม + บัตรเครดิต
 */
export function carriedIn(accounts: Account[], txs: Transaction[], start: string): number {
  const before = txs.filter((t) => txDate(t) < start)
  return accounts.reduce((sum, a) => sum + balanceOf(a, before), 0)
}

/**
 * ภาพรวมไม่นับเงินสด: ช่วยออกของรายการในบัญชี/บัตร (cardIds) ที่ได้คืนเป็นเงินสดจึงนับเป็นส่วนที่จ่ายเอง
 * (เงินเข้าเงินสด ต้องโอนจากธนาคารไปจ่ายบัตรแทน)
 */
export function ignoreCashShare(txs: Transaction[], cardIds: ReadonlySet<string>, cashIds: ReadonlySet<string>): Transaction[] {
  return txs.map((t) => {
    if (t.type !== 'expense' || !cardIds.has(t.accountId) || !t.refunds?.some((r) => cashIds.has(r.accountId))) return t
    const shared = t.amount - ownAmount(t)
    let left = shared
    let cash = 0
    for (const r of t.refunds) {
      const back = Math.min(r.amount, left)
      left -= back
      if (cashIds.has(r.accountId)) cash += back
    }
    return { ...t, shared: shared - cash || undefined, refunds: t.refunds.filter((r) => !cashIds.has(r.accountId)) }
  })
}

/** ยอดช่วยออกของรายการบนบัตรที่ยังไม่ได้คืน */
export function sharedPending(txs: Transaction[], cardIds: ReadonlySet<string>): number {
  return txs.reduce((sum, t) => {
    if (t.type !== 'expense' || !cardIds.has(t.accountId)) return sum
    const back = (t.refunds ?? []).reduce((s, r) => s + r.amount, 0)
    return sum + Math.max(0, t.amount - ownAmount(t) - back)
  }, 0)
}

export interface Earmarks {
  /** รายรับที่เอาไปจ่ายของบนบัตร: บิลไหน เท่าไร */
  income: ReadonlyMap<string, { statement: string; amount: number }>
  /** โอนไปจ่ายบัตร: ส่วนที่เป็นเงินที่กันไว้ในบัญชีต้นทางอยู่แล้ว */
  relayed: ReadonlyMap<string, number>
}

/**
 * เงินในบัญชีภาพรวมที่กันไว้จ่ายบัตรแล้ว: โอนที่ติ๊ก "โอนไปจ่ายบัตรเครดิต" + ช่วยออกของรายการบนบัตรที่คืนเข้าบัญชี (ที่ติ๊กไว้จ่ายบัตร) − ที่จ่ายบิลไปแล้ว
 * คิดทีละบิล ไม่เกินยอดที่บิลนั้นยังค้าง (โอนเผื่อไว้เกินบิล ส่วนเกินเป็นเงินใช้ได้ตามปกติ)
 * earmarks = รายรับที่เอาไปจ่ายของบนบัตร และโอนที่ย้ายเงินที่กันไว้แล้วไปบัญชีอื่น (จาก cardFunding)
 */
export function cardReserve(txs: Transaction[], ids: ReadonlySet<string>, cardIds: ReadonlySet<string>, earmarks?: Earmarks): number {
  const bills = new Map<string, { kept: number; due: number }>()
  const bill = (key: string) => {
    const b = bills.get(key) ?? { kept: 0, due: 0 }
    bills.set(key, b)
    return b
  }
  const relays = new Map(earmarks?.relayed)
  for (const t of txs) {
    if (isCardFund(t)) {
      const b = bill(billOf(t))
      if (ids.has(t.toAccountId ?? '')) b.kept += t.amount
      // เงินที่กันไว้ในบัญชีต้นทางอยู่แล้ว ย้ายที่เฉย ๆ ไม่ใช่กันเพิ่ม
      const relay = Math.min(relays.get(sourceId(t)) ?? 0, t.amount)
      relays.set(sourceId(t), (relays.get(sourceId(t)) ?? 0) - relay)
      if (ids.has(t.accountId)) b.kept -= relay
    } else if (isCardPay(t)) {
      const b = bill(billOf(t))
      b.due -= t.amount
      if (ids.has(t.accountId)) b.kept -= t.amount
    } else if (t.type !== 'transfer' && cardIds.has(t.accountId)) {
      const b = bill(statementOfDate(t.date))
      b.due += t.type === 'expense' ? t.amount : -t.amount
      const kept = cardRefunds(t)
      b.kept += refundIn(kept, ids) - refundExtraIn(kept, ids)
    } else if (ids.has(t.accountId)) {
      const e = earmarks?.income.get(t.id)
      if (e) bill(e.statement).kept += e.amount
    }
  }
  return [...bills.values()].reduce((sum, b) => sum + Math.max(0, Math.min(b.kept, b.due)), 0)
}

/** รายการในมุมของกระเป๋าเดียว (null = ไม่อยู่กระเป๋านี้): โอนที่แบ่งหลายกระเป๋าเหลือเฉพาะส่วนของกระเป๋านี้ รวมทุกกระเป๋าเท่ากับทั้งบัญชี */
export function txInPocket(t: Transaction, account: Account, pocketId: string): Transaction | null {
  const at = (p?: string) => resolvePocket(account, p) === pocketId
  if (t.accountId === account.id) return at(t.pocket) ? t : null
  if (t.toAccountId === account.id) {
    const amount = toPocketAmount(t, account, pocketId)
    return amount ? (amount === t.amount ? t : { ...t, amount }) : null
  }
  return at(t.refunds?.find((r) => r.accountId === account.id)?.pocket) ? t : null
}

type Span = Pick<Cycle, 'start' | 'end'>

/**
 * โอนออกที่ใช้เงินเหลือของเดือนที่แล้ว: บัญชีใช้เงินยกมาก่อนตามลำดับวัน (บัญชีเงินเดือนกับบัตรเครดิตไม่คิด)
 * ฝั่งที่รับนับเป็นรายรับ "จากเดือนที่แล้ว" ฝั่งที่โอนไม่นับเป็นรายจ่าย เพราะเงินยกมาไม่ได้นับเป็นรายรับ
 */
export function carrySpent(sender: Account, txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>): { tx: Transaction; amount: number }[] {
  if (salaryIds.has(sender.id) || isCredit(sender)) return []
  const mine = txs.filter((t) => involves(t, sender.id))
  let left = Math.max(0, carriedIn([sender], mine, c.start))
  const found: { tx: Transaction; amount: number }[] = []
  const outs = inCycle(mine, c)
    .filter((t) => t.accountId === sender.id && signedFor(t, sender.id) < 0)
    .sort((a, b) => (a.date === b.date ? a.createdAt - b.createdAt : a.date < b.date ? -1 : 1))
  for (const t of outs) {
    const used = Math.min(left, -signedFor(t, sender.id))
    left -= used
    if (used && t.type === 'transfer' && !isCardFund(t) && !isCardPay(t)) found.push({ tx: t, amount: used })
  }
  return found
}

/** เงินที่บัญชีนี้รับโอนมาจากเงินเหลือเดือนที่แล้วของบัญชีอื่น */
export const carryTransfers = (account: Account, accounts: readonly Account[], txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>): { tx: Transaction; amount: number }[] =>
  accounts.filter((a) => a.id !== account.id).flatMap((a) => carrySpent(a, txs, c, salaryIds)).filter((x) => x.tx.toAccountId === account.id)
export const receivedFromCarry = (...args: Parameters<typeof carryTransfers>): number => carryTransfers(...args).reduce((s, x) => s + x.amount, 0)

/**
 * สรุปรอบของบัญชีเดียวสำหรับแสดงผล: เงินสดนับเงินได้คืนทั้งก้อน และโอนออกจากเงินเดือนที่แล้วไม่เป็นรายจ่าย
 * list = รายการในรอบ (ใส่เมื่อดูเฉพาะบางกระเป๋า)
 */
export function accountSummary(account: Account, txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>, cover?: Cover, list?: Transaction[]): CycleSummary {
  const mine = txs.filter((t) => involves(t, account.id))
  const shown = list ?? inCycle(mine, c)
  const base = summarize(shown, 0, account.id, salaryIds, cover)
  const s = isCash(account) ? refundsWhole(base, shown, account.id) : base
  const ids = new Set(shown.map((t) => t.id))
  const sent = carrySpent(account, mine, c, salaryIds).reduce((sum, x) => (ids.has(x.tx.id) ? sum + x.amount : sum), 0)
  if (!sent) return s
  const byCategory = s.byCategory
    .map((k) => (k.type === 'expense' && k.category === TRANSFER_OUT ? { ...k, amount: k.amount - sent } : k))
    .filter((k) => k.amount)
  return { ...s, expense: s.expense - sent, net: s.net + sent, moved: s.moved - sent, byCategory }
}

/** ส่วนที่ทำให้เหลือรอบนี้ตรงกับคงเหลือ: remain + bill + รับ + ได้คืน − จ่าย − advance = คงเหลือ */
export interface AccountRest {
  /** เงินเหลือสิ้นรอบก่อนตามวันที่จริง (ไม่รวมที่โอนออกไปแล้ว) */
  remain: number
  /** เงินที่โอนมาจ่ายบิลรอบก่อน − ที่จ่ายบิลไป หลังขึ้นรอบใหม่ (นับเป็นของรอบก่อน แต่เงินอยู่ในบัญชี) */
  bill: number
  /** เงินที่ออกแทนคนอื่น (จ่ายเต็ม แต่รายจ่ายนับเฉพาะส่วนตัวเอง) */
  advance: number
}

/** บัญชีเงินเดือนและบัตรเครดิตไม่คิด */
export function accountRest(account: Account, txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>, s: CycleSummary): AccountRest {
  if (salaryIds.has(account.id) || isCredit(account)) return { remain: 0, bill: 0, advance: 0 }
  const mine = txs.filter((t) => involves(t, account.id))
  const sent = carrySpent(account, mine, c, salaryIds).reduce((sum, x) => sum + x.amount, 0)
  const ended = balanceOf(account, mine.filter((t) => t.date < c.start))
  return { remain: ended - sent, bill: carriedIn([account], mine, c.start) - ended, advance: s.refunded - s.moved - sent }
}

/**
 * เงินจากเดือนที่แล้วของภาพรวม: เงินในบัญชี (carried = ผลรวมของแต่ละบัญชี) − บัตรที่รูดก่อนรอบนี้แต่ยังไม่จ่าย
 * รายจ่ายของบัตรนับไปในรอบก่อนแล้ว เงินที่กันไว้จ่ายจึงไม่ใช่เงินเหลือ
 */
export const unpaidBefore = (cards: Account[], txs: Transaction[], start: string): number => Math.max(0, -carriedIn(cards, txs, start))

/** เงินจากเดือนที่แล้วที่ไม่มีรายการให้ดู: ที่มาแต่ละก้อน */
export const restParts = (r: AccountRest): { label: string; value: number }[] =>
  [
    { label: 'เงินเหลือสิ้นรอบก่อน', value: r.remain },
    { label: r.bill > 0 ? 'เหลือจากโอนมาจ่ายบิล' : 'จ่ายบิลรอบก่อน', value: r.bill },
  ].filter((x) => x.value)

/** กระเป๋าใช้ประจำเดือน (กระเป๋าที่ตั้งย้ายเงินเหลือ): เงินเหลือจากโอนมาจ่ายบิลนับเป็นของกระเป๋านี้ */
export function billPocket(account: Account): string | undefined {
  const pockets = pocketsOf(account)
  return (pockets.find((p) => p.sweepTo) ?? pockets.find((p) => p.main) ?? pockets[0])?.id
}

/**
 * เงินจากเดือนที่แล้วที่อยู่ในบัญชี แยกตามกระเป๋า (ก่อนย้ายอัตโนมัติ) ไม่มีกระเป๋าแยกตามที่มา
 * เงินเหลือจากโอนมาจ่ายบิลนับเป็นของกระเป๋าใช้ประจำเดือน (กระเป๋าที่ตั้งย้ายเงินเหลือ)
 */
export function carryParts(account: Account, txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>, rest: AccountRest): { label: string; value: number }[] {
  const pockets = pocketsOf(account)
  const mine = txs.filter((t) => involves(t, account.id))
  const spent = carrySpent(account, mine, c, salaryIds)
  const ended = mine.filter((t) => t.date < c.start)
  const billTo = billPocket(account)
  const byPocket = pockets.map((p) => ({
    label: p.name,
    value: spent.reduce((s, x) => (resolvePocket(account, x.tx.pocket) === p.id ? s - x.amount : s), pocketBalance(account, ended, p.id)) + (p.id === billTo ? rest.bill : 0),
  }))
  const matches = byPocket.reduce((s, p) => s + p.value, 0) === rest.remain + rest.bill
  return (byPocket.length && matches ? byPocket : restParts(rest)).filter((p) => p.value)
}

/** ที่มาทั้งหมดของจากเดือนที่แล้ว รวมที่บัญชีอื่นโอนมา (lastIn): แยกตามกระเป๋าที่เข้า ไม่มีกระเป๋าแยกตามบัญชีที่โอน */
export function carrySources(
  account: Account, parts: { label: string; value: number }[], lastIn: { tx: Transaction; amount: number }[], nameOf: (accountId: string) => string,
): { label: string; value: number }[] {
  const pockets = pocketsOf(account)
  const sum = new Map(parts.map((p) => [p.label, p.value]))
  const add = (label: string, value: number) => sum.set(label, (sum.get(label) ?? 0) + value)
  for (const { tx, amount } of lastIn) {
    if (!pockets.length) {
      add(`โอนจาก${nameOf(tx.accountId)}`, amount)
      continue
    }
    let left = amount
    for (const p of toPocketParts(tx, account)) {
      const v = Math.min(left, p.amount)
      left -= v
      add(pockets.find((x) => x.id === p.pocket)?.name ?? '', v)
    }
  }
  return [...sum].map(([label, value]) => ({ label, value })).filter((p) => p.value)
}

/** หมวดของรายการเมื่อมองจากบัญชีเดียว (null = ไม่นับ) ตรงกับที่ summarize ใช้ ไว้ขยายดูรายการในหมวด */
export function accountCategoryOf(t: Transaction, accountId: string, salaryIds: ReadonlySet<string> = new Set()): { type: TxType; category: string } | null {
  const out = t.accountId === accountId
  if (t.type !== 'transfer') return out && !isReimburse(t) ? { type: t.type, category: t.category } : null
  if (isPocketMove(t) || (!out && t.toAccountId !== accountId)) return null
  if (isCardPay(t)) return out ? { type: 'expense', category: CARD_PAY } : null
  if (out && salaryIds.has(accountId) && isFromSavings(t)) return { type: 'expense', category: SAVINGS }
  if (!out && salaryIds.has(t.accountId)) return { type: 'income', category: isFromSavings(t) ? SAVINGS : 'salary' }
  if (isCardFund(t)) return { type: out ? 'expense' : 'income', category: CARD_FUND }
  return out ? { type: 'expense', category: TRANSFER_OUT } : { type: 'income', category: TRANSFER_IN }
}

/** เงินโอนไปจ่ายบัตรที่อยู่ในรายรับ/รายจ่ายของบัญชี (ไว้แสดงแยกเป็นยอดของตัวเอง) */
export function fundOf(s: CycleSummary): { in: number; out: number } {
  const of = (type: TxType) => s.byCategory.find((c) => c.type === type && c.category === CARD_FUND)?.amount ?? 0
  return { in: of('income'), out: of('expense') }
}

/** จัดกลุ่มรายการตามวัน ใหม่สุดก่อน ยอดสุทธิคิดจากมุมของบัญชี accountId */
export function groupByDay(txs: Transaction[], accountId: string): { date: string; items: Transaction[]; net: number }[] {
  const sorted = [...txs].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
  const groups: { date: string; items: Transaction[]; net: number }[] = []
  for (const t of sorted) {
    let g = groups[groups.length - 1]
    if (!g || g.date !== t.date) groups.push((g = { date: t.date, items: [], net: 0 }))
    g.items.push(t)
    g.net += signedFor(t, accountId)
  }
  return groups
}

export interface AccountOverview {
  account: Account
  /** รับ/จ่ายของบัญชีนี้ในรอบ (รวมเงินโอนเข้า-ออก) */
  summary: CycleSummary
}

/** บัตรเครดิต: จดได้แค่รายจ่าย แสดงยอดใช้ไปของรอบแทนยอดคงเหลือ */
export const isCredit = (a: Pick<Account, 'bankId'>) => a.bankId === 'credit'

/** ยอดค้างชำระของบัตรเครดิต ณ วันที่ upTo (รูดไป − CashBack − ชำระแล้ว สะสมทุกรอบ), ติดลบ = จ่ายเกิน */
export const cardDebt = (card: Account, txs: Transaction[], upTo: string) => -balanceOf(card, txs, upTo)

/** บัญชีที่นับในภาพรวม: ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต */
export const inOverview = (a: Account) => !a.salary && a.bankId !== 'cash' && !isCredit(a)

/**
 * หมวดของรายการเมื่อมองทั้งกลุ่มบัญชี (null = ไม่นับ): โอนระหว่างบัญชีของตัวเองไม่นับ ไม่ว่าจะอยู่ในกลุ่มหรือไม่
 * ยกเว้นรับโอนจากบัญชีรับเงินเดือน = รายรับหมวด 'salary' หรือ 'savings' ถ้าเป็นเงินเดิมไว้ซื้อของ (เหมือนมุมของแต่ละบัญชีใน summarize)
 */
export function groupCategoryOf(
  t: Transaction,
  ids: ReadonlySet<string>,
  salaryIds: ReadonlySet<string> = new Set(),
): { type: TxType; category: string } | null {
  const fromIn = ids.has(t.accountId)
  // ชำระบัตร: รายจ่ายของกลุ่มที่จ่าย, ไม่ใช่รายรับของกลุ่มบัตร
  if (isCardPay(t)) return fromIn && !ids.has(t.toAccountId ?? '') ? { type: 'expense', category: CARD_PAY } : null
  if (t.type !== 'transfer') return fromIn && !isReimburse(t) ? { type: t.type, category: t.category } : null
  const toIn = !!t.toAccountId && ids.has(t.toAccountId)
  if (fromIn === toIn) return null
  // เงินเข้า-ออกกลุ่ม (เช่น ถอนเป็นเงินสด โอนคืนบัญชีเงินเดือน) นับเป็นรับ/จ่าย ยอดรวมจึงตรงกับเงินในบัญชี
  if (toIn) return { type: 'income', category: !salaryIds.has(t.accountId) ? TRANSFER_IN : isFromSavings(t) ? SAVINGS : 'salary' }
  return { type: 'expense', category: TRANSFER_OUT }
}

/**
 * ส่วนของเงินเหลือเดือนที่แล้วที่ข้ามกลุ่ม (ภาพรวมนับไว้ในจากเดือนที่แล้วแล้ว ไม่ใช่รับ/จ่ายของรอบ)
 * out = บัญชีในกลุ่มโอนเงินเดือนที่แล้วออกไปนอกกลุ่ม, in = บัญชีนอกกลุ่มโอนเงินเดือนที่แล้วเข้ามา
 */
export function groupCarryCross(group: readonly Account[], all: readonly Account[], txs: Transaction[], c: Span, salaryIds: ReadonlySet<string>): { out: number; in: number } {
  const ids = new Set(group.map((a) => a.id))
  const sum = (list: { tx: Transaction; amount: number }[], keep: (t: Transaction) => boolean) => list.reduce((s, x) => (keep(x.tx) ? s + x.amount : s), 0)
  return {
    out: group.reduce((s, a) => s + sum(carrySpent(a, txs, c, salaryIds), (t) => !ids.has(t.toAccountId ?? '')), 0),
    in: all.filter((a) => !ids.has(a.id)).reduce((s, a) => s + sum(carrySpent(a, txs, c, salaryIds), (t) => ids.has(t.toAccountId ?? '')), 0),
  }
}

/** หักส่วนที่เป็นเงินเดือนที่แล้วออกจากรับ/จ่ายของกลุ่ม */
export function withoutCarryCross(s: CycleSummary, cross: { out: number; in: number }): CycleSummary {
  if (!cross.out && !cross.in) return s
  const byCategory = s.byCategory
    .map((k) => (k.category === TRANSFER_OUT && k.type === 'expense' ? { ...k, amount: k.amount - cross.out } : k.category === TRANSFER_IN && k.type === 'income' ? { ...k, amount: k.amount - cross.in } : k))
    .filter((k) => k.amount)
  const income = s.income - cross.in
  const expense = s.expense - cross.out
  return { ...s, income, expense, net: income - expense, byCategory }
}

/** สรุปรวมของกลุ่มบัญชี นับหมวดตาม groupCategoryOf */
export function summarizeGroup(
  txs: Transaction[],
  closing: number,
  ids: ReadonlySet<string>,
  salaryIds: ReadonlySet<string> = new Set(),
  cover?: Cover,
): CycleSummary {
  let income = 0
  let expense = 0
  let refunded = 0
  const cats = new Map<string, { type: TxType; category: string; amount: number }>()
  for (const t of txs) {
    const extra = refundExtraIn(t, ids)
    refunded += refundIn(t, ids) - extra
    if (extra) {
      income += extra
      const row = cats.get(`income:${EXTRA_INCOME}`) ?? { type: 'income' as const, category: EXTRA_INCOME, amount: 0 }
      row.amount += extra
      cats.set(`income:${EXTRA_INCOME}`, row)
    }
    if (isReimburse(t) && ids.has(t.accountId)) refunded += t.amount
    const c = groupCategoryOf(t, ids, salaryIds)
    if (!c) continue
    const own = groupAmountOf(t, c.type, ids, cover)
    if (!own) continue
    if (c.type === 'income') income += own
    else expense += own
    const key = `${c.type}:${c.category}`
    const row = cats.get(key) ?? { ...c, amount: 0 }
    row.amount += own
    cats.set(key, row)
  }
  const byCategory = [...cats.values()].sort((a, b) => b.amount - a.amount)
  return { income, expense, net: income - expense, closing, byCategory, cardPay: 0, moved: 0, refunded, savings: 0 }
}

/**
 * ภาพรวมของบัญชีที่ส่งมา ในรอบเดียวกัน
 * แต่ละบัญชีนับเงินโอนเข้า-ออก ส่วนยอดรวมไม่นับการโอนกันเองระหว่างบัญชีในกลุ่ม
 */
export function overview(
  accounts: Account[],
  txs: Transaction[],
  c: Cycle,
  salaryIds: ReadonlySet<string> = new Set(),
  cover: Cover = cardPayCover(txs),
  /** บัญชีทั้งหมด: ใส่เมื่อจะหักเงินเดือนที่แล้วที่ข้ามกลุ่มออกจากรับ/จ่ายรวม */
  all?: readonly Account[],
): { rows: AccountOverview[]; total: CycleSummary } {
  const cycleTxs = inCycle(txs, c)
  const rows = accounts.map((account) => {
    const mine = txs.filter((t) => involves(t, account.id))
    return { account, summary: { ...accountSummary(account, mine, c, salaryIds, cover), closing: balanceOf(account, mine, c.end) } }
  })
  const totalClosing = rows.reduce((s, r) => s + r.summary.closing, 0)
  const ids = new Set(accounts.map((a) => a.id))
  const total = summarizeGroup(cycleTxs, totalClosing, ids, salaryIds, cover)
  return { rows, total: all ? withoutCarryCross(total, groupCarryCross(accounts, all, txs, c, salaryIds)) : total }
}
