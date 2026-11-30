import { CARD_FUND, CARD_PAY, REIMBURSE, type TxType } from './categories'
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
  refunds?: Refund[]
  pocket?: string
  toPocket?: string
  createdAt: number
  updatedAt: number
}

export interface Refund {
  accountId: string
  pocket?: string
  amount: number
}

export const pocketsOf = (a?: Pick<Account, 'pockets'>): Pocket[] => (a?.pockets && a.pockets.length >= 2 ? a.pockets : [])

export function resolvePocket(account: Pick<Account, 'pockets'>, pocket?: string): string {
  const list = pocketsOf(account)
  if (!list.length) return ''
  return list.some((p) => p.id === pocket) ? pocket! : (list.find((p) => p.main) ?? list[0]!).id
}

export function pocketAmount(t: Transaction, account: Account, pocketId: string): number {
  const at = (p?: string) => resolvePocket(account, p) === pocketId
  if (t.type === 'transfer') {
    let v = 0
    if (t.accountId === account.id && at(t.pocket)) v -= t.amount
    if (t.toAccountId === account.id && at(t.toPocket)) v += t.amount
    return v
  }
  let v = t.accountId === account.id && at(t.pocket) ? (t.type === 'income' ? t.amount : -t.amount) : 0
  if (t.type === 'expense') v += (t.refunds ?? []).reduce((s, r) => (r.accountId === account.id && at(r.pocket) ? s + r.amount : s), 0)
  return v
}

export function touchesPocket(t: Transaction, account: Account, pocketId: string): boolean {
  const at = (p?: string) => resolvePocket(account, p) === pocketId
  if (t.accountId === account.id && at(t.pocket)) return true
  if (t.type === 'transfer') return t.toAccountId === account.id && at(t.toPocket)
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

const statementOfDate = (date: string) => {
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
    const key = `${t.toAccountId}@${txDate(t).slice(0, 8)}25`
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
  /** เงินโอนเข้า − ออกระหว่างบัญชีของตัวเอง ไม่นับเป็นรายรับ/รายจ่าย แต่ทำให้ยอดคงเหลือเปลี่ยน */
  moved: number
  refunded: number
  byCategory: { type: TxType; category: string; amount: number }[]
}

/** โอนไปจ่ายบัตรเครดิต */
export const isCardPay = (t: Pick<Transaction, 'type' | 'category'>) => t.type === 'transfer' && t.category.startsWith(CARD_PAY)

/** โอนระหว่างบัญชีเพื่อเอาไปจ่ายบัตร (นับรอบเดียวกับบิล) */
export const isCardFund = (t: Pick<Transaction, 'type' | 'category'>) => t.type === 'transfer' && t.category.startsWith(CARD_FUND)

/**
 * วันที่ใช้จัดรายการเข้ารอบ: ชำระบัตร (และเงินที่โอนมาจ่ายบัตร)นับเป็นวันที่ 10 ของเดือนที่สรุปยอด (กลางรอบบัตร 26–25)
 * ให้อยู่รอบเดียวกับที่รูดบัตร ไม่ใช่รอบที่จ่าย. รายการเก่าที่ไม่ได้เก็บวันสรุปยอด:
 * จ่ายวันที่ 1–15 = บิลเดือนก่อน, วันที่ 16 ขึ้นไป = บิลเดือนนี้
 */
export function txDate(t: Transaction): string {
  if (!isCardPay(t) && !isCardFund(t)) return t.date
  let statement = t.category.split('@')[1]
  if (!statement) {
    const [y, m, d] = t.date.split('-').map(Number) as [number, number, number]
    statement = new Date(Date.UTC(y, d <= 15 ? m - 2 : m - 1, 25)).toISOString().slice(0, 10)
  }
  return `${statement.slice(0, 8)}10`
}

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
 * โอนระหว่างบัญชีไม่นับเป็นรายรับ/รายจ่าย (เก็บใน moved) ยกเว้นรับโอนจากบัญชีรับเงินเดือน = รายรับหมวด 'salary'
 * และชำระบัตร = รายจ่ายของบัญชีที่จ่าย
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
      if (t.toAccountId === accountId && salaryIds.has(t.accountId)) {
        income += t.amount
        addCat('income', 'salary', t.amount)
      } else if (t.accountId === accountId) moved -= t.amount
      else if (t.toAccountId === accountId) moved += t.amount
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
  return { income, expense, net: income - expense, closing, byCategory, cardPay, moved, refunded }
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
  /** รับ/จ่ายของบัญชีนี้ในรอบ (ไม่นับเงินโอนระหว่างบัญชี) */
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
 * ยกเว้นรับโอนจากบัญชีรับเงินเดือน = รายรับหมวด 'salary' (เหมือนมุมของแต่ละบัญชีใน summarize)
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
  return toIn && !fromIn && salaryIds.has(t.accountId) ? { type: 'income', category: 'salary' } : null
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
  return { income, expense, net: income - expense, closing, byCategory, cardPay: 0, moved: 0, refunded }
}

/**
 * ภาพรวมของบัญชีที่ส่งมา ในรอบเดียวกัน
 * แต่ละบัญชีไม่นับเงินโอนระหว่างบัญชี ส่วนยอดรวมไม่นับการโอนกันเองระหว่างบัญชีในกลุ่ม
 */
export function overview(
  accounts: Account[],
  txs: Transaction[],
  c: Cycle,
  salaryIds: ReadonlySet<string> = new Set(),
): { rows: AccountOverview[]; total: CycleSummary } {
  const cycleTxs = inCycle(txs, c)
  const cover = cardPayCover(txs)
  const rows = accounts.map((account) => {
    const mine = txs.filter((t) => involves(t, account.id))
    return { account, summary: summarize(inCycle(mine, c), balanceOf(account, mine, c.end), account.id, salaryIds, cover) }
  })
  const totalClosing = rows.reduce((s, r) => s + r.summary.closing, 0)
  const ids = new Set(accounts.map((a) => a.id))
  return { rows, total: summarizeGroup(cycleTxs, totalClosing, ids, salaryIds, cover) }
}
