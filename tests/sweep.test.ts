import { describe, expect, it } from 'vitest'
import { DEFAULT_HOLIDAYS } from '../shared/utils/holidays'
import { balanceOf, pocketBalance, summarize, type Account, type Transaction } from '../shared/utils/stats'
import { sweepsOf, withSweeps } from '../shared/utils/sweep'

const s = { paydayDay: 25, holidays: DEFAULT_HOLIDAYS }
const k: Account = {
  id: 'k', bankId: 'kbank', name: '', last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0,
  pockets: [{ id: 'm', name: 'รายเดือน', sweepTo: 's', sweepSince: '2026-12-01' }, { id: 's', name: 'ซื้อของ', main: true }],
}
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), accountId: 'k', type: 'expense', amount: 0, category: 'food', date: '2026-12-01', note: '', createdAt: 1, updatedAt: 1, ...p,
})
const income = (amount: number, date: string, toPocket = 'm') => tx({ type: 'transfer', category: 'transfer', accountId: 'sal', toAccountId: 'k', toPocket, amount, date })

// 25 ธ.ค. 69 เป็นวันเริ่มรอบใหม่
const list = [income(510_18, '2026-12-01'), income(1357_66, '2026-12-01', 's'), tx({ amount: 110_18, pocket: 'm', date: '2026-12-20' })]
const pockets = (txs: Transaction[]) => [pocketBalance(k, txs, 'm'), pocketBalance(k, txs, 's')]

describe('ย้ายเงินเหลือเมื่อขึ้นรอบใหม่', () => {
  it('ก่อนขึ้นรอบใหม่ไม่ย้าย', () => {
    expect(withSweeps(list, [k], s, '2026-12-24')).toBe(list)
  })

  it('วันเริ่มรอบย้ายทั้งหมด ยอดบัญชีและรับจ่ายไม่เปลี่ยน', () => {
    const all = withSweeps(list, [k], s, '2026-12-25')
    expect(pockets(all)).toEqual([0, 1757_66])
    expect(sweepsOf(k, list, s, '2026-12-25')).toMatchObject([{ date: '2026-12-25', amount: 400_00, pocket: 'm', toPocket: 's', auto: true }])
    expect(balanceOf(k, all)).toBe(balanceOf(k, list))
    const before = summarize(list, 0, 'k')
    expect(summarize(all, 0, 'k')).toEqual(before)
  })

  it('เงินเดือนใหม่ที่เข้าวันเริ่มรอบไม่ถูกย้าย และแก้รายการย้อนหลังยอดย้ายตาม', () => {
    const more = [...list, income(3000_00, '2026-12-25'), tx({ amount: 50_00, pocket: 'm', date: '2026-12-23' })]
    expect(pockets(withSweeps(more, [k], s, '2026-12-25'))).toEqual([3000_00, 1707_66])
  })

  it('ย้ายทุกรอบ รอบละครั้ง ไม่ย้ายซ้ำ', () => {
    const more = [...list, income(3000_00, '2026-12-25'), tx({ amount: 2500_00, pocket: 'm', date: '2027-01-10' })]
    const made = sweepsOf(k, more, s, '2027-02-01')
    expect(made.map((t) => t.amount)).toEqual([400_00, 500_00])
    expect(new Set(made.map((t) => t.id)).size).toBe(2)
  })

  it('ไม่ย้ายย้อนหลังก่อนวันที่ตั้งค่า และกระเป๋าที่ไม่เหลือเงินไม่ย้าย', () => {
    expect(sweepsOf(k, [income(100_00, '2026-10-01')], s, '2026-12-01')).toEqual([])
    expect(sweepsOf(k, [tx({ amount: 20_00, pocket: 'm' })], s, '2026-12-25')).toEqual([])
  })

  it('กระเป๋าปลายทางถูกลบแล้วไม่ย้าย', () => {
    expect(sweepsOf({ ...k, pockets: [{ ...k.pockets![0]!, sweepTo: 'gone' }, k.pockets![1]!] }, list, s, '2026-12-25')).toEqual([])
  })
})
