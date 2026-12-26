import { describe, expect, it } from 'vitest'
import { billFits, cardBill, cardFundCategory, cardPayCategory, lastStatement } from '../shared/utils/card'
import { summarize, txDate, type Account, type Transaction } from '../shared/utils/stats'

const card: Account = { id: 'c', bankId: 'credit', name: '', last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0 }
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), accountId: 'c', type: 'expense', amount: 0, category: 'food', date: '2026-11-01', note: '', createdAt: 0, updatedAt: 0, ...p,
})
const pay = (amount: number, date: string) => tx({ accountId: 'p', toAccountId: 'c', type: 'transfer', category: 'card-pay', amount, date })

describe('card statement', () => {
  it('closes on the 25th, which belongs to the closing period', () => {
    expect(lastStatement('2026-11-12')).toBe('2026-10-25')
    expect(lastStatement('2026-11-25')).toBe('2026-10-25')
    expect(lastStatement('2026-11-26')).toBe('2026-11-25')
    expect(lastStatement('2027-01-10')).toBe('2026-12-25')
  })

  it('spending before the statement becomes the bill, due on the 15th', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-25' }), tx({ amount: 500_00, date: '2026-11-28' })]
    const b = cardBill(card, txs, '2026-11-30')
    expect(b).toMatchObject({ statement: '2026-11-25', dueDate: '2026-12-15', due: 3_000_00, current: 500_00 })
    expect(b).toMatchObject({ periodStart: '2026-11-26', periodEnd: '2026-12-25', nextDueDate: '2027-01-15' })
  })

  it('is payable from the 26th (shows the pay button)', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-12-10' })]
    expect(cardBill(card, txs, '2026-12-25').due).toBe(0)
    expect(cardBill(card, txs, '2026-12-26').due).toBe(3_000_00)
  })

  it('paying the bill resets it to 0', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-20' }), tx({ amount: 500_00, date: '2026-11-28' }), pay(3_000_00, '2026-12-01')]
    expect(cardBill(card, txs, '2026-12-02')).toMatchObject({ due: 0, billed: true, current: 500_00 })
  })

  it('a payment covers the open bill first, otherwise the current period', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-20' })]
    expect(cardPayCategory(card, txs, '2026-12-01')).toBe('card-pay@2026-11-25')
    expect(cardPayCategory(card, [...txs, pay(3_000_00, '2026-12-01')], '2026-12-02')).toBe('card-pay@2026-12-25')
  })

  it('counts charges already booked ahead in the current period, not the next one', () => {
    const txs = [tx({ amount: 1_039_20, date: '2026-12-24' }), pay(1_039_20, '2026-12-26'), tx({ amount: 1_039_20, date: '2027-01-25' }), tx({ amount: 700_00, date: '2027-01-26' })]
    expect(cardBill(card, txs, '2026-12-27')).toMatchObject({ due: 0, current: 1_039_20 })
    expect(cardBill(card, txs, '2026-12-24')).toMatchObject({ due: 0, current: 1_039_20 })
    expect(cardBill(card, txs, '2027-01-26')).toMatchObject({ due: 1_039_20, current: 700_00 })
  })

  it('paying early clears the current period', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-03' }), tx({ type: 'income', category: 'cashback', amount: 150_00, date: '2026-11-04' })]
    expect(cardBill(card, txs, '2026-11-12').current).toBe(2_850_00)
    expect(cardBill(card, [...txs, pay(2_850_00, '2026-11-12')], '2026-11-12')).toMatchObject({ due: 0, billed: false, current: 0 })
  })
})

describe('editing the date of a card transfer', () => {
  it('keeps the bill only while the date can still pay it', () => {
    expect(billFits('card-fund@2027-01-25', '2026-12-26')).toBe(true)
    expect(billFits('card-fund@2027-01-25#x', '2026-12-24')).toBe(false)
    expect(billFits('card-fund@2026-12-25', '2026-12-24')).toBe(true)
    expect(billFits('card-pay@2026-12-25#savings', '2026-12-26')).toBe(true)
    expect(billFits('card-pay@2026-11-25', '2026-12-26')).toBe(false)
    expect(billFits('card-pay', '2026-12-26')).toBe(true)
  })
})

describe('money moved to pay the card', () => {
  it('belongs to the same bill as the payment made that day', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-20' })]
    expect(cardFundCategory([card], txs, '2026-11-26')).toBe('card-fund@2026-11-25')
    expect(cardFundCategory([card], [], '2026-11-12')).toBe('card-fund@2026-11-25')
  })

  it('goes to the bill paid that same day, even when recorded after the payment', () => {
    const txs = [tx({ amount: 3_000_00, date: '2026-11-20' }), pay(3_000_00, '2026-11-26')]
    expect(cardFundCategory([card], txs, '2026-11-26')).toBe('card-fund@2026-11-25')
    expect(cardFundCategory([card], txs, '2026-11-27')).toBe('card-fund@2026-12-25')
    expect(cardFundCategory([card], [...txs, pay(500_00, '2026-12-05')], '2026-12-05')).toBe('card-fund@2026-12-25')
  })

  it('falls in the cycle of the bill, still counted as a transfer', () => {
    const fund = tx({ accountId: 's', toAccountId: 'p', type: 'transfer', category: 'card-fund@2026-11-25', amount: 8_350_00, date: '2026-11-26' })
    expect(txDate(fund)).toBe('2026-11-10')
    const toP = summarize([fund], 0, 'p', new Set(['s']))
    expect(toP).toMatchObject({ income: 8_350_00, byCategory: [{ type: 'income', category: 'salary', amount: 8_350_00 }] })
  })
})
