// เงินจ่ายบิลอยู่รอบเดียวกับวันที่รูด: บิลตัดวันที่ 25 แต่รอบใหม่เริ่มวันเงินเดือนออก (วันที่ 25 หรือก่อนหน้า)
// ของที่รูดตั้งแต่วันเงินเดือนออกถึงวันที่ 25 จึงอยู่บิลนี้แต่เป็นรายจ่ายของรอบใหม่ เงินที่จ่ายส่วนนั้นต้องอยู่รอบใหม่ด้วย
// คำนวณสดทุกครั้ง ไม่บันทึก: รายการที่จ่ายของสองรอบแบ่งเป็นสองส่วนตอนแสดงผล
import { cycleOf, type CycleSettings } from './cycle'
import { fundItemIds } from './funding'
import { billOf, isCardFund, isCardPay, isCredit, isSplitPocket, joinPockets, statementOfDate, toPocketParts, txDate, type Account, type Transaction } from './stats'

/** ยอดของบิลที่เป็นของแต่ละรอบ (คีย์ = วันแรกของรอบ) */
type Share = Map<string, number>

/** ตัดกระเป๋าปลายทางที่แบ่งไว้ตามยอดของแต่ละส่วน (รวมทุกส่วนเท่าเดิม) */
function cutPockets(t: Transaction, account: Account, amounts: number[]): (string | undefined)[] {
  if (!isSplitPocket(t.toPocket)) return amounts.map(() => t.toPocket)
  const rest = toPocketParts(t, account)
  return amounts.map((amount) => {
    const got: { pocket: string; amount: number }[] = []
    for (const p of rest) {
      const used = Math.min(p.amount, amount)
      if (used <= 0) continue
      p.amount -= used
      amount -= used
      got.push({ pocket: p.pocket, amount: used })
    }
    return joinPockets(got)
  })
}

/**
 * จัดเงินจ่ายบิล (และเงินที่โอนมาจ่ายบิล) เข้ารอบตามวันที่รูด จ่ายของรอบเก่าก่อน ส่วนที่เกินบิลอยู่รอบเดิมของบิล
 * โอนที่เลือกรายการไว้และทุกรายการอยู่รอบเดียวกัน ไปอยู่รอบนั้น
 * txs = รายการที่หัก CashBack แล้ว
 */
export function withBillCycles(txs: Transaction[], accounts: readonly Account[], s: CycleSettings): Transaction[] {
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const starts = new Map<string, string>()
  const startOf = (date: string) => {
    const known = starts.get(date)
    if (known) return known
    const start = cycleOf(date, s).start
    starts.set(date, start)
    return start
  }

  // บิลของแต่ละบัตร และรวมทุกบัตร (คีย์ '*')
  const bills = new Map<string, Share>()
  const charges = new Map<string, Transaction>()
  for (const t of txs) {
    const card = byId.get(t.accountId)
    if (t.type === 'transfer' || !card || !isCredit(card)) continue
    charges.set(t.id, t)
    const start = startOf(t.date)
    for (const who of [card.id, '*']) {
      const key = `${who}@${statementOfDate(t.date)}`
      const share: Share = bills.get(key) ?? new Map()
      share.set(start, (share.get(start) ?? 0) + (t.type === 'expense' ? t.amount : -t.amount))
      bills.set(key, share)
    }
  }

  // ยอดที่ยังไม่ได้จัดของแต่ละปลายทาง: จ่ายบัตรคิดทีละใบ โอนมาจ่ายคิดทีละบัญชีที่รับ
  const left = new Map<string, Share>()
  const parts = new Map<string, { start: string; amount: number }[]>()
  const pickedStart = (t: Transaction) => {
    if (!isCardFund(t)) return ''
    const found = new Set(fundItemIds(t.category).flatMap((id) => (charges.has(id) ? [startOf(charges.get(id)!.date)] : [])))
    return found.size === 1 ? [...found][0]! : ''
  }
  const moves = txs
    .filter((t) => (isCardPay(t) || isCardFund(t)) && t.toAccountId)
    .map((t) => ({ t, picked: pickedStart(t) }))
    .sort((a, b) => Number(!a.picked) - Number(!b.picked) || (a.t.date === b.t.date ? a.t.createdAt - b.t.createdAt : a.t.date < b.t.date ? -1 : 1))
  for (const { t, picked } of moves) {
    const usual = startOf(txDate(t))
    const share = bills.get(`${isCardPay(t) ? t.toAccountId : '*'}@${billOf(t)}`)
    if (!share || [...share.keys()].every((k) => k === usual)) continue
    const key = `${isCardPay(t) ? 'pay' : 'fund'}:${t.toAccountId}@${billOf(t)}`
    const rest: Share = left.get(key) ?? new Map(share)
    left.set(key, rest)
    const got: Share = new Map()
    let amount = t.amount
    const give = (start: string, v: number) => {
      if (v <= 0) return
      got.set(start, (got.get(start) ?? 0) + v)
      rest.set(start, (rest.get(start) ?? 0) - v)
      amount -= v
    }
    if (picked) give(picked, amount)
    for (const start of [...rest.keys()].sort()) give(start, Math.min(amount, rest.get(start)!))
    give(usual, amount)
    parts.set(t.id, [...got].sort(([a], [b]) => (a < b ? -1 : 1)).map(([start, v]) => ({ start, amount: v })))
  }
  if (!parts.size) return txs

  return txs.flatMap((t) => {
    const list = parts.get(t.id)
    if (!list) return t
    const usual = startOf(txDate(t))
    const pockets = cutPockets(t, byId.get(t.toAccountId!) ?? ({} as Account), list.map((p) => p.amount))
    return list.map((p, i) => ({
      ...t,
      id: i ? `${t.id}:${p.start}` : t.id,
      amount: p.amount,
      toPocket: pockets[i],
      cycleDate: p.start === usual ? undefined : p.start,
      partOf: list.length > 1 ? { id: t.id, amount: t.amount } : undefined,
    }))
  })
}
