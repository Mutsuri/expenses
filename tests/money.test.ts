import { describe, expect, it } from 'vitest'
import { withFundItems, withSavings, cardFunding } from '../shared/utils/funding'
import { cardLater, cardPass, cardTopUp, cycleFlow, cycleMoney, saleForCard, uptoCycle } from '../shared/utils/money'
import {
  accountRest, accountSummary, cardOwnSpend, cardPayCover, carryTransfers, ignoreCashShare, inCycle, inOverview, isCardPayer, isCash, isCredit, overview, pocketsOf, sharedPending, totalSpend, txDate, withCardPayer,
  type Account, type Transaction,
} from '../shared/utils/stats'

const account = (id: string, bankId: string, p: Partial<Account> = {}): Account => ({ id, bankId, name: id, last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0, ...p })
const accounts = [account('sal', 'bbl', { salary: true, openingBalance: 100000_00 }), account('k', 'kbank', { openingBalance: 1000_00 }), account('s', 'scb'), account('cash', 'cash'), account('c', 'credit')]
let n = 0
const tx = (p: Partial<Transaction>): Transaction => ({ id: `t${++n}`, accountId: 'k', type: 'expense', amount: 0, category: 'food', date: '2026-12-10', note: '', createdAt: n, updatedAt: 0, ...p })
const c = { key: '2026-11', start: '2026-11-25', end: '2026-12-24' } as Parameters<typeof overview>[2]

// ประกอบแบบเดียวกับ useOverview
function page(txs: Transaction[], cycle = c) {
  const ids = (f: (a: Account) => boolean) => new Set(accounts.filter(f).map((a) => a.id))
  const own = ignoreCashShare(txs, ids((a) => !isCash(a)), ids(isCash))
  const sal = new Set(['sal'])
  const banks = accounts.filter(inOverview)
  const cards = accounts.filter(isCredit)
  const bank = overview(banks, own, cycle, sal, cardPayCover(own), accounts)
  const spend = totalSpend(bank.total, cardOwnSpend(inCycle(own, cycle), new Set(['c'])))
  const funding = cardFunding(txs, accounts)
  const before = cycleMoney(banks, cards, txs.filter((t) => txDate(t) < cycle.start), funding)
  const carry =
    banks.flatMap((a) => carryTransfers(a, accounts, txs, cycle, sal)).reduce((s, x) => s + x.amount, 0) +
    bank.rows.reduce((s, r) => { const x = accountRest(r.account, txs, cycle, sal, r.summary); return s + x.remain + x.bill }, 0) -
    before.reserve
  const money = cycleMoney(banks, cards, uptoCycle(txs, cycle.end), funding)
  const later = cardLater(spend.card, sharedPending(inCycle(own, cycle), new Set(['c'])), money.short, before.short)
  return { money, later, flow: cycleFlow(bank.total, carry, spend.total - later, money.left) }
}
const salary = tx({ type: 'transfer', category: 'transfer', accountId: 'sal', toAccountId: 'k', amount: 8000_00, date: '2026-11-25' })
const lunch = tx({ amount: 500_00 })
const gadget = tx({ id: 'g', accountId: 'c', amount: 13500_00, date: '2026-12-19' })

