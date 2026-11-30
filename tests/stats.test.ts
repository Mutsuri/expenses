import { describe, expect, it } from 'vitest'
import { parseMoney, formatMoney } from '../shared/utils/format'
import { balanceOf, cardDebt, cardPayCover, groupByDay, groupCategoryOf, inCycle, involves, pocketOfTx, pocketBalance, signedFor, txDate, inOverview, cardOwnSpend, cardReserve, carriedIn, totalSpend, overview, ownAmount, refundsWhole, ignoreCashShare, sharedPending, summarize, summarizeGroup, type Account, type Transaction } from '../shared/utils/stats'

const acc: Account = { id: 'a', bankId: 'kbank', name: 'หลัก', last4: '', openingBalance: 100_00, createdAt: 0, updatedAt: 0 }
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), accountId: 'a', type: 'expense', amount: 0, category: 'food', date: '2026-10-22', note: '', createdAt: 0, updatedAt: 0, ...p,
})

describe('money', () => {
  it('parses baht text into satang', () => {
    expect(parseMoney('1,234.5')).toBe(123450)
    expect(parseMoney('0.1')).toBe(10)
    expect(parseMoney('abc')).toBeNull()
    expect(parseMoney('1.234')).toBeNull()
  })

  it('formats satang', () => {
    expect(formatMoney(123450)).toBe('1,234.50')
    expect(formatMoney(-500, { short: true })).toBe('-5')
    expect(formatMoney(100, { sign: true })).toBe('+1.00')
  })
})

describe('stats', () => {
  const txs = [
    tx({ type: 'income', amount: 30000_00, category: 'salary', date: '2026-10-22' }),
    tx({ amount: 120_00, date: '2026-10-23' }),
    tx({ amount: 80_00, date: '2026-10-23', category: 'travel' }),
    tx({ amount: 50_00, accountId: 'b' }),
  ]

  it('computes balance from the opening amount, only for this account', () => {
    expect(balanceOf(acc, txs)).toBe(100_00 + 30000_00 - 200_00)
    expect(balanceOf(acc, txs, '2026-10-22')).toBe(100_00 + 30000_00)
  })

  it('summarizes income, expense and categories', () => {
    const s = summarize(txs.slice(0, 3), 0)
    expect(s.income).toBe(30000_00)
    expect(s.expense).toBe(200_00)
    expect(s.net).toBe(29800_00)
    expect(s.byCategory.map((c) => c.category)).toEqual(['salary', 'food', 'travel'])
  })

  it('groups by day, newest first', () => {
    const g = groupByDay(txs.slice(0, 3), 'a')
    expect(g.map((d) => d.date)).toEqual(['2026-10-23', '2026-10-22'])
    expect(g[0]!.net).toBe(-200_00)
  })
})

describe('transfers', () => {
  const b: Account = { ...acc, id: 'b', openingBalance: 0 }
  const txs = [
    tx({ type: 'income', amount: 30000_00, category: 'salary' }),
    tx({ type: 'transfer', amount: 5000_00, category: 'transfer', toAccountId: 'b' }),
    tx({ accountId: 'b', amount: 300_00 }),
  ]

  it('moves money between accounts without changing the total', () => {
    expect(balanceOf(acc, txs)).toBe(100_00 + 30000_00 - 5000_00)
    expect(balanceOf(b, txs)).toBe(5000_00 - 300_00)
  })

  it('does not count moving money between own accounts as income or expense', () => {
    const fromA = summarize(txs, 0, 'a')
    expect(fromA).toMatchObject({ income: 30000_00, expense: 0, moved: -5000_00 })
    expect(fromA.byCategory.map((c) => c.category)).toEqual(['salary'])
    const toB = summarize(txs, 0, 'b')
    expect(toB).toMatchObject({ income: 0, expense: 300_00, moved: 5000_00 })
    expect(toB.byCategory.map((c) => c.category)).toEqual(['food'])
  })

  it('files money from the salary account under salary', () => {
    const toB = summarize(txs, 0, 'b', new Set(['a']))
    expect(toB).toMatchObject({ income: 5000_00, moved: 0 })
    expect(toB.byCategory.map((c) => c.category)).toEqual(['salary', 'food'])
    expect(summarize(txs, 0, 'a', new Set(['a']))).toMatchObject({ expense: 5000_00, moved: 0 })
  })

  it('shows the daily net from each side', () => {
    expect(groupByDay(txs, 'a')[0]!.net).toBe(25000_00)
    expect(groupByDay(txs, 'b')[0]!.net).toBe(4700_00)
  })
})

