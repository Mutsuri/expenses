import { describe, expect, it } from 'vitest'
import { cardFunding, fundItemIds, fundStatementOf, incomeItemOf, withFundItems, withSavings } from '../shared/utils/funding'
import { accountCycles } from '../shared/utils/history'
import { accountCategoryOf, accountSummary, balanceOf, cardReserve, isCardFund, isFromSavings, summarizeGroup, txDate, type Account, type Transaction } from '../shared/utils/stats'

const account = (id: string, bankId: string, p: Partial<Account> = {}): Account => ({ id, bankId, name: id, last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0, ...p })
const accounts = [account('sal', 'bbl', { salary: true }), account('k', 'kbank'), account('s', 'scb'), account('c', 'credit')]
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), accountId: 'c', type: 'expense', amount: 0, category: 'online-shop', date: '2026-12-20', note: '', createdAt: 0, updatedAt: 0, ...p,
})
const FUND = 'card-fund@2026-12-25'
const cards = new Set(['c'])
const banks = new Set(['k', 's'])

const cpu = tx({ id: 'cpu', amount: 13500_00, date: '2026-12-19' })
const sale = tx({ id: 'sale', accountId: 'k', type: 'income', category: 'other-inc', amount: 5000_00, createdAt: 1, refunds: [{ accountId: 'k', amount: 5000_00, forItem: 'cpu' }] })
const move = (id: string, from: string, to: string, amount: number, createdAt: number, category = withFundItems(FUND, ['cpu'])) =>
  tx({ id, type: 'transfer', accountId: from, toAccountId: to, amount, category, createdAt })
const reserve = (list: Transaction[], ids = banks) => cardReserve(list, ids, cards, cardFunding(list, accounts))

describe('ขายของเก่าไปจ่ายของใหม่บนบัตร', () => {
  it('ขายได้ 5,000 ของราคา 13,500 ต้องโอนเพิ่ม 8,500 พอดี', () => {
    const item = cardFunding([cpu, sale], accounts).items.get('cpu')!
    expect(item.need - item.funded).toBe(8500_00)
    const after = cardFunding([cpu, sale, move('t1', 'sal', 'k', 8500_00, 2)], accounts)
    expect(after.items.get('cpu')!.funded).toBe(13500_00)
    expect(after.items.get('cpu')!.sources.map((s) => [s.fund.id, s.amount])).toEqual([['sale', 5000_00], ['t1', 8500_00]])
  })

  it('โอนต่อจากบัญชีที่กันเงินไว้ไปบัญชีจ่ายบัตร เป็นการย้ายที่ ไม่ใช่กันเพิ่ม', () => {
    const list = [cpu, sale, move('t1', 'sal', 'k', 8500_00, 2), move('t2', 'k', 's', 13500_00, 3)]
    const f = cardFunding(list, accounts)
    expect(f.items.get('cpu')!.funded).toBe(13500_00)
    expect(f.items.get('cpu')!.held.get('k')).toBe(0)
    expect(f.items.get('cpu')!.held.get('s')).toBe(13500_00)
    expect(f.byFund.get('t2')!.map((p) => p.amount)).toEqual([13500_00])
    expect(f.relayed.get('t2')).toBe(13500_00)
  })

  it('โอน 13,200 ทั้งที่ไม่ได้ติ๊กก้อน 8,500: ยังขาด 300', () => {
    const list = [cpu, sale, move('t1', 'sal', 'k', 8500_00, 2, 'transfer'), move('t2', 'k', 's', 13200_00, 3)]
    const item = cardFunding(list, accounts).items.get('cpu')!
    expect(item.need - item.funded).toBe(300_00)
  })

  it('เงินกันไว้จ่ายบัตรไม่นับซ้ำ แม้บิลมีของชิ้นอื่นที่ยังไม่ได้กันเงิน', () => {
    const other = tx({ id: 'other', amount: 20000_00, date: '2026-12-10' })
    expect(reserve([cpu, other, sale])).toBe(5000_00)
    const list = [cpu, other, sale, move('t1', 'sal', 'k', 8500_00, 2), move('t2', 'k', 's', 13500_00, 3)]
    expect(reserve(list)).toBe(13500_00)
    expect(reserve(list, new Set(['k']))).toBe(0)
    expect(reserve(list, new Set(['s']))).toBe(13500_00)
  })

  it('ของที่กันเงินครบก่อนแล้ว ขายของทีหลังเป็นเงินใช้ได้ตามปกติ', () => {
    const late = { ...sale, date: '2026-12-21' }
    const list = [cpu, move('t2', 'k', 's', 13500_00, 3), late]
    expect(cardFunding(list, accounts).income.size).toBe(0)
    expect(reserve(list)).toBe(13500_00)
  })

  it('รายการบนบัตรถูกลบ หรือไม่ได้ผูก: เป็นรายรับธรรมดา', () => {
    expect(cardFunding([sale], accounts).byFund.size).toBe(0)
    expect(reserve([sale])).toBe(0)
    expect(incomeItemOf(sale)).toBe('cpu')
    expect(incomeItemOf({ type: 'expense', refunds: sale.refunds })).toBe('')
  })

  it('ยังนับเป็นรายรับ และยอดบัญชีเพิ่มครั้งเดียว', () => {
    expect(balanceOf(accounts[1]!, [sale])).toBe(5000_00)
    expect(summarizeGroup([sale], 0, banks)).toMatchObject({ income: 5000_00, refunded: 0 })
  })
})

