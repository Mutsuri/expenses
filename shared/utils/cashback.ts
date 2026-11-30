// CashBack ที่ได้จากรายจ่ายบัตรเครดิต: เก็บเป็นรายรับแยกรายการ ผูกกับรายจ่ายด้วย id '<รายจ่าย>~cashback'
// จึงไม่ต้องเพิ่มคอลัมน์ในชีต และสรุปยอดเดิมนับได้เลย
import { CASHBACK } from './categories'
import type { Transaction } from './stats'

export const cashbackIdOf = (expenseId: string) => `${expenseId}~cashback`

/** รายการ CashBack ของรายจ่ายนี้ (วันที่ บัญชี และโน้ตตามรายจ่าย) */
export function cashbackOf(expense: Transaction, amount: number): Omit<Transaction, 'createdAt' | 'updatedAt'> {
  return {
    id: cashbackIdOf(expense.id),
    type: 'income',
    category: CASHBACK,
    amount,
    accountId: expense.accountId,
    date: expense.date,
    note: expense.note,
  }
}

/**
 * รายการสำหรับแสดงผลและสรุปยอด: หัก CashBack ออกจากรายจ่ายที่ได้มา (699 − 25 = 674) แล้วไม่แสดง CashBack นั้นแยก
 * CashBack ที่ไม่ได้ผูกกับรายจ่าย (จดเดี่ยว) คงเป็นรายการของตัวเอง ยอดค้างบัตรไม่เปลี่ยน
 */
export function netCashback(txs: readonly Transaction[]): Transaction[] {
  const byId = new Map(txs.map((t) => [t.id, t]))
  const linked = (t: Transaction) => {
    const c = t.type === 'expense' ? byId.get(cashbackIdOf(t.id)) : undefined
    return c && c.accountId === t.accountId && c.date === t.date && c.amount <= t.amount ? c : undefined
  }
  const merged = new Set<string>()
  const net = txs.map((t) => {
    const c = linked(t)
    if (!c) return t
    merged.add(c.id)
    return { ...t, amount: t.amount - c.amount, cashback: c.amount }
  })
  return net.filter((t) => !merged.has(t.id))
}

/** CashBack ที่หักในรายการของบัตรเหล่านี้ไปแล้ว (จาก netCashback) */
export const nettedCashback = (txs: readonly Transaction[], cardIds: ReadonlySet<string>): number =>
  txs.reduce((sum, t) => (cardIds.has(t.accountId) ? sum + (t.cashback ?? 0) : sum), 0)