describe('overview', () => {
  const salary: Account = { ...acc, id: 's', salary: true, openingBalance: 0 }
  const spend: Account = { ...acc, id: 'p', openingBalance: 0 }
  const cycle = { key: '2026-10', start: '2026-10-23', end: '2026-11-24' }
  const txs = [
    tx({ id: '1', accountId: 's', type: 'income', category: 'salary', amount: 30_000_00, date: '2026-10-23' }),
    tx({ id: '2', accountId: 's', toAccountId: 'p', type: 'transfer', category: 'transfer', amount: 10_000_00, date: '2026-10-23' }),
    tx({ id: '3', accountId: 'p', type: 'expense', category: 'food', amount: 500_00, date: '2026-10-24' }),
    tx({ id: '4', accountId: 's', type: 'expense', category: 'electricity', amount: 1_000_00, date: '2026-10-25' }),
    // รอบก่อน ไม่นับรับ-จ่าย แต่นับในยอดคงเหลือ
    tx({ id: '5', accountId: 'p', type: 'income', category: 'side', amount: 200_00, date: '2026-10-01' }),
  ]
  const { rows, total } = overview([salary, spend], txs, cycle, new Set(['s']))

  it('เงินเดือนที่โอน: รายจ่ายของบัญชีเงินเดือน และรายรับของบัญชีที่รับ', () => {
    expect(rows[0]!.summary).toMatchObject({ income: 30_000_00, expense: 11_000_00, closing: 19_000_00 })
    expect(rows[1]!.summary).toMatchObject({ income: 10_000_00, expense: 500_00, closing: 9_700_00 })
  })

  it('ยอดรวมไม่นับโอนระหว่างบัญชี แต่ยอดคงเหลือรวมทุกบัญชี', () => {
    expect(total).toMatchObject({ income: 30_000_00, expense: 1_500_00, closing: 28_700_00 })
    expect(total.byCategory.map((c) => c.category)).toEqual(['salary', 'electricity', 'food'])
  })
})

describe('overview ไม่รวมบัญชีเงินเดือน', () => {
  const salary: Account = { ...acc, id: 's', salary: true, openingBalance: 0 }
  const spend: Account = { ...acc, id: 'p', openingBalance: 0 }
  const save: Account = { ...acc, id: 'v', openingBalance: 0 }
  const cycle = { key: '2026-10', start: '2026-10-23', end: '2026-11-24' }
  const txs = [
    tx({ id: '1', accountId: 's', type: 'income', category: 'salary', amount: 30_000_00, date: '2026-10-23' }),
    tx({ id: '2', accountId: 's', toAccountId: 'p', type: 'transfer', category: 'transfer', amount: 10_000_00, date: '2026-10-23' }),
    tx({ id: '3', accountId: 'p', toAccountId: 'v', type: 'transfer', category: 'transfer', amount: 2_000_00, date: '2026-10-24' }),
    tx({ id: '4', accountId: 'p', type: 'expense', category: 'food', amount: 500_00, date: '2026-10-24' }),
    tx({ id: '5', accountId: 'v', toAccountId: 's', type: 'transfer', category: 'transfer', amount: 100_00, date: '2026-10-25' }),
    tx({ id: '6', accountId: 's', type: 'expense', category: 'electricity', amount: 1_000_00, date: '2026-10-25' }),
  ]
  const { rows, total } = overview([spend, save], txs, cycle, new Set(['s']))

  it('โอนจากบัญชีเงินเดือนนับเป็นรายรับ โอนกันเองหรือโอนคืนบัญชีเงินเดือนไม่นับ รายการของบัญชีเงินเดือนไม่นับ', () => {
    expect(rows.map((r) => r.account.id)).toEqual(['p', 'v'])
    expect(total).toMatchObject({ income: 10_000_00, expense: 500_00, closing: 9_400_00 })
    expect(total.byCategory.map((c) => `${c.type}:${c.category}`)).toEqual(['income:salary', 'expense:food'])
  })

  it('ยอดรวมเท่ากับรับ-จ่ายของแต่ละบัญชีรวมกัน', () => {
    expect(rows.reduce((s, r) => s + r.summary.income, 0)).toBe(total.income)
    expect(rows.reduce((s, r) => s + r.summary.expense, 0)).toBe(total.expense)
  })
})