describe('ภาพรวม: เงินเข้า − เงินออก = เหลือใช้ได้จริง', () => {
  it('รวมเงินเดือนที่แล้ว รายรับ และของที่รูดบัตร', () => {
    const sale = tx({ type: 'income', category: 'other-inc', amount: 5000_00, refunds: [{ accountId: 'k', amount: 5000_00, forItem: 'g' }] })
    const buy = tx({ type: 'transfer', category: withSavings('transfer', true), accountId: 'sal', toAccountId: 'k', amount: 8500_00 })
    const move = tx({ type: 'transfer', category: withFundItems('card-fund@2026-12-25', ['g']), accountId: 'k', toAccountId: 's', amount: 13475_00 })
    const { money, flow } = page([salary, lunch, gadget, sale, buy, move])
    expect(money).toEqual({ inBank: 22000_00, cardDue: 13500_00, left: 8525_00, reserve: 13475_00, short: 25_00 })
    // เงินเดิมไม่ใช่เงินเข้า แต่หักจากเงินออก
    expect(flow).toMatchObject({ in: 14000_00, out: 5475_00, savings: 8500_00, savingsLeft: 0, others: 0 })
    expect(Object.fromEntries(flow.sources.map((s) => [s.category, s.amount]))).toEqual({ carry: 1000_00, salary: 8000_00, 'other-inc': 5000_00 })
  })

  it('เงินเดิมที่โอนมาแล้วยังไม่ได้ใช้ แยกออกจากเงินเข้า และยอดยังลงตัว', () => {
    const buy = tx({ type: 'transfer', category: withSavings('transfer', true), accountId: 'sal', toAccountId: 'k', amount: 8500_00 })
    const { money, flow } = page([salary, lunch, buy])
    expect(flow).toMatchObject({ in: 9000_00, out: 0, savings: 500_00, savingsLeft: 8000_00, others: 0 })
    expect(flow.in - flow.out + flow.savingsLeft + flow.others).toBe(money.left)
  })

  it('รูดบัตรแล้วยังไม่หัก หักเมื่อกันเงินไว้หรือจ่ายบิล และไม่หักซ้ำ', () => {
    const before = page([salary, lunch, gadget])
    expect(before.money.left).toBe(8500_00)
    expect(before.later).toBe(13500_00)
    expect(before.flow).toMatchObject({ in: 9000_00, out: 500_00, others: 0 })
    const fund = tx({ type: 'transfer', category: 'card-fund@2026-12-25', accountId: 'k', toAccountId: 's', amount: 5000_00, date: '2026-12-20' })
    const kept = page([salary, lunch, gadget, fund])
    expect(kept.money.left).toBe(3500_00)
    expect(kept.flow).toMatchObject({ out: 5500_00, others: 0 })
    expect(page([salary, lunch, gadget, fund, { ...fund, id: 'p', category: 'card-pay@2026-12-25', accountId: 's', toAccountId: 'c' }]).flow).toEqual(kept.flow)
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-12-25', accountId: 'k', toAccountId: 'c', amount: 5000_00, date: '2026-12-20' })
    const after = page([salary, lunch, gadget, pay])
    expect(after.money.left).toBe(3500_00)
    expect(after.flow.others).toBe(0)
  })

  it('บิลรอบก่อนที่ยังไม่จ่าย ยังไม่หักจากเงินเดือนที่แล้ว', () => {
    const old = tx({ accountId: 'c', amount: 300_00, date: '2026-11-10' })
    const { money, flow } = page([old, salary, lunch])
    expect(flow.sources[0]).toEqual({ category: 'carry', amount: 1000_00 })
    expect(flow.others).toBe(0)
    expect(money.left).toBe(8500_00)
  })

  it('รอบก่อนใช้เกิน นับเป็นเงินออก ไม่ใช่เงินเข้าติดลบ', () => {
    const old = tx({ amount: 1900_00, date: '2026-11-10' })
    const { money, flow } = page([old, salary, lunch])
    expect(flow).toMatchObject({ in: 8000_00, out: 1400_00, over: 900_00, others: 0 })
    expect(flow.sources.map((s) => s.category)).toEqual(['salary'])
    expect(flow.in - flow.out).toBe(money.left)
  })

  it('โอนเงินมาจ่ายบิลหลังขึ้นรอบใหม่ นับเป็นของรอบที่รูด และยอดเหลือยกไปรอบถัดไปพอดี', () => {
    const next = { key: '2026-12', start: '2026-12-25', end: '2027-01-24' } as typeof c
    const fund = tx({ type: 'transfer', category: 'card-fund@2026-12-25', accountId: 'sal', toAccountId: 'k', amount: 6000_00, date: '2026-12-26' })
    const txs = [salary, lunch, tx({ accountId: 'c', amount: 5800_00 }), fund]
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-12-25', accountId: 'k', toAccountId: 'c', amount: 5800_00, date: '2026-12-28' })
    for (const list of [txs, [...txs, pay]]) {
      const { money, flow } = page(list)
      expect(money.left).toBe(8700_00)
      expect(flow).toMatchObject({ in: 15000_00, out: 6300_00, others: 0 })
      expect(page(list, next).flow).toMatchObject({ sources: [{ category: 'carry', amount: 8700_00 }], others: 0 })
    }
  })

  it('ออกแทนคนอื่นที่ยังไม่ได้คืน แยกเป็นบรรทัดของตัวเอง พอได้คืนแล้วหายไป', () => {
    const meal = tx({ accountId: 'c', amount: 1000_00, shared: 600_00 })
    const back = { ...meal, refunds: [{ accountId: 's', amount: 600_00 }] }
    const cash = { ...meal, refunds: [{ accountId: 'cash', amount: 600_00 }] }
    for (const m of [meal, back, cash]) expect(page([salary, m]).flow).toMatchObject({ out: 0, others: 0 })
    const fund = tx({ type: 'transfer', category: 'card-fund@2026-12-25', accountId: 'k', toAccountId: 's', amount: 400_00 })
    expect(page([salary, meal, fund]).flow).toMatchObject({ out: 400_00, others: 0 })
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-12-25', accountId: 'k', toAccountId: 'c', amount: 1000_00 })
    expect(page([salary, meal, pay]).flow).toMatchObject({ out: 400_00, others: -600_00 })
    expect(page([salary, back, pay]).flow).toMatchObject({ out: 400_00, others: 0 })
    expect(page([salary, cash, pay]).flow).toMatchObject({ out: 1000_00, others: 0 })
  })
})

