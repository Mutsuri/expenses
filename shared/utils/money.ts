// ตัวเลขหลักของภาพรวม: เหลือใช้ได้จริง = เงินในบัญชี − ที่กันไว้จ่ายบัตร = เงินเข้า − เงินออก (± เงินที่ออกแทนคนอื่น)
// บัตรที่รูดแล้วแต่ยังไม่ได้จ่ายหรือกันเงินไว้ยังไม่หัก (short) หักเมื่อโอนมากันไว้หรือจ่ายบิล
import { CARRY, SAVINGS } from './categories'
import { balanceOf, cardReserve, fundOf, txDate, type Account, type CycleSummary, type Earmarks, type Transaction } from './stats'

export interface CycleMoney {
  /** เงินในบัญชีภาพรวม ณ สิ้นรอบ (รวมที่กันไว้จ่ายบัตร) */
  inBank: number
  /** ยอดบัตรทุกใบที่ยังไม่ได้จ่าย ณ สิ้นรอบ */
  cardDue: number
  /** เงินในบัญชีที่ไม่ได้กันไว้จ่ายบัตร */
  left: number
  /** เงินในบัญชีที่กันไว้จ่ายบัตรแล้ว */
  reserve: number
  /** ยอดบัตรที่ยังไม่ได้กันเงิน */
  short: number
}

/**
 * รายการที่นับถึงสิ้นรอบ: ใช้ txDate เหมือนตอนจัดเข้ารอบ บิลของรอบนี้ที่จ่าย (หรือโอนเงินมาจ่าย) หลังขึ้นรอบใหม่จึงนับเป็นของรอบนี้
 * ยอดเหลือของรอบจึงเท่ากับ "เหลือจากเดือนที่แล้ว" ของรอบถัดไป
 */
export const uptoCycle = (txs: Transaction[], end: string) => txs.filter((t) => txDate(t) <= end)

/** past = รายการที่หัก CashBack แล้ว (netTxs) ถึงสิ้นรอบ จาก uptoCycle */
export function cycleMoney(banks: readonly Account[], cards: readonly Account[], past: Transaction[], earmarks?: Earmarks): CycleMoney {
  const inBank = banks.reduce((s, a) => s + balanceOf(a, past), 0)
  const cardDue = cards.reduce((s, a) => s + Math.max(0, -balanceOf(a, past)), 0)
  const reserve = cardReserve(past, new Set(banks.map((a) => a.id)), new Set(cards.map((a) => a.id)), earmarks)
  return { inBank, cardDue, left: inBank - reserve, reserve, short: Math.max(0, cardDue - reserve) }
}

export interface CardTopUp {
  /** เงินจ่ายบัตรที่อยู่ในบัญชีจ่ายบัตรแล้ว */
  kept: number
  /** ต้องโอนเข้าอีกเท่าไรถึงจะพอจ่ายบัตรทุกใบ */
  need: number
  /** ส่วนของ need ที่กันไว้ในบัญชีอื่นแล้ว แค่โอนต่อมา */
  elsewhere: number
}

/** past = รายการถึงสิ้นรอบ (uptoCycle), money = cycleMoney ของรอบเดียวกัน */
export function cardTopUp(payer: Account, cards: readonly Account[], past: Transaction[], money: CycleMoney, earmarks?: Earmarks): CardTopUp {
  const reserved = cardReserve(past, new Set([payer.id]), new Set(cards.map((a) => a.id)), earmarks)
  // เงินที่กันไว้ถูกใช้ไปแล้ว: นับเท่าที่ยังอยู่จริง
  const kept = Math.max(0, Math.min(reserved, balanceOf(payer, past)))
  const need = Math.max(0, money.cardDue - kept)
  return { kept, need, elsewhere: Math.min(need, Math.max(0, money.reserve - reserved)) }
}

/** เงินที่เข้าบัญชีเพื่อจ่ายบัตรอยู่แล้ว (ขายของไปจ่ายของบนบัตร เงินเดิมไว้ซื้อของ) ไม่ใช่รายรับไว้ใช้ */
export interface CardPass {
  saleIn: number
  savingsIn: number
  /** ส่วนที่โอนต่อไปจ่ายบัตรแล้ว = แค่ผ่านบัญชีนี้ หักออกจากทั้งฝั่งรับและฝั่งโอนไปจ่ายบัตร */
  sale: number
  savings: number
  /** รับไว้จ่ายบัตรจากบัญชีอื่นแล้วโอนต่อ */
  relay: number
  total: number
}