describe('inOverview', () => {
  it('ไม่นับบัญชีรับเงินเดือนและเงินสด', () => {
    expect(inOverview({ ...acc, salary: true })).toBe(false)
    expect(inOverview({ ...acc, bankId: 'cash' })).toBe(false)
    expect(inOverview(acc)).toBe(true)
  })
})

describe('groupCategoryOf', () => {
  const ids = new Set(['p', 'v'])
  const salaryIds = new Set(['s'])
  it('หมวดของรายการเมื่อมองทั้งกลุ่ม', () => {
    expect(groupCategoryOf(tx({ accountId: 'p', type: 'expense', category: 'food' }), ids, salaryIds)).toEqual({ type: 'expense', category: 'food' })
    expect(groupCategoryOf(tx({ accountId: 's', type: 'expense', category: 'food' }), ids, salaryIds)).toBeNull()
    expect(groupCategoryOf(tx({ accountId: 's', toAccountId: 'p', type: 'transfer' }), ids, salaryIds)).toEqual({ type: 'income', category: 'salary' })
    expect(groupCategoryOf(tx({ accountId: 'p', toAccountId: 'v', type: 'transfer' }), ids, salaryIds)).toBeNull()
    expect(groupCategoryOf(tx({ accountId: 'p', toAccountId: 'cash', type: 'transfer' }), ids, salaryIds)).toBeNull()
    expect(groupCategoryOf(tx({ accountId: 'cash', toAccountId: 'p', type: 'transfer' }), ids, salaryIds)).toBeNull()
    expect(groupCategoryOf(tx({ accountId: 'p', toAccountId: 's', type: 'transfer' }), ids, salaryIds)).toBeNull()
  })
})

describe('บัตรเครดิตในภาพรวม', () => {
  it('ไม่นับบัตรเครดิต', () => {
    expect(inOverview({ ...acc, bankId: 'credit' })).toBe(false)
  })
})

describe('credit card payment', () => {
  const bank: Account = { ...acc, id: 'p', openingBalance: 10_000_00 }
  const card: Account = { ...acc, id: 'c', bankId: 'credit', openingBalance: 0 }
  const txs = [
    tx({ id: '1', accountId: 'c', amount: 3_000_00, category: 'online-shop', date: '2026-10-01' }),
    tx({ id: '2', accountId: 'c', type: 'income', amount: 150_00, category: 'cashback', date: '2026-10-02' }),
    tx({ id: '3', accountId: 'p', toAccountId: 'c', type: 'transfer', category: 'card-pay', amount: 2_000_00, date: '2026-10-25' }),
    // งวดผ่อนที่ยังไม่ถึง ไม่นับในยอดค้างชำระ
    tx({ id: '4', accountId: 'c', amount: 500_00, category: 'mall-shop', date: '2026-12-01' }),
  ]

  it('is an expense of the payer, not income of the card', () => {
    const fromBank = summarize(txs, 0, 'p')
    expect(fromBank.expense).toBe(2_000_00)
    expect(fromBank.byCategory[0]).toMatchObject({ type: 'expense', category: 'card-pay' })
    expect(balanceOf(bank, txs)).toBe(8_000_00)
    const onCard = summarize(txs.slice(0, 3), 0, 'c')
    expect(onCard).toMatchObject({ income: 150_00, expense: 3_000_00, cardPay: 2_000_00 })
  })

  it('counts as group expense of the paying side only', () => {
    expect(groupCategoryOf(txs[2]!, new Set(['p']))).toEqual({ type: 'expense', category: 'card-pay' })
    expect(groupCategoryOf(txs[2]!, new Set(['c']))).toBeNull()
  })

  it('falls in the cycle the card was used, not the cycle it was paid', () => {
    const at = (category: string, date: string) => tx({ accountId: 'p', toAccountId: 'c', type: 'transfer', category, amount: 1, date })
    expect(txDate(at('card-pay@2026-11-25', '2026-12-01'))).toBe('2026-11-10')
    // รายการเก่าไม่มีวันสรุปยอด: จ่ายวันที่ 1–15 = บิลเดือนก่อน
    expect(txDate(at('card-pay', '2026-12-10'))).toBe('2026-11-10')
    expect(txDate(at('card-pay', '2026-11-26'))).toBe('2026-11-10')
    const oct = { start: '2026-10-22', end: '2026-11-24' }
    expect(inCycle([at('card-pay@2026-11-25', '2026-12-01')], oct)).toHaveLength(1)
  })

  it('tracks outstanding debt up to today', () => {
    expect(cardDebt(card, txs, '2026-11-01')).toBe(850_00)
  })
})