describe('โอนจากบัญชีเงินเดือนไปซื้อของ หักจากเงินเดิม', () => {
  const salary = new Set(['sal'])
  const cycle = { start: '2026-11-25', end: '2026-12-24' }
  const pay = tx({ accountId: 'sal', type: 'income', category: 'salary', amount: 20000_00, date: '2026-11-25' })
  const daily = move('d', 'sal', 'k', 6000_00, 1, 'transfer')
  const buy = (category: string, amount = 8500_00) => move('b', 'sal', 'k', amount, 2, withSavings(category, true))
  const sal = { ...accounts[0]!, openingBalance: 100000_00, createdAt: Date.UTC(2026, 10, 1) }

  it('หมวดเก็บเครื่องหมายร่วมกับรายการบนบัตรได้ และเอาออกได้', () => {
    const c = withSavings(withFundItems(FUND, ['cpu']), true)
    expect(c).toBe('card-fund@2026-12-25#savings,cpu')
    expect(fundItemIds(c)).toEqual(['cpu'])
    expect(fundStatementOf(c)).toBe('2026-12-25')
    const t = move('x', 'sal', 'k', 1, 0, c)
    expect([isFromSavings(t), isCardFund(t), txDate(t)]).toEqual([true, true, '2026-12-10'])
    expect(withSavings(c, false)).toBe(withFundItems(FUND, ['cpu']))
    expect(withSavings('transfer', true)).toBe('transfer#savings')
    expect(withSavings('transfer#savings', false)).toBe('transfer')
  })

  it('ไม่เป็นรายจ่ายของรอบ ซื้อแพงกว่าเงินเดือนก็ไม่ติดลบ', () => {
    for (const category of ['transfer', withFundItems(FUND, ['cpu'])]) {
      const s = accountSummary(sal, [pay, daily, buy(category, 50000_00)], cycle, salary)
      expect(s).toMatchObject({ income: 20000_00, expense: 6000_00, net: 14000_00, savings: 50000_00 })
    }
  })

  it('ยอดคงเหลือลดตามจริง และตรงกับสถิติรายรอบ', () => {
    const list = [pay, daily, buy('transfer')]
    const rows = accountCycles(sal, list, { paydayDay: 25, holidays: [] }, '2026-12-20', salary)
    expect(rows[0]!.summary.closing).toBe(balanceOf(sal, list))
    expect(balanceOf(sal, list)).toBe(105500_00)
  })

  it('อยู่หมวดของตัวเอง และมีผลเฉพาะบัญชีเงินเดือน', () => {
    const t = buy('transfer')
    expect(accountCategoryOf(t, 'sal', salary)).toEqual({ type: 'expense', category: 'savings' })
    expect(accountCategoryOf(t, 'k', salary)).toEqual({ type: 'income', category: 'savings' })
    expect(accountSummary(accounts[1]!, [t], cycle, salary)).toMatchObject({ income: 8500_00, savings: 0 })
    expect(accountSummary(accounts[0]!, [t], cycle, new Set())).toMatchObject({ expense: 8500_00, savings: 0 })
  })
})
