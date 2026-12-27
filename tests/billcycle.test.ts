import { describe, expect, it } from 'vitest'
import { withBillCycles } from '../shared/utils/billcycle'
import { CALENDAR_MONTH, cycleByKey } from '../shared/utils/cycle'
import { cardFunding } from '../shared/utils/funding'
import { cardLater, cycleFlow, cycleMoney, uptoCycle } from '../shared/utils/money'
import {
  accountRest, balanceOf, cardOwnSpend, cardPayCover, cardReserve, inCycle, inOverview, overview, pocketBalance, sharedPending, sourceId, totalSpend, txDate,
  type Account, type Transaction,
} from '../shared/utils/stats'

const account = (id: string, bankId: string, p: Partial<Account> = {}): Account => ({ id, bankId, name: id, last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0, ...p })
const accounts = [account('sal', 'bbl', { salary: true, openingBalance: 100000_00 }), account('k', 'kbank', { openingBalance: 500_00 }), account('s', 'scb'), account('c', 'credit')]
const settings = { paydayDay: 25, holidays: [] }
let n = 0
const tx = (p: Partial<Transaction>): Transaction => ({ id: `t${++n}`, accountId: 'c', type: 'expense', amount: 0, category: 'food', date: '2027-01-10', note: '', createdAt: n, updatedAt: 0, ...p })
const pay = (amount: number, p: Partial<Transaction> = {}) => tx({ type: 'transfer', category: 'card-pay@2027-01-25', accountId: 'k', toAccountId: 'c', amount, date: '2027-01-28', ...p })
const split = (txs: Transaction[], s = settings) => withBillCycles(txs, accounts, s)
const moves = (txs: Transaction[]) => txs.filter((t) => t.type === 'transfer').map((t) => [txDate(t), t.amount])

function page(raw: Transaction[], key: string) {
  const txs = split(raw)
  const c = cycleByKey(key, settings)
  const sal = new Set(['sal'])
  const banks = accounts.filter(inOverview)
  const cards = [accounts[3]!]
  const bank = overview(banks, txs, c, sal, cardPayCover(txs), accounts)
  const spend = totalSpend(bank.total, cardOwnSpend(inCycle(txs, c), new Set(['c'])))
  const funding = cardFunding(raw, accounts)
  const before = cycleMoney(banks, cards, txs.filter((t) => txDate(t) < c.start), funding)
  const carry = bank.rows.reduce((s, r) => { const x = accountRest(r.account, txs, c, sal, r.summary); return s + x.remain + x.bill }, 0) - before.reserve
  const money = cycleMoney(banks, cards, uptoCycle(txs, c.end), funding)
  const later = cardLater(spend.card, sharedPending(inCycle(txs, c), new Set(['c'])), money.short, before.short)
  return { left: money.left, others: cycleFlow(bank.total, carry, spend.total - later, money.left).others }
}