describe('หารค่าใช้จ่าย', () => {
  const card: Account = { id: 'c', bankId: 'credit', name: 'Visa', last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0 }
  const txs = [
    tx({ accountId: 'c', amount: 1259_00, shared: 860_00, category: 'mall-shop' }),
    tx({ accountId: 'c', amount: 710_00, shared: 700_00 }),
  ]

  it('counts only own share in expense', () => {
    const s = summarize(txs, 0, 'c')
    expect(s.expense).toBe(399_00 + 10_00)
    expect(s.byCategory.find((c) => c.category === 'food')?.amount).toBe(10_00)
  })

  it('keeps full amount on card debt', () => {
    expect(cardDebt(card, txs, '2026-12-31')).toBe(1969_00)
  })

  it('never goes below zero and ignores income', () => {
    expect(ownAmount(tx({ amount: 100_00, shared: 150_00 }))).toBe(0)
    expect(ownAmount(tx({ type: 'income', amount: 100_00, shared: 50_00 }))).toBe(100_00)
  })
})

describe('เงินคืนเข้าหลายบัญชี', () => {
  const acc = (id: string, bankId = 'kbank'): Account => ({ id, bankId, name: '', last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0 })
  const makro = tx({ accountId: 'c', amount: 1259_00, shared: 860_00, refunds: [{ accountId: 'k', amount: 800_00 }, { accountId: 'cash', amount: 60_00 }] })
  const meal = tx({ accountId: 'c', amount: 710_00, shared: 700_00, refunds: [{ accountId: 'k', amount: 700_00 }] })
  const all = [makro, meal]

  it('adds each part to its own account', () => {
    expect(balanceOf(acc('k'), all)).toBe(1500_00)
    expect(balanceOf(acc('cash', 'cash'), all)).toBe(60_00)
    const s = summarize(all, 0, 'k')
    expect(s.income).toBe(0)
    expect(s.refunded).toBe(1500_00)
    expect(s.byCategory).toEqual([])
  })

  it('card side counts own share only', () => {
    const s = summarize(all, 0, 'c')
    expect(s.expense).toBe(399_00 + 10_00)
    expect(s.income).toBe(0)
  })

  it('group counts refunds separately, not as income', () => {
    expect(groupCategoryOf(makro, new Set(['k']))).toBeNull()
    expect(summarizeGroup(all, 0, new Set(['k'])).income).toBe(0)
    expect(summarizeGroup(all, 0, new Set(['k'])).refunded).toBe(1500_00)
    expect(summarizeGroup(all, 0, new Set(['k', 'cash'])).refunded).toBe(1560_00)
  })

  it('lists the expense under each refund account', () => {
    expect(involves(makro, 'cash')).toBe(true)
    expect(involves(makro, 'other')).toBe(false)
  })
})

