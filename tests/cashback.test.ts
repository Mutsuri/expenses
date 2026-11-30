import { describe, expect, it } from 'vitest'
import { cashbackIdOf, cashbackOf, netCashback, nettedCashback } from '../shared/utils/cashback'
import { installmentOf } from '../shared/utils/installment'
import { balanceOf, type Account, type Transaction } from '../shared/utils/stats'

const expense: Transaction = {
  id: 'x', accountId: 'c', type: 'expense', category: 'food', amount: 500_00, date: '2026-11-30', note: 'ข้าว', shared: 100_00, createdAt: 1, updatedAt: 1,
}

describe('cashback', () => {
  it('เป็นรายรับหมวด CashBack บนบัตรและวันเดียวกับรายจ่าย', () => {
    expect(cashbackOf(expense, 25_00)).toEqual({
      id: 'x~cashback', type: 'income', category: 'cashback', amount: 25_00, accountId: 'c', date: '2026-11-30', note: 'ข้าว',
    })
  })

  it('CashBack ของรายการผ่อนไม่ถูกนับเป็นงวด', () => {
    expect(installmentOf(cashbackIdOf('p~1of3'))).toBeNull()
  })
})

describe('netCashback', () => {
  const card: Account = { id: 'c', bankId: 'credit', name: '', last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0 }
  const buy: Transaction = { ...expense, id: 'p', shared: undefined, amount: 699_00 }
  const linked: Transaction = { ...cashbackOf(buy, 25_00), createdAt: 1, updatedAt: 1 }
  const alone: Transaction = { ...linked, id: 'alone', amount: 150_00 }
  const net = netCashback([buy, linked, alone])

  it('หักที่รายการ ไม่แสดง CashBack ที่ผูกแยก แต่ที่จดเดี่ยวยังอยู่', () => {
    expect(net).toEqual([{ ...buy, amount: 674_00, cashback: 25_00 }, alone])
    expect(nettedCashback(net, new Set(['c']))).toBe(25_00)
  })

  it('ยอดค้างบัตรไม่เปลี่ยน และไม่แก้รายการเดิม', () => {
    expect(balanceOf(card, net)).toBe(balanceOf(card, [buy, linked, alone]))
    expect(buy.amount).toBe(699_00)
  })

  it('CashBack มากกว่ายอดไม่หัก', () => {
    const list = [buy, { ...linked, amount: 700_00 }]
    expect(netCashback(list)).toEqual(list)
  })
})