describe('จ่ายบิลที่มีของรูดวันเงินเดือนออก', () => {
  const salary = tx({ type: 'transfer', category: 'transfer', accountId: 'sal', toAccountId: 'k', amount: 8000_00, date: '2027-01-25' })
  const shoes = tx({ amount: 1000_00, date: '2027-01-25' })

  it('รอบที่จบไปแล้วไม่เปลี่ยน และไม่มีบรรทัดออกแทนคนอื่น', () => {
    expect(page([salary, shoes], '2026-12')).toEqual({ left: 500_00, others: 0 })
    const paid = [salary, shoes, pay(1000_00)]
    expect(page(paid, '2026-12')).toEqual({ left: 500_00, others: 0 })
    expect(page(paid, '2027-01')).toEqual({ left: 7500_00, others: 0 })
  })

  it('บิลที่มีของสองรอบแบ่งตามวันที่รูด รวมเท่าเดิม', () => {
    const out = split([tx({ amount: 300_00 }), shoes, pay(1300_00)])
    expect(moves(out)).toEqual([['2027-01-10', 300_00], ['2027-01-25', 1000_00]])
    const both = out.filter((t) => t.type === 'transfer')
    expect(new Set(both.map((t) => t.id)).size).toBe(2)
    expect(new Set(both.map(sourceId)).size).toBe(1)
    expect(balanceOf(accounts[1]!, out)).toBe(500_00 - 1300_00)
    expect(page([salary, tx({ amount: 300_00 }), shoes, pay(1300_00)], '2026-12')).toEqual({ left: 200_00, others: 0 })
  })

  it('จ่ายหลายครั้งจ่ายของรอบเก่าก่อน ส่วนที่จ่ายเกินอยู่รอบเดิมของบิล', () => {
    expect(moves(split([tx({ amount: 300_00 }), shoes, pay(500_00), pay(900_00)]))).toEqual([
      ['2027-01-10', 300_00], ['2027-01-25', 200_00], ['2027-01-10', 100_00], ['2027-01-25', 800_00],
    ])
  })

  it('บิลที่ไม่มีของรูดวันเงินเดือนออกไม่เปลี่ยน', () => {
    const txs = [tx({ amount: 300_00, date: '2027-01-24' }), pay(300_00)]
    expect(split(txs)).toBe(txs)
  })

  it('เงินเดือนออกก่อนวันที่ 25 และรอบแบบเดือนปฏิทิน', () => {
    const april = [tx({ amount: 700_00, date: '2027-04-23' }), pay(700_00, { category: 'card-pay@2027-04-25', date: '2027-04-26' })]
    expect(moves(split(april, { paydayDay: 25, holidays: [] }))).toEqual([['2027-04-23', 700_00]])
    const old = [tx({ amount: 700_00, date: '2026-12-28' }), pay(700_00)]
    expect(moves(split(old, CALENDAR_MONTH))).toEqual([['2026-12-01', 700_00]])
  })
})

describe('โอนมาจ่ายบิลที่มีของรูดวันเงินเดือนออก', () => {
  const fund = (amount: number, p: Partial<Transaction> = {}) => pay(amount, { category: 'card-fund@2027-01-25', accountId: 'sal', toAccountId: 'k', ...p })
  const old = tx({ amount: 300_00 })
  const air = tx({ id: 'air', amount: 1000_00, date: '2027-01-25' })

  it('แบ่งแบบเดียวกัน และโอนต่อไปอีกบัญชีคิดแยกกัน', () => {
    expect(moves(split([old, air, fund(1300_00), fund(1300_00, { accountId: 'k', toAccountId: 's' })]))).toEqual([
      ['2027-01-10', 300_00], ['2027-01-25', 1000_00], ['2027-01-10', 300_00], ['2027-01-25', 1000_00],
    ])
  })

  it('เลือกรายการไว้ ไปอยู่รอบของรายการนั้น', () => {
    expect(moves(split([old, air, fund(1000_00, { category: 'card-fund@2027-01-25#air' })]))).toEqual([['2027-01-25', 1000_00]])
  })

  it('โอนที่แบ่งหลายกระเป๋ายังลงกระเป๋าเท่าเดิม', () => {
    const k = account('k', 'kbank', { pockets: [{ id: 'a', name: 'a', main: true }, { id: 'b', name: 'b' }] })
    const out = withBillCycles([old, air, fund(1300_00, { toPocket: `a=${500_00},b=${800_00}` })], [accounts[0]!, k, accounts[3]!], settings)
    expect([pocketBalance(k, out, 'a'), pocketBalance(k, out, 'b')]).toEqual([500_00, 800_00])
  })

  it('เงินที่กันไว้แล้วโอนต่อ ไม่นับซ้ำแม้ถูกแบ่ง', () => {
    const raw = [old, air, fund(1300_00, { category: `card-fund@2027-01-25#air,${old.id}` }), fund(1300_00, { category: `card-fund@2027-01-25#air,${old.id}`, accountId: 'k', toAccountId: 's' })]
    const banks = new Set(['k', 's'])
    const f = cardFunding(raw, accounts)
    expect(cardReserve(split(raw), banks, new Set(['c']), f)).toBe(cardReserve(raw, banks, new Set(['c']), f))
  })
})