describe('กระเป๋าย่อย', () => {
  const kbank: Account = {
    id: 'k', bankId: 'kbank', name: '', last4: '', openingBalance: 2962_00, createdAt: 0, updatedAt: 0,
    pockets: [{ id: 'shop', name: 'ไว้ซื้อของ' }, { id: 'month', name: 'ใช้จ่ายรายเดือน' }],
  }
  const scb: Account = { id: 's', bankId: 'scb', name: '', last4: '', openingBalance: 2003_00, createdAt: 0, updatedAt: 0 }
  const txs = [
    tx({ type: 'transfer', accountId: 's', toAccountId: 'k', toPocket: 'month', amount: 2003_00, category: 'transfer' }),
    tx({ accountId: 'k', amount: 100_00 }),
    tx({ accountId: 'k', pocket: 'month', amount: 50_00 }),
    tx({ type: 'transfer', accountId: 'k', pocket: 'month', toAccountId: 'k', toPocket: 'shop', amount: 500_00, category: 'transfer' }),
    tx({ accountId: 'c', amount: 300_00, shared: 200_00, refunds: [{ accountId: 'k', pocket: 'month', amount: 200_00 }] }),
  ]

  it('opening balance and unassigned items go to the first pocket', () => {
    expect(pocketBalance(kbank, txs, 'shop')).toBe(2962_00 - 100_00 + 500_00)
    expect(pocketBalance(kbank, txs, 'month')).toBe(2003_00 - 50_00 - 500_00 + 200_00)
  })

  it('pockets add up to the account balance', () => {
    expect(pocketBalance(kbank, txs, 'shop') + pocketBalance(kbank, txs, 'month')).toBe(balanceOf(kbank, txs))
    expect(balanceOf(scb, txs)).toBe(0)
  })

  it('moving between pockets is not income, expense or a transfer', () => {
    const move = txs[3]!
    expect(signedFor(move, 'k')).toBe(0)
    const s = summarize([move], 0, 'k')
    expect([s.income, s.expense, s.moved]).toEqual([0, 0, 0])
    expect(groupCategoryOf(move, new Set(['k']))).toBeNull()
  })

  it('a deleted pocket falls back to the first pocket', () => {
    const t = tx({ accountId: 'k', pocket: 'gone', amount: 10_00 })
    expect(pocketBalance(kbank, [t], 'shop')).toBe(2962_00 - 10_00)
  })
})

describe('เรียงกระเป๋าใหม่', () => {
  const base = { id: 'k', bankId: 'kbank', name: '', last4: '', openingBalance: 1000_00, createdAt: 0, updatedAt: 0 }
  const txs = [tx({ accountId: 'k', amount: 100_00 }), tx({ accountId: 'k', pocket: 'month', amount: 50_00 })]

  it('main pocket keeps opening balance and untagged items after reorder', () => {
    const k: Account = { ...base, pockets: [{ id: 'month', name: 'ใช้จ่ายรายเดือน' }, { id: 'shop', name: 'ไว้ซื้อของ', main: true }] }
    expect(pocketBalance(k, txs, 'shop')).toBe(900_00)
    expect(pocketBalance(k, txs, 'month')).toBe(-50_00)
  })
})

describe('ชำระบัตรนับเฉพาะส่วนที่จ่ายเอง', () => {
  const k: Account = { id: 'k', bankId: 'kbank', name: '', last4: '', openingBalance: 5000_00, createdAt: 0, updatedAt: 0 }
  const swipes = [
    tx({ id: 'm', accountId: 'visa', amount: 1259_00, shared: 860_00, date: '2026-11-29', refunds: [{ accountId: 'k', amount: 800_00 }] }),
    tx({ id: 'x', accountId: 'visa', amount: 100_00, date: '2026-12-02' }),
  ]
  const pay = tx({ id: 'p', type: 'transfer', accountId: 'k', toAccountId: 'visa', amount: 1359_00, category: 'card-pay@2026-12-25', date: '2027-01-10', createdAt: 5 })
  const all = [...swipes, pay]

  it('covers the shared part of the same bill only', () => {
    expect(cardPayCover(all).get('p')).toBe(860_00)
    const early = tx({ id: 'q', type: 'transfer', accountId: 'k', toAccountId: 'visa', amount: 500_00, category: 'card-pay@2026-11-25', date: '2026-12-10' })
    expect(cardPayCover([...swipes, early]).get('q')).toBeUndefined()
  })

  it('payment expense is the own share, balance still drops by the full amount', () => {
    const s = summarize(all, 0, 'k', new Set(), cardPayCover(all))
    expect(s.expense).toBe(499_00)
    expect(s.refunded).toBe(800_00)
    expect(s.income).toBe(0)
    expect(s.net + s.moved).toBe(-1359_00 + 800_00)
    expect(balanceOf(k, all) - k.openingBalance).toBe(-1359_00 + 800_00)
  })

  it('group total uses the same cover', () => {
    const g = summarizeGroup(all, 0, new Set(['k']), new Set(), cardPayCover(all))
    expect([g.income, g.expense, g.refunded]).toEqual([0, 499_00, 800_00])
  })

  it('splits cover across several payments of the same bill', () => {
    const p1 = tx({ id: 'p1', type: 'transfer', accountId: 'k', toAccountId: 'visa', amount: 500_00, category: 'card-pay@2026-12-25', date: '2027-01-02', createdAt: 1 })
    const p2 = tx({ id: 'p2', type: 'transfer', accountId: 'k', toAccountId: 'visa', amount: 859_00, category: 'card-pay@2026-12-25', date: '2027-01-09', createdAt: 2 })
    const c = cardPayCover([...swipes, p1, p2])
    expect([c.get('p1'), c.get('p2')]).toEqual([500_00, 360_00])
  })
})