describe('เงินที่แค่ผ่านบัญชีไปจ่ายบัตร', () => {
  const sale = tx({ type: 'income', category: 'other-inc', amount: 5000_00, refunds: [{ accountId: 'k', amount: 5000_00, forItem: 'g' }] })
  const buy = tx({ type: 'transfer', category: withSavings('transfer', true), accountId: 'sal', toAccountId: 'k', amount: 8500_00 })
  const move = (amount: number) => tx({ type: 'transfer', category: withFundItems('card-fund@2026-12-25', ['g']), accountId: 'k', toAccountId: 's', amount })
  const pass = (txs: Transaction[]) => cardPass(accountSummary(accounts[1]!, txs, c, new Set(['sal'])), saleForCard(txs, 'k', cardFunding(txs, accounts)))

  it('โอนต่อไปจ่ายบัตรแล้ว หักออกเท่ากันทั้งสองฝั่ง ที่โอนเกินมาจากเงินในบัญชีเอง', () => {
    expect(pass([salary, gadget, sale, buy, move(13500_00)])).toEqual({ saleIn: 5000_00, savingsIn: 8500_00, sale: 5000_00, savings: 8500_00, relay: 0, total: 13500_00 })
    expect(pass([salary, gadget, sale, buy, move(13500_00), move(700_00)]).total).toBe(13500_00)
  })

  it('ยังไม่โอนหรือโอนบางส่วน นับเฉพาะส่วนที่ออกไปแล้ว', () => {
    expect(pass([salary, gadget, sale, buy])).toMatchObject({ saleIn: 5000_00, savingsIn: 8500_00, total: 0 })
    expect(pass([salary, gadget, sale, buy, move(6000_00)])).toMatchObject({ sale: 5000_00, savings: 1000_00, total: 6000_00 })
  })

  it('ของกินของใช้บนบัตรที่โอนจากเงินรอบนี้ นับเป็นจ่าย ส่วนที่รับมาโอนต่อไม่นับ', () => {
    const meal = tx({ accountId: 'c', amount: 700_00 })
    const eat = tx({ type: 'transfer', category: withFundItems('card-fund@2026-12-25', [meal.id]), accountId: 'k', toAccountId: 's', amount: 700_00 })
    const txs = [salary, lunch, gadget, sale, buy, move(13500_00), meal, eat]
    const s = accountSummary(accounts[1]!, txs, c, new Set(['sal']))
    expect(s.expense - pass(txs).total).toBe(500_00 + 700_00)
    const first = tx({ type: 'transfer', category: withFundItems('card-fund@2026-12-25', ['g']), accountId: 's', toAccountId: 'k', amount: 13500_00 })
    expect(pass([salary, gadget, first, move(13500_00)])).toMatchObject({ relay: 13500_00, total: 13500_00 })
  })

  it('ขายของที่ไม่ได้ผูกกับบัตร ยังเป็นรายรับปกติ', () => {
    expect(pass([salary, gadget, { ...sale, refunds: undefined }, move(5000_00)])).toMatchObject({ saleIn: 0, total: 0 })
  })
})

