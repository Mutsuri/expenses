import { describe, expect, it } from 'vitest'
import { cardFunding, fundItemIds, fundStatementOf, withFundItems } from '../shared/utils/funding'
import { cardReserve, isCardFund, txDate, type Account, type Transaction } from '../shared/utils/stats'

const account = (id: string, bankId: string): Account => ({ id, bankId, name: id, last4: '', openingBalance: 0, createdAt: 0, updatedAt: 0 })
const accounts = [account('a', 'kbank'), account('b', 'scb'), account('c', 'credit'), account('cash', 'cash')]
const tx = (p: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(), accountId: 'c', type: 'expense', amount: 0, category: 'food', date: '2026-11-29', note: '', createdAt: 0, updatedAt: 0, ...p,
})
const fund = (id: string, amount: number, items: string[], createdAt = 0) =>
  tx({ id, accountId: 'a', toAccountId: 'b', type: 'transfer', amount, category: withFundItems('card-fund@2026-12-25', items), date: '2026-11-30', createdAt })

const makro = tx({ id: 'makro', amount: 1259_00, shared: 860_00, refunds: [{ accountId: 'b', amount: 800_00 }, { accountId: 'cash', amount: 60_00 }] })
const yaki = tx({ id: 'yaki', amount: 710_00, shared: 700_00, refunds: [{ accountId: 'b', amount: 700_00 }] })
const ting = tx({ id: 'ting', amount: 1102_00 })
const list = [makro, yaki, ting]

describe('หมวดของโอนไปจ่ายบัตร', () => {
  const c = withFundItems('card-fund@2026-12-25', ['x', 'y'])

  it('เก็บรายการที่เลือก และแก้/ล้างได้', () => {
    expect(c).toBe('card-fund@2026-12-25#x,y')
    expect(fundItemIds(c)).toEqual(['x', 'y'])
    expect(withFundItems(c, ['z'])).toBe('card-fund@2026-12-25#z')
    expect(withFundItems(c, [])).toBe('card-fund@2026-12-25')
    expect(fundItemIds('card-fund@2026-12-25')).toEqual([])
    expect(fundStatementOf(c)).toBe('2026-12-25')
  })

  it('ยังจัดเข้ารอบและนับเป็นเงินกันไว้เหมือนเดิม', () => {
    const f = fund('f', 500_00, ['ting'])
    expect(isCardFund(f)).toBe(true)
    expect(txDate(f)).toBe('2026-12-10')
    expect(cardReserve([ting, f], new Set(['a', 'b']), new Set(['c']))).toBe(500_00)
  })
})

describe('cardFunding', () => {
  it('ยอดที่ต้องเตรียม: หักช่วยออกที่เข้าธนาคาร ไม่หักเงินสดและที่ยังไม่ได้คืน', () => {
    const wait = tx({ id: 'wait', amount: 100_00, shared: 40_00 })
    const { items } = cardFunding([...list, wait], accounts)
    expect([...items.values()].map((i) => i.need)).toEqual([459_00, 10_00, 1102_00, 100_00])
  })

  it('เงินคืนที่เลิกติ๊กไว้จ่ายบัตร ต้องเตรียมเงินแทน', () => {
    const off = { ...yaki, refunds: [{ accountId: 'b', amount: 700_00, forCard: false }] }
    expect(cardFunding([off], accounts).items.get('yaki')!.need).toBe(710_00)
  })

  it('เงินคืนเลือกไว้จ่ายของรายการอื่นได้', () => {
    const other = { ...yaki, refunds: [{ accountId: 'b', amount: 700_00, forItem: 'ting' }] }
    const { items } = cardFunding([other, ting], accounts)
    expect(items.get('yaki')!).toMatchObject({ need: 710_00, funded: 0 })
    expect(items.get('ting')!).toMatchObject({ need: 1102_00, funded: 700_00 })
    expect(items.get('ting')!.sources).toMatchObject([{ accountId: 'b', amount: 700_00 }])
    // รายการปลายทางถูกลบ: กลับไปจ่ายของรายการเดิม
    expect(cardFunding([other], accounts).items.get('yaki')!.need).toBe(10_00)
  })

  it('รายการเดียวรับจากหลายโอน', () => {
    const { items, byFund } = cardFunding([...list, fund('f1', 1511_00, ['makro', 'yaki', 'ting'], 1), fund('f2', 60_00, ['makro'], 2)], accounts)
    expect([...items.values()].map((i) => i.funded)).toEqual([459_00, 10_00, 1102_00])
    expect(items.get('makro')!.sources.map((s) => [s.fund.id, s.amount])).toEqual([['f1', 399_00], ['f2', 60_00]])
    expect(byFund.get('f2')!.map((p) => [p.item.tx.id, p.amount])).toEqual([['makro', 60_00]])
  })

  it('รายการที่ลบไปแล้วไม่นับ และโอนเกินไม่กันเกินยอด', () => {
    const { items, byFund } = cardFunding([ting, fund('f', 5000_00, ['gone', 'ting'])], accounts)
    expect(items.get('ting')!.funded).toBe(1102_00)
    expect(byFund.get('f')).toHaveLength(1)
  })
})