describe('หารค่าใช้จ่ายจากบัญชีธนาคาร', () => {
  const k: Account = { id: 'k', bankId: 'kbank', name: '', last4: '', openingBalance: 2000_00, createdAt: 0, updatedAt: 0 }
  const meal = tx({ accountId: 'k', amount: 900_00, shared: 600_00, refunds: [{ accountId: 'k', amount: 400_00 }, { accountId: 's', amount: 200_00 }] })

  it('expense is own share, refund back into the same account is not income', () => {
    const s = summarize([meal], 0, 'k')
    expect([s.income, s.expense, s.refunded]).toEqual([0, 300_00, 400_00])
    expect(s.byCategory).toEqual([{ type: 'expense', category: 'food', amount: 300_00 }])
  })

  it('balance drops by the full amount and gets the refund back', () => {
    expect(balanceOf(k, [meal])).toBe(2000_00 - 900_00 + 400_00)
    const s = summarize([meal], 0, 'k')
    expect(s.net + s.moved).toBe(-900_00 + 400_00)
  })

  it('group totals', () => {
    const g = summarizeGroup([meal], 0, new Set(['k', 's']))
    expect([g.income, g.expense, g.refunded]).toEqual([0, 300_00, 600_00])
  })
})

describe('ได้เงินคืนเกินยอดที่ช่วยออก', () => {
  const cash: Account = { id: 'cash', bankId: 'cash', name: '', last4: '', openingBalance: 60_00, createdAt: 0, updatedAt: 0 }
  const tart = tx({ accountId: 'k', amount: 38_00, shared: 38_00, refunds: [{ accountId: 'cash', amount: 50_00 }] })

  it('excess over the helped amount is income, the rest is a refund', () => {
    const s = summarize([tart], 0, 'cash')
    expect([s.refunded, s.income]).toEqual([38_00, 12_00])
    expect(s.byCategory).toEqual([{ type: 'income', category: 'other-inc', amount: 12_00 }])
    expect(balanceOf(cash, [tart])).toBe(110_00)
    expect(s.net + s.moved).toBe(50_00)
  })

  it('paying account still has zero own expense', () => {
    expect(summarize([tart], 0, 'k').expense).toBe(0)
  })

  it('group totals', () => {
    const g = summarizeGroup([tart], 0, new Set(['cash', 'k']))
    expect([g.income, g.expense, g.refunded]).toEqual([12_00, 0, 38_00])
  })
})

describe('refundsWhole (เงินสด)', () => {
  const list = [
    tx({ amount: 38_00, accountId: 'b', shared: 38_00, refunds: [{ accountId: 'a', amount: 50_00 }] }),
    tx({ amount: 1259_00, accountId: 'b', shared: 860_00, refunds: [{ accountId: 'b', amount: 800_00 }, { accountId: 'a', amount: 60_00 }] }),
    tx({ type: 'income', amount: 5_00, category: 'other-inc' }),
    tx({ amount: 100_00 }),
  ]
  const before = summarize(list, 0, 'a')
  const after = refundsWhole(before, list, 'a')

  it('เงินที่ได้จากคนช่วยออกเป็นเงินได้คืนทั้งก้อน ไม่นับเป็นรายรับ', () => {
    expect(before).toMatchObject({ income: 17_00, refunded: 98_00 })
    expect(after).toMatchObject({ income: 5_00, expense: 100_00, refunded: 110_00 })
    expect(after.byCategory).toContainEqual({ type: 'income', category: 'other-inc', amount: 5_00 })
  })

  it('ยอดคงเหลือไม่เปลี่ยน', () => {
    expect(after.net + after.moved).toBe(before.net + before.moved)
  })
})