/** รายรับในบัญชีที่ผูกไว้จ่ายของบนบัตร (txs = รายการของรอบ) */
export const saleForCard = (txs: Transaction[], accountId: string, earmarks?: Earmarks): number =>
  txs.reduce((s, t) => (t.type === 'income' && t.accountId === accountId ? s + Math.min(t.amount, earmarks?.income.get(t.id)?.amount ?? 0) : s), 0)

export function cardPass(s: CycleSummary, sales: number): CardPass {
  const savingsIn = s.byCategory.find((c) => c.type === 'income' && c.category === SAVINGS)?.amount ?? 0
  // ไม่เกินรายรับที่นับในรอบ (รอบก่อนเปิดบัญชีไม่มียอด)
  const saleIn = Math.min(sales, Math.max(0, s.income - savingsIn - fundOf(s).in))
  const sale = Math.min(saleIn, fundOf(s).out)
  const savings = Math.min(savingsIn, fundOf(s).out - sale)
  const relay = Math.min(fundOf(s).in, fundOf(s).out - sale - savings)
  return { saleIn, savingsIn, sale, savings, relay, total: sale + savings + relay }
}

/**
 * ส่วนที่จ่ายเองของบัตรที่รูดในรอบนี้แต่ยังไม่ได้จ่ายหรือกันเงินไว้ (ยังไม่นับเป็นเงินออก)
 * own = รูดบัตรส่วนที่จ่ายเอง, shared = ช่วยออกที่ยังไม่ได้คืน, short/before = ยอดที่ยังไม่ได้กันเงิน ณ สิ้นรอบนี้/รอบก่อน
 */
export const cardLater = (own: number, shared: number, short: number, before: number): number =>
  Math.max(0, Math.min(own, short - before - shared))

export interface CycleFlow {
  /** ที่มาของเงิน (หมวดรายรับ และ CARRY = จากเดือนที่แล้ว) */
  sources: { category: string; amount: number }[]
  /** ไม่รวมเงินเดิมที่โอนมาซื้อของ (ไม่ใช่รายรับ) */
  in: number
  /** ออกจากเงินรอบนี้ = รายจ่ายทั้งหมด − savings + over */
  out: number
  /** รอบก่อนใช้เกิน (เงินยกมาติดลบ) ต้องเอาเงินรอบนี้ไปชดเชย จึงอยู่ฝั่งเงินออก ไม่ใช่เงินเข้าติดลบ */
  over: number
  /** รายจ่ายส่วนที่จ่ายด้วยเงินเดิม */
  savings: number
  /** เงินเดิมที่โอนมาแล้วแต่ยังไม่ได้ใช้ */
  savingsLeft: number
  /** ส่วนต่างให้ลงตัวกับเหลือใช้ได้จริง: ติดลบ = ออกแทนคนอื่นยังไม่ได้คืน, บวก = ได้คืนของที่ออกแทนไปก่อนรอบนี้ */
  others: number
}

/** เงินเข้า − เงินออก + savingsLeft + others = left เสมอ (spend = รายจ่ายที่ไม่รวม cardLater) */
export function cycleFlow(total: CycleSummary, carry: number, spend: number, left: number): CycleFlow {
  const income = total.byCategory.filter((c) => c.type === 'income')
  const moved = income.filter((c) => c.category === SAVINGS).reduce((s, c) => s + c.amount, 0)
  const sources = income.filter((c) => c.category !== SAVINGS).map((c) => ({ category: c.category, amount: c.amount }))
  const had = Math.max(0, carry)
  const over = had - carry
  if (had) sources.unshift({ category: CARRY, amount: had })
  const savings = Math.min(moved, Math.max(0, spend))
  return { sources, in: total.income - moved + had, out: spend - savings + over, over, savings, savingsLeft: moved - savings, others: left - (total.income + carry - spend) }
}
