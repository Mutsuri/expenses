// ตัวเลขภาพรวมของรอบ ใช้ร่วมกันในหน้าภาพรวมและการ์ดหน้าแรก (ยอดจึงตรงกันเสมอ)
// บัญชีในภาพรวม: ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นเงินเข้า)
import type { Ref } from 'vue'
import type { Cycle } from '#shared/utils/cycle'
import { cardLater, cardTopUp, cycleFlow, cycleMoney, uptoCycle } from '#shared/utils/money'
import { accountRest, cardOwnSpend, carryTransfers, inCycle, inOverview, isCardPayer, isCredit, overview, sharedPending, totalSpend, txDate, type Account } from '#shared/utils/stats'

export function useOverview(cycle: Ref<Cycle>) {
  const { state, netTxs, ownTxs, cover, funding } = useStore()
  const all = computed(() => state.accounts as Account[])
  const salaryIds = computed(() => new Set(all.value.filter((a) => a.salary).map((a) => a.id)))
  const banks = computed(() => all.value.filter(inOverview))
  const cards = computed(() => all.value.filter(isCredit))
  const bankIds = computed(() => new Set(banks.value.map((a) => a.id)))
  const cardIds = computed(() => new Set(cards.value.map((a) => a.id)))

  const bank = computed(() => overview(banks.value, ownTxs.value, cycle.value, salaryIds.value, cover.value, all.value))
  // ฝั่งบัตรไม่นับช่วยออกที่ได้คืนเป็นเงินสด
  const credit = computed(() => overview(cards.value, ownTxs.value, cycle.value, salaryIds.value))
  // รายจ่ายรวมนับบัตรส่วนที่จ่ายเองทันทีที่รูด ไม่นับซ้ำตอนชำระบัตร
  const spend = computed(() => totalSpend(bank.value.total, cardOwnSpend(inCycle(ownTxs.value, cycle.value), cardIds.value)))

  // เงินเหลือจากเดือนที่แล้ว: ที่โอนมาใช้รอบนี้ และที่อยู่ในบัญชีเดิม หักเงินที่กันไว้จ่ายบัตรรอบก่อน
  const carried = computed(() => banks.value.flatMap((a) => carryTransfers(a, all.value, netTxs.value, cycle.value, salaryIds.value)))
  const rests = computed(() => new Map(bank.value.rows.map((r) => [r.account.id, accountRest(r.account, netTxs.value, cycle.value, salaryIds.value, r.summary)])))
  const before = computed(() => cycleMoney(banks.value, cards.value, netTxs.value.filter((t) => txDate(t) < cycle.value.start), funding.value))
  const held = computed(() => before.value.reserve)
  const carry = computed(() => carried.value.reduce((s, x) => s + x.amount, 0) + [...rests.value.values()].reduce((s, r) => s + r.remain + r.bill, 0) - held.value)

  const past = computed(() => uptoCycle(netTxs.value, cycle.value.end))
  const money = computed(() => cycleMoney(banks.value, cards.value, past.value, funding.value))
  // รูดบัตรแล้วแต่ยังไม่ได้จ่ายหรือกันเงินไว้: ยังไม่นับเป็นเงินออก
  const later = computed(() => cardLater(spend.value.card, sharedPending(inCycle(ownTxs.value, cycle.value), cardIds.value), money.value.short, before.value.short))
  const flow = computed(() => cycleFlow(bank.value.total, carry.value, spend.value.total - later.value, money.value.left))

  // บัญชีจ่ายบัตร (ถ้าตั้งไว้) และยอดที่ต้องโอนเข้าอีก
  const payer = computed(() => all.value.find(isCardPayer))
  const topUp = computed(() => (payer.value ? cardTopUp(payer.value, cards.value, past.value, money.value, funding.value) : null))

  return { payer, topUp, salaryIds, banks, cards, bankIds, cardIds, bank, credit, spend, carried, rests, held, later, carry, past, money, flow }
}