describe('totalSpend (รายจ่ายรวมนับบัตรทันทีที่รูด)', () => {
  const bankIds = new Set(['a'])
  const cardIds = new Set(['c'])
  const list = [
    tx({ amount: 200_00 }),
    tx({ accountId: 'c', amount: 710_00, shared: 700_00 }),
    tx({ accountId: 'c', amount: 699_00 }),
    tx({ accountId: 'c', type: 'income', category: 'cashback', amount: 25_00 }),
  ]
  const spendOf = (txs: Transaction[]) => totalSpend(summarizeGroup(txs, 0, bankIds, new Set(), cardPayCover(txs)), cardOwnSpend(txs, cardIds))

  it('รวมบัตรเฉพาะส่วนที่จ่ายเองหลังหัก CashBack', () => {
    expect(spendOf(list)).toEqual({ bank: 200_00, card: 684_00, total: 884_00 })
  })

  it('ชำระบัตรแล้วไม่นับซ้ำ', () => {
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-10-25', amount: 1384_00, toAccountId: 'c' })
    expect(spendOf([...list, pay])).toEqual(spendOf(list))
  })
})

describe('carriedIn (เงินยกมา)', () => {
  const bank: Account = { ...acc, openingBalance: 1000_00 }
  const card: Account = { ...acc, id: 'c', bankId: 'credit', openingBalance: 0 }
  const list = [
    tx({ amount: 200_00, date: '2026-10-30' }),
    tx({ accountId: 'c', amount: 300_00, date: '2026-11-10' }),
    tx({ amount: 50_00, date: '2026-11-26' }),
  ]

  it('เงินในบัญชีต้นรอบ หักบัตรที่รูดแล้วยังไม่จ่าย ไม่รวมรายการในรอบนี้', () => {
    expect(carriedIn([bank, card], list, '2026-11-25')).toBe(500_00)
  })

  it('จ่ายบิลหลังขึ้นรอบใหม่ ยอดยกมาไม่เปลี่ยน', () => {
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-11-25', amount: 300_00, toAccountId: 'c', date: '2026-11-26' })
    expect(carriedIn([bank, card], [...list, pay], '2026-11-25')).toBe(500_00)
  })
})

describe('ignoreCashShare (ภาพรวมไม่นับเงินสด)', () => {
  const makro = tx({ accountId: 'c', amount: 1259_00, shared: 860_00, refunds: [{ accountId: 'a', amount: 800_00 }, { accountId: 'cash', amount: 60_00 }] })
  const over = tx({ accountId: 'c', amount: 38_00, shared: 38_00, refunds: [{ accountId: 'cash', amount: 50_00 }] })
  const bankTx = tx({ amount: 38_00, shared: 38_00, refunds: [{ accountId: 'cash', amount: 50_00 }] })
  const out = ignoreCashShare([makro, over, bankTx], new Set(['c']), new Set(['cash']))

  it('ช่วยออกที่ได้เป็นเงินสดนับเป็นจ่ายเอง เฉพาะรายการบนบัตร', () => {
    expect(out.map(ownAmount)).toEqual([459_00, 38_00, 0])
    expect(out[2]).toBe(bankTx)
  })

  it('ยอดที่ยังไม่ได้คืน', () => {
    const wait = tx({ accountId: 'c', amount: 100_00, shared: 40_00 })
    expect(sharedPending([...out, wait], new Set(['c']))).toBe(40_00)
  })
})

describe('cardReserve (เงินกันไว้จ่ายบัตร)', () => {
  const ids = new Set(['a', 'b'])
  const cards = new Set(['c'])
  const buy = tx({ accountId: 'c', amount: 1000_00, shared: 400_00, refunds: [{ accountId: 'b', amount: 400_00 }], date: '2026-11-29' })
  const fund = (amount: number, statement = '2026-12-25') =>
    tx({ type: 'transfer', category: `card-fund@${statement}`, amount, toAccountId: 'b', date: '2026-11-30' })
  const pay = tx({ type: 'transfer', category: 'card-pay@2026-12-25', accountId: 'b', toAccountId: 'c', amount: 1000_00, date: '2026-12-26' })

  it('นับโอนที่ติ๊กกับช่วยออกที่คืนเข้าบัญชี', () => {
    expect(cardReserve([buy, fund(500_00)], ids, cards)).toBe(900_00)
  })

  it('โอนธรรมดาไม่นับ และโอนเกินบิลนับไม่เกินยอดค้าง', () => {
    const plain = tx({ type: 'transfer', category: 'transfer', amount: 500_00, toAccountId: 'b' })
    expect(cardReserve([buy, plain], ids, cards)).toBe(400_00)
    expect(cardReserve([buy, fund(900_00)], ids, cards)).toBe(1000_00)
  })

  it('จ่ายบิลแล้วเป็นศูนย์ เงินที่เผื่อไว้ของบิลเก่าไม่ไปนับกับบิลใหม่', () => {
    expect(cardReserve([buy, fund(700_00), pay], ids, cards)).toBe(0)
    const next = tx({ accountId: 'c', amount: 300_00, date: '2026-12-28' })
    expect(cardReserve([buy, fund(700_00), pay, next], ids, cards)).toBe(0)
  })
})