describe('บัญชีจ่ายบัตร', () => {
  it('ตั้งและเลิกได้ ทั้งบัญชีที่ไม่แยกกระเป๋าและที่แยกกระเป๋า โดยกระเป๋าเดิมไม่เปลี่ยน', () => {
    const plain = account('s', 'scb', { pockets: withCardPayer(undefined, true) })
    expect(isCardPayer(plain)).toBe(true)
    expect(pocketsOf(plain)).toEqual([])
    expect(withCardPayer(plain.pockets, false)).toBeUndefined()
    const pockets = [{ id: 'a', name: 'ใช้' }, { id: 'b', name: 'เก็บ', main: true }]
    const split = account('s', 'scb', { pockets: withCardPayer(pockets, true) })
    expect(isCardPayer(split)).toBe(true)
    expect(pocketsOf(split).map((p) => p.id)).toEqual(['a', 'b'])
    expect(withCardPayer(split.pockets, false)).toEqual(pockets)
    expect(isCardPayer({ ...plain, salary: true })).toBe(false)
  })

  const top = (txs: Transaction[]) => {
    const past = uptoCycle(txs, c.end)
    return cardTopUp(accounts[2]!, accounts.filter(isCredit), past, page(txs).money, cardFunding(txs, accounts))
  }
  const fund = (to: string, from: string, amount: number) =>
    tx({ type: 'transfer', category: withFundItems('card-fund@2026-12-25', ['g']), accountId: from, toAccountId: to, amount })

  it('รูดแล้วบอกยอดที่ต้องโอนเข้า โอนแล้วยอดลด จ่ายบิลแล้วเป็น 0', () => {
    expect(top([salary, gadget])).toEqual({ kept: 0, need: 13500_00, elsewhere: 0 })
    const part = fund('s', 'sal', 13200_00)
    expect(top([salary, gadget, part])).toEqual({ kept: 13200_00, need: 300_00, elsewhere: 0 })
    const rest = fund('s', 'k', 300_00)
    expect(top([salary, gadget, part, rest])).toEqual({ kept: 13500_00, need: 0, elsewhere: 0 })
    const pay = tx({ type: 'transfer', category: 'card-pay@2026-12-25', accountId: 's', toAccountId: 'c', amount: 13500_00, date: '2026-12-26' })
    expect(top([salary, gadget, part, rest, pay])).toEqual({ kept: 0, need: 0, elsewhere: 0 })
  })

  it('เงินที่กันไว้ในบัญชีอื่นต้องโอนต่อมา และเงินที่ถูกใช้ไปแล้วไม่นับ', () => {
    const sale = tx({ type: 'income', category: 'other-inc', amount: 5000_00, refunds: [{ accountId: 'k', amount: 5000_00, forItem: 'g' }] })
    expect(top([salary, gadget, sale])).toEqual({ kept: 0, need: 13500_00, elsewhere: 5000_00 })
    const all = fund('s', 'sal', 13500_00)
    expect(top([salary, gadget, all, tx({ accountId: 's', amount: 200_00 })])).toEqual({ kept: 13300_00, need: 200_00, elsewhere: 0 })
  })
})
