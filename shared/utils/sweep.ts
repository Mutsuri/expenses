// ขึ้นรอบใหม่แล้วย้ายเงินที่เหลือในกระเป๋าไปอีกกระเป๋าอัตโนมัติ (ตั้งที่กระเป๋า)
// คำนวณสดทุกครั้ง ไม่บันทึกเป็นรายการ: แก้รายการย้อนหลังแล้วยอดย้ายตามเอง และหลายเครื่องไม่สร้างซ้ำกัน
import { cycleOf, shiftCycle, type CycleSettings } from './cycle'
import { pocketBalance, pocketsOf, type Account, type Transaction } from './stats'

export const SWEEP_NOTE = 'ย้ายเงินเหลือเดือนก่อน (อัตโนมัติ)'

/** รายการย้ายอัตโนมัติของบัญชี ทุกรอบที่เริ่มหลังวันที่ตั้งค่าจนถึง today (กระเป๋าที่ไม่เหลือเงินไม่ย้าย) */
export function sweepsOf(account: Account, txs: Transaction[], s: CycleSettings, today: string): Transaction[] {
  const pockets = pocketsOf(account)
  const rules = pockets.filter((p) => p.sweepTo && p.sweepSince && p.sweepTo !== p.id && pockets.some((x) => x.id === p.sweepTo))
  if (!rules.length) return []
  const mine = txs.filter((t) => t.accountId === account.id || t.toAccountId === account.id || t.refunds?.some((r) => r.accountId === account.id))
  const since = rules.reduce((min, p) => (p.sweepSince! < min ? p.sweepSince! : min), today)
  const made: Transaction[] = []
  for (let c = shiftCycle(cycleOf(since, s).key, 1, s), i = 0; c.start <= today && i < 240; c = shiftCycle(c.key, 1, s), i++) {
    const before = [...mine, ...made].filter((t) => t.date < c.start)
    for (const p of rules) {
      if (c.start <= p.sweepSince!) continue
      const amount = pocketBalance(account, before, p.id)
      if (amount <= 0) continue
      made.push({
        id: `sweep:${account.id}:${p.id}:${c.start}`, type: 'transfer', category: 'transfer', accountId: account.id, toAccountId: account.id,
        pocket: p.id, toPocket: p.sweepTo, amount, date: c.start, note: SWEEP_NOTE, auto: true, createdAt: 0, updatedAt: 0,
      })
    }
  }
  return made
}

/** รายการทั้งหมดรวมรายการย้ายอัตโนมัติ */
export function withSweeps(txs: Transaction[], accounts: readonly Account[], s: CycleSettings, today: string): Transaction[] {
  const made = accounts.flatMap((a) => sweepsOf(a, txs, s, today))
  return made.length ? [...txs, ...made] : txs
}