describe('pocketOfTx (แยกหมวดตามกระเป๋า)', () => {
  const a: Account = { ...acc, pockets: [{ id: 'm', name: 'รายเดือน' }, { id: 's', name: 'ซื้อของ', main: true }] }
  const list = [
    tx({ amount: 88_00, category: 'transport', pocket: 'm' }),
    tx({ amount: 383_00, category: 'mobile' }),
    tx({ accountId: 'b', amount: 38_00, shared: 38_00, refunds: [{ accountId: 'a', amount: 50_00, pocket: 'm' }] }),
    tx({ type: 'transfer', category: 'transfer', accountId: 'sal', toAccountId: 'a', toPocket: 'm', amount: 3000_00 }),
  ]
  const of = (p: string) => summarize(list.filter((t) => pocketOfTx(t, a) === p), 0, 'a', new Set(['sal']))

  it('รายการไม่ระบุกระเป๋าอยู่กระเป๋าหลัก และรวมทุกกระเป๋าเท่ากับทั้งบัญชี', () => {
    const all = summarize(list, 0, 'a', new Set(['sal']))
    expect(of('m')).toMatchObject({ expense: 88_00, income: 3012_00 })
    expect(of('s')).toMatchObject({ expense: 383_00, income: 0 })
    expect(of('m').expense + of('s').expense).toBe(all.expense)
    expect(of('m').income + of('s').income).toBe(all.income)
  })
})

describe('โอนไปจ่ายบัตร', () => {
  const fund = tx({ type: 'transfer', category: 'card-fund@2026-12-25', toAccountId: 'b', amount: 3298_00, date: '2026-11-30' })

  it('เป็นรายจ่ายของบัญชีที่โอน และรายรับของบัญชีที่รับไว้ ยอดคงเหลือเท่าเดิม', () => {
    const out = summarize([fund], 0, 'a')
    expect(out).toMatchObject({ expense: 3298_00, moved: 0, byCategory: [{ type: 'expense', category: 'card-fund', amount: 3298_00 }] })
    expect(summarize([fund], 0, 'b')).toMatchObject({ income: 3298_00, moved: 0 })
    expect(out.net + out.moved).toBe(signedFor(fund, 'a'))
  })

  it('ภาพรวมไม่นับ (นับตอนรูดบัตรแล้ว)', () => {
    expect(summarizeGroup([fund], 0, new Set(['a', 'b']))).toMatchObject({ income: 0, expense: 0 })
  })
})

describe('โอนออกจากบัญชีเงินเดือน', () => {
  const out = tx({ type: 'transfer', category: 'transfer', accountId: 'sal', toAccountId: 'a', amount: 3000_00 })

  it('เป็นรายจ่ายของบัญชีเงินเดือน ยอดคงเหลือเท่าเดิม และภาพรวมนับเป็นรายรับอย่างเดียว', () => {
    const sal = new Set(['sal'])
    const s = summarize([out], 0, 'sal', sal)
    expect(s).toMatchObject({ expense: 3000_00, moved: 0, byCategory: [{ type: 'expense', category: 'transfer-out', amount: 3000_00 }] })
    expect(s.net + s.moved).toBe(signedFor(out, 'sal'))
    expect(summarize([out], 0, 'a', sal)).toMatchObject({ income: 3000_00, expense: 0 })
    expect(summarizeGroup([out], 0, new Set(['a']), sal)).toMatchObject({ income: 3000_00, expense: 0 })
  })

  it('โอนออกจากบัญชีอื่นยังไม่นับเป็นรายจ่าย', () => {
    expect(summarize([out], 0, 'sal')).toMatchObject({ expense: 0, moved: -3000_00 })
  })
})
