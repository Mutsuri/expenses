<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { accountCycles, type CycleRow } from '#shared/utils/history'
import { cycleOf, shiftCycle, todayISO, type Cycle } from '#shared/utils/cycle'
import { formatCycleShort, formatDay, formatMoney } from '#shared/utils/format'
import { cardBill } from '#shared/utils/card'
import { CARD_FUND, CARD_PAY, CARRY, REIMBURSE, SAVINGS, TRANSFER_IN, TRANSFER_OUT, type TxType } from '#shared/utils/categories'
import { nettedCashback } from '#shared/utils/cashback'
import { cardPass, saleForCard } from '#shared/utils/money'
import { isCardPayer, accountCategoryOf, accountRest, accountSummary, balanceOf, billPocket, carryParts, carrySources, carrySpent, carryTransfers, EXTRA_INCOME, inCycle, involves, isCardPay, isCash, isPocketMove, isCredit, isReimburse, pocketAmount, pocketBalance, pocketsOf, refundExtraFor, refundFor, resolvePocket, signedFor, summarize, touchesPocket, txDate, txInPocket, type Account, type Transaction } from '#shared/utils/stats'

const { state, netTxs, ownTxs, cover, cycleSettings, funding } = useStore()
const route = useRoute()
const id = route.params.id as string

const account = computed(() => state.accounts.find((a) => a.id === id))
const bank = computed(() => bankById(account.value?.bankId ?? 'other'))
const txs = computed(() => netTxs.value.filter((t) => involves(t, id)))

const tab = ref<'list' | 'stats'>(route.query.tab === 'stats' ? 'stats' : 'list')
const cycleKey = ref(cycleOf(todayISO(), cycleSettings.value).key)
const cycle = computed(() => shiftCycle(cycleKey.value, 0, cycleSettings.value))

const balance = computed(() => (account.value ? balanceOf(account.value, txs.value) : 0))
// บัญชีรับเงินเดือนซ่อนยอดเงินได้ (ปุ่มตา ใช้ค่าเดียวกับหน้าแรก)
const { hidden: salaryHidden } = useHideSalary()
// บัตรเครดิต: แสดงยอดใช้ไปของรอบนี้แทนยอดคงเหลือ
const credit = computed(() => !!account.value && isCredit(account.value))
// ช่วยออกที่คืนเป็นเงินสดนับเป็นจ่ายเอง เหมือนหน้าภาพรวม (หน้าเงินสดเองนับเงินได้คืนตามจริง)
const cash = computed(() => !!account.value && isCash(account.value))
const viewTxs = computed(() => (cash.value ? txs.value : ownTxs.value.filter((t) => involves(t, id))))
const viewCycleTxs = computed(() => inCycle(viewTxs.value, cycle.value).filter((t) => !t.auto))
// บัตรเครดิต: บิลที่สรุปแล้ว (ชำระแล้วเป็น 0) และยอดรอบบิลที่กำลังใช้
const bill = computed(() => (account.value && credit.value ? cardBill(account.value, txs.value, todayISO()) : null))
const periodSummary = computed(() =>
  bill.value ? summarize(inCycle(viewTxs.value, { start: bill.value.periodStart, end: bill.value.periodEnd }), 0, id) : null,
)
// ย้ายเงินเหลืออัตโนมัติไม่แสดงเป็นรายการ และไม่นับเข้า/ออก (นับเป็นเงินเดิมในกระเป๋าปลายทาง)
const cycleTxs = computed(() => inCycle(txs.value, cycle.value).filter((t) => !t.auto))

const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))
const history = computed(() =>
  account.value ? accountCycles(account.value, cash.value ? netTxs.value : ownTxs.value, cycleSettings.value, todayISO(), salaryIds.value, cover.value) : [],
)
// เงินเดิมในกระเป๋าตอนขึ้นรอบ (หลังย้ายเงินเหลืออัตโนมัติ ไม่รวมที่โอนออกไปให้บัญชีอื่นใช้ต่อ)
function pocketOpening(a: Account, pocketId: string, c: Cycle) {
  const sent = carrySpent(a, txs.value, c, salaryIds.value).reduce((sum, x) => (resolvePocket(a, x.tx.pocket) === pocketId ? sum + x.amount : sum), 0)
  return pocketBalance(a, txs.value.filter((t) => txDate(t) < c.start || (t.auto && t.date === c.start)), pocketId) - sent
}
// สถิติแยกตามกระเป๋า เริ่มที่กระเป๋าแรก ('' = ทุกกระเป๋า)
const statPick = ref<string>()
const statPockets = computed(() => {
  const list = pocketsOf(account.value)
  return list.length ? [...list.map((x) => ({ id: x.id, name: x.name })), { id: '', name: 'ทุกกระเป๋า' }] : []
})
const statPocket = computed(() => statPick.value ?? statPockets.value[0]?.id ?? '')
// ยกมา + รับ − จ่าย = คงเหลือ ส่วนที่ไม่อยู่ในรับ/จ่ายบอกไว้ใต้ช่อง (ยกมาของรอบ = คงเหลือรอบก่อน + ที่กระเป๋าอื่นย้ายมาให้ตอนขึ้นรอบ)
interface StatRow extends CycleRow {
  opening: number
  notes: { opening: string; income: string; expense: string; closing: string }
}
const shownStats = computed<StatRow[]>(() => {
  const a = account.value as Account | undefined
  if (!a) return []
  const none = { opening: '', income: '', expense: '', closing: '' }
  // สถิติของบัตร: CashBack รวมที่หักในรายการแล้วด้วย (เหมือนกล่องสรุป)
  if (credit.value)
    return history.value.map((h) => ({ ...h, opening: h.carriedIn + h.starting, notes: none, summary: { ...h.summary, income: h.summary.income + nettedCashback(inCycle(txs.value, h.cycle), new Set([id])) } }))
  const pocketId = statPocket.value
  const autos = pocketId ? txs.value.filter((t) => t.auto) : []
  const rows = history.value.map((h): StatRow => {
    const { start, end } = h.cycle
    let summary = h.summary
    let opening = h.carriedIn + h.starting
    if (pocketId) {
      const list = inCycle(viewTxs.value, h.cycle).filter((t) => !t.auto).flatMap((t) => txInPocket(t, a, pocketId) ?? [])
      const closing = pocketBalance(a, txs.value.filter((t) => txDate(t) <= end), pocketId)
      summary = { ...accountSummary(a, viewTxs.value, h.cycle, salaryIds.value, cover.value, list), closing }
      opening = pocketBalance(a, txs.value.filter((t) => txDate(t) < start || (t.auto && t.date === start)), pocketId)
    }
    const next = shiftCycle(h.cycle.key, 1, cycleSettings.value).start
    const sentTo = pockets.value.find((x) => x.id === autos.find((t) => t.date === next && t.pocket === pocketId)?.toPocket)?.name
    const got = autos.reduce((v, t) => (t.date === start && t.toPocket === pocketId ? v + t.amount : v), 0)
    const moved = carrySpent(a, txs.value, h.cycle, salaryIds.value).reduce((v, x) => (!pocketId || resolvePocket(a, x.tx.pocket) === pocketId ? v + x.amount : v), 0)
    const diff = summary.closing - (opening + summary.income - summary.expense - moved - summary.savings)
    // ออกแทนคนอื่น (ไม่ได้คืนเข้าบัญชีนี้) นับเป็นจ่าย ให้แถวลงตัว
    if (diff < 0) summary = { ...summary, expense: summary.expense - diff }
    return {
      ...h, summary, opening,
      notes: {
        opening: got ? `รวมย้ายมา ${formatMoney(got)}` : '',
        income: diff > 0 ? `ได้คืน ${formatMoney(diff)}` : '',
        expense: [moved ? `โอนไปใช้ต่อ ${formatMoney(moved)}` : '', summary.savings ? `ซื้อของ (เงินเดิม) ${formatMoney(summary.savings)}` : ''].filter(Boolean).join(' · '),
        closing: sentTo ? `→ ย้ายไป${sentTo}` : '',
      },
    }
  })
  // รอบก่อนมีกระเป๋านี้ไม่ต้องแสดง
  const first = rows.findLastIndex((x) => x.summary.income || x.summary.expense || x.summary.closing)
  return rows.slice(0, Math.max(first, 0) + 1)
})
const STAT_COLS = [
  { key: 'opening', label: 'ยกมา', color: '' },
  { key: 'income', label: 'รับ', color: 'text-income' },
  { key: 'expense', label: 'จ่าย', color: 'text-expense' },
  { key: 'closing', label: 'คงเหลือ', color: '' },
] as const
const statCols = computed(() =>
  credit.value ? STAT_COLS.slice(1).map((c) => ({ ...c, label: c.key === 'income' ? 'CashBack' : c.key === 'expense' ? 'ใช้ไป' : c.label })) : [...STAT_COLS],
)
const statValue = (r: StatRow, key: (typeof STAT_COLS)[number]['key']) => (key === 'opening' ? r.opening : r.summary[key])
// รอบก่อนเปิดบัญชีไม่มีข้อมูล แสดงเป็นศูนย์
const row = computed<CycleRow>(
  () =>
    history.value.find((r) => r.cycle.key === cycleKey.value) ?? {
      cycle: cycle.value,
      carriedIn: 0,
      starting: 0,
      summary: summarize([], 0),
    },
)

// ส่วนที่ทำให้เหลือรอบนี้ตรงกับคงเหลือ เงินเหลือจากเดือนที่แล้วนับรวมในรายรับ
const rest = computed(() => (account.value ? accountRest(account.value as Account, txs.value, cycle.value, salaryIds.value, row.value.summary) : undefined))
const carry = computed(() => (rest.value ? rest.value.remain + rest.value.bill : 0))
// เงินเดือนที่แล้วที่บัญชีอื่นโอนมา
const lastInTxs = computed(() => (account.value ? carryTransfers(account.value as Account, state.accounts as Account[], netTxs.value, cycle.value, salaryIds.value) : []))
const lastIn = computed(() => new Map(lastInTxs.value.map((x) => [x.tx.id, x.amount])))
const carryHere = computed(() => (account.value && rest.value ? carryParts(account.value as Account, txs.value, cycle.value, salaryIds.value, rest.value) : []))
// ที่มาของจากเดือนที่แล้ว (ก้อนเดียวไม่ต้องแจกแจง)
const carryFrom = computed(() => {
  if (!account.value) return []
  const nameOf = (aid: string) => {
    const a = state.accounts.find((x) => x.id === aid)
    return a?.name || bankById(a?.bankId ?? 'other').name
  }
  const list = carrySources(account.value as Account, carryHere.value, lastInTxs.value, nameOf)
  return list.length > 1 ? list : []
})
// เงินที่แค่ผ่านบัญชีนี้ไปจ่ายบัตร ไม่นับเป็นรายรับหรือรายจ่าย (ตามกระเป๋าที่เลือก)
const pass = computed(() => cardPass(breakdown.value, credit.value ? 0 : saleForCard(pocketTxs.value, id, funding.value)))
// รายรับมาจากไหน: เงินเดือน / เงินเหลือเดือนที่แล้วที่โอนมา / โอนอื่น / รับไว้จ่ายบัตร / อื่น ๆ (มีอย่างเดียวไม่ต้องแจกแจง)
const incomeParts = computed(() => {
  const a = account.value
  if (!a || credit.value) return []
  // เลือกกระเป๋าอยู่: เฉพาะกระเป๋านั้น
  const s = breakdown.value
  const had = pocketCarry.value
  const of = (category: string) => s.byCategory.find((c) => c.type === 'income' && c.category === category)?.amount ?? 0
  const last = pocketLast.value
  const moved = pocketMoved.value.reduce((sum, x) => sum + x.value, 0)
  const from = !pocketFilter.value ? carryFrom.value : moved ? [{ label: 'เหลือเดิมในกระเป๋า', value: last + had - moved }, ...pocketMoved.value].filter((x) => x.value) : []
  const parts: { label: string; value: number; from?: { label: string; value: number }[] }[] = [
    { label: 'เงินเดือน', value: of('salary') },
    { label: 'เงินเดิมไว้ซื้อของ', value: of(SAVINGS) - pass.value.savings },
    { label: 'จากเดือนที่แล้ว', value: last + had, from },
    { label: 'รับโอนอื่น', value: of(TRANSFER_IN) - last },
    { label: 'รับไว้จ่ายบัตร', value: of(CARD_FUND) - pass.value.relay + pass.value.saleIn - pass.value.sale },
  ]
  const list = [...parts, { label: 'อื่น ๆ', value: s.income + had - pass.value.total - parts.reduce((sum, p) => sum + p.value, 0) }].filter((p) => p.value)
  return list.length > 1 || list.some((p) => p.label !== 'เงินเดือน' && p.label !== 'อื่น ๆ') ? list : []
})

// ตัวกรองรายการ: รับ/จ่าย มองจากบัญชีนี้ (โอนเข้า = รับ, โอนออก = จ่าย)
const filterDir = ref<'all' | 'income' | 'expense'>('all')
const dirOf = (t: Transaction) => (signedFor(t, id) >= 0 ? 'income' : 'expense')
const pockets = computed(() => pocketsOf(account.value))
const pocketFilter = ref('')
const pocketRows = computed(() =>
  account.value
    ? pockets.value.map((p) => {
        let income = 0
        let expense = 0
        // ย้ายระหว่างกระเป๋าไม่นับเข้า/ออก (ไม่แสดงเป็นรายการ)
        for (const t of cycleTxs.value) {
          if (isPocketMove(t)) continue
          const v = pocketAmount(t, account.value!, p.id)
          if (v > 0) income += v
          else expense -= v
        }
        return { ...p, balance: pocketBalance(account.value!, txs.value, p.id), income, expense }
      })
    : [],
)
// การ์ดแรก = ทุกกระเป๋า (ย้ายระหว่างกระเป๋าหักล้างกันในบัญชี จึงรวมเงินเข้า-ออกจากรายการ ไม่ใช่จากกระเป๋า)
const pocketCards = computed(() => {
  if (!pocketRows.value.length) return []
  let income = 0
  let expense = 0
  for (const t of cycleTxs.value) {
    const v = signedFor(t, id)
    if (v > 0) income += v
    else expense -= v
  }
  return [{ id: '', name: 'ทุกกระเป๋า', balance: balance.value, income, expense }, ...pocketRows.value]
})
// รายการดูได้สองแบบ ตัวกรองรับ/จ่ายและกระเป๋าใช้ร่วมกัน
const view = ref<'day' | 'category'>('day')
const pocketTxs = computed(() => {
  const a = account.value
  return a && pocketFilter.value ? viewCycleTxs.value.flatMap((t) => txInPocket(t, a, pocketFilter.value) ?? []) : viewCycleTxs.value
})
const breakdown = computed(() => {
  const a = account.value
  if (!a || !pocketFilter.value) return row.value.summary
  return accountSummary(a as Account, viewTxs.value, cycle.value, salaryIds.value, cover.value, pocketTxs.value)
})
// หมวดรวมเงินได้คืนและชำระบัตรที่บัตรได้รับด้วย ให้ครบทุกรายการเหมือนดูตามวัน (ไม่ได้นับเป็นรายรับ)
// จากเดือนที่แล้วของกระเป๋าที่เลือก (ทุกกระเป๋า = ทั้งบัญชี)
const pocketCarry = computed(() => {
  const a = account.value as Account | undefined
  if (!a || !pocketFilter.value || !carry.value) return carry.value
  const pocketId = pocketFilter.value
  // เงินเหลือจากโอนมาจ่ายบิลนับเป็นของกระเป๋าใช้ประจำเดือน เหมือนที่แจกแจงในกล่องสรุป (carryParts)
  const before = txs.value.filter((t) => txDate(t) < cycle.value.start)
  const billHere = pocketBalance(a, before, pocketId) - pocketBalance(a, txs.value.filter((t) => t.date < cycle.value.start), pocketId)
  return pocketOpening(a, pocketId, cycle.value) - billHere + (billPocket(a) === pocketId ? (rest.value?.bill ?? 0) : 0)
})
// เงินเหลือรอบก่อนที่กระเป๋าอื่นย้ายมาให้กระเป๋าที่เลือก
const pocketMoved = computed(() =>
  txs.value.filter((t) => t.auto && t.date === cycle.value.start && t.toPocket === pocketFilter.value).map((t) => ({ label: `ย้ายจาก${pockets.value.find((x) => x.id === t.pocket)?.name ?? ''}`, value: t.amount })),
)
const pocketLast = computed(() => pocketTxs.value.reduce((sum, t) => sum + lastAmount(t), 0))
const lastAmount = (t: Transaction) => Math.min(lastIn.value.get(t.id) ?? 0, t.amount)
const categoryExtra = (category: string) => {
  if (category !== CARRY || !rest.value || !pocketCarry.value) return []
  if (!pocketFilter.value) return carryHere.value
  const old = pocketCarry.value - pocketMoved.value.reduce((sum, x) => sum + x.value, 0)
  return [{ label: 'เงินเหลือเดิมในกระเป๋า', value: old }, ...pocketMoved.value].filter((x) => x.value)
}
const categoryGroups = computed(() =>
  ([{ type: 'income', label: 'รับ' }, { type: 'expense', label: 'จ่าย' }] as const)
    .filter((g) => filterDir.value === 'all' || filterDir.value === g.type)
    .map((g) => {
      const s = breakdown.value
      let byCategory = s.byCategory.filter((c) => c.type === g.type)
      if (g.type === 'income') {
        // เงินเดือนที่แล้วที่โอนมา ย้ายจากรับโอนมารวมเป็นก้อนเดียว
        const last = pocketLast.value
        byCategory = byCategory.map((c) => (c.category === TRANSFER_IN ? { ...c, amount: c.amount - last } : c)).filter((c) => c.amount)
        if (last + pocketCarry.value > 0) byCategory.push({ type: 'income', category: CARRY, amount: last + pocketCarry.value })
        if (s.refunded) byCategory.push({ type: 'income', category: REIMBURSE, amount: s.refunded })
        if (s.cardPay) byCategory.push({ type: 'income', category: CARD_PAY, amount: s.cardPay })
        byCategory.sort((a, b) => b.amount - a.amount)
      }
      // ซื้อของที่หักจากเงินเดิม: แสดงให้ครบ แต่ไม่รวมในยอดจ่าย
      const total = byCategory.reduce((sum, c) => sum + c.amount, 0)
      if (g.type === 'expense' && s.savings) byCategory = [...byCategory, { type: 'expense', category: SAVINGS, amount: s.savings }]
      return { ...g, summary: { ...s, byCategory }, total }
    })
    .filter((g) => g.summary.byCategory.length),
)
// โอนออกที่ใช้เงินเดือนที่แล้ว ไม่อยู่ในหมวดโอนออก
const spentCarry = computed(() => new Map(account.value ? carrySpent(account.value as Account, txs.value, cycle.value, salaryIds.value).map((x) => [x.tx.id, x.amount]) : []))
const refundExtra = (t: Transaction) => (account.value && isCash(account.value) ? 0 : refundExtraFor(t, id))
const refundBack = (t: Transaction) => (isReimburse(t) && t.accountId === id ? t.amount : refundFor(t, id) - refundExtra(t))
const categoryItems = computed(() => (type: TxType, category: string) =>
  pocketTxs.value.filter((t) => {
    if (type === 'income' && category === REIMBURSE) return refundBack(t) > 0
    if (type === 'income' && category === CARD_PAY) return isCardPay(t) && t.toAccountId === id
    if (type === 'income' && category === EXTRA_INCOME && refundExtra(t) > 0) return true
    if (type === 'income' && category === CARRY) return lastAmount(t) > 0
    if (category === TRANSFER_IN && lastAmount(t) >= t.amount) return false
    if (category === TRANSFER_OUT && (spentCarry.value.get(t.id) ?? 0) >= t.amount) return false
    const c = accountCategoryOf(t, id, salaryIds.value)
    return c?.type === type && c.category === category
  }),
)
// จำนวนที่ต่างจากยอดของรายการ: ส่วนที่ได้คืน/ส่วนเกินจากคนช่วยออก
function itemAmount(t: Transaction, category: string): number | undefined {
  if (category === REIMBURSE) return refundBack(t)
  if (category === CARRY) return lastAmount(t)
  if (category === TRANSFER_IN && lastAmount(t)) return t.amount - lastAmount(t)
  if (category === TRANSFER_OUT && spentCarry.value.has(t.id)) return t.amount - spentCarry.value.get(t.id)!
  if (category === EXTRA_INCOME && refundExtra(t) > 0) return refundExtra(t)
}
// ย้ายเงินระหว่างกระเป๋าเป็นเงินในบัญชีเดียวกัน ไม่แสดงเป็นรายการ (โอนระหว่างบัญชียังแสดง)
const inPocket = (t: Transaction) => !isPocketMove(t) && (!pocketFilter.value || !account.value || touchesPocket(t, account.value, pocketFilter.value))
const shownTxs = computed(() =>
  cycleTxs.value.filter((t) => inPocket(t) && (filterDir.value === 'all' || dirOf(t) === filterDir.value)),
)
const filtering = computed(() => filterDir.value !== 'all' || !!pocketFilter.value)

const LIST_TOGGLES = [
  {
    label: 'มุมมอง',
    options: [{ key: 'day', label: 'ตามวัน' }, { key: 'category', label: 'ตามหมวด' }],
    value: () => view.value as string,
    set: (k: string) => (view.value = k as typeof view.value),
  },
  {
    label: 'รับหรือจ่าย',
    options: [{ key: 'all', label: 'ทั้งหมด' }, { key: 'income', label: 'รับ' }, { key: 'expense', label: 'จ่าย' }],
    value: () => filterDir.value as string,
    set: (k: string) => (filterDir.value = k as typeof filterDir.value),
  },
]

// PC: กด N เพื่อจดรายการ
const router = useRouter()
function onKey(e: KeyboardEvent) {
  const el = e.target as HTMLElement
  if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey || el.closest('input, textarea, select')) return
  e.preventDefault()
  router.push(`/tx/new?account=${id}`)
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

function pickCycle(key: string) {
  if (statPockets.value.length) pocketFilter.value = statPocket.value
  cycleKey.value = key
  tab.value = 'list'
  window.scrollTo({ top: 0, behavior: 'smooth' })
}
</script>

<template>
  <main v-if="account" class="page page-wide">
    <!-- จอกว้าง: หัวหน้า ยอดเงินและสรุปซ้าย รายการหรือตารางขวา (เริ่มแถวเดียวกับหัวหน้า) -->
    <div class="lg:grid lg:grid-cols-[400px_1fr] lg:items-start lg:gap-8">
      <div>
        <TopBar :title="account.name" back="/" />
        <!-- บรรทัดล่างตัวเล็ก (ป้ายเงินเดือน/ใช้ไปรอบนี้) ดูชิดขอบล่าง: เว้นล่างเพิ่มให้ดูเท่ากับด้านบน -->
        <section class="card flex items-center gap-3.5" :class="{ 'pb-5': account.salary || credit || isCardPayer(account as Account) }">
          <BankLogo :bank-id="account.bankId" :size="52" />
          <div class="min-w-0 flex-1">
            <div class="text-[13px] leading-4 text-muted">{{ bank.name }}<template v-if="account.last4"> · •••{{ account.last4 }}</template></div>
            <template v-if="bill && periodSummary">
              <div class="text-[28px] leading-[1.2] font-bold tabular-nums" :class="{ 'text-expense': bill.current }">฿<CountUp :value="bill.current" /></div>
              <div class="mt-0.5 text-xs text-muted">ยอดรอบ {{ formatDay(bill.periodStart) }} – {{ formatDay(bill.periodEnd) }} · ชำระภายใน {{ formatDay(bill.nextDueDate) }}</div>
              <div v-if="periodSummary.expense || periodSummary.income" class="mt-0.5 text-xs text-muted">
                ใช้ไป <CountUp :value="periodSummary.expense" /><template v-if="periodSummary.income"> · <span class="text-income">💸 CashBack +<CountUp :value="periodSummary.income" /></span></template>
              </div>
            </template>
            <div v-else class="flex items-center gap-1">
              <span class="text-[28px] leading-[1.2] font-bold tabular-nums">฿<template v-if="account.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="balance" /></span>
              <EyeToggle v-if="account.salary" />
            </div>
            <div v-if="account.salary" class="mt-0.5 text-xs font-semibold text-accent">💼 บัญชีรับเงินเดือน</div>
            <div v-else-if="isCardPayer(account as Account)" class="mt-0.5 text-xs font-semibold text-accent">💳 บัญชีจ่ายบัตรเครดิต</div>
          </div>
          <NuxtLink :to="`/accounts/${id}/edit`" class="-mr-1 self-start p-1 text-sm font-semibold text-accent">แก้ไข</NuxtLink>
        </section>
        <!-- บิลที่สรุปยอดแล้ว: ชำระครบแล้วยอดเป็น 0 -->
        <section v-if="bill && (bill.billed || bill.due)" class="card mt-2.5 flex items-center justify-between gap-3" :class="{ 'border-2 border-expense': bill.due }">
          <div class="min-w-0">
            <div class="font-semibold">🧾 บิลสรุปยอด {{ formatDay(bill.statement) }}</div>
            <div class="text-xs text-muted">ครบกำหนดชำระ {{ formatDay(bill.dueDate) }}</div>
          </div>
          <div v-if="bill.due" class="text-right">
            <div class="text-[11px] text-muted">ต้องชำระ</div>
            <div class="text-[17px] font-bold tabular-nums text-expense"><CountUp :value="bill.due" /></div>
          </div>
          <div v-else class="font-semibold text-income">✓ ชำระครบแล้ว</div>
        </section>
        <!-- บิลสรุปวันที่ 25 จ่ายได้ตั้งแต่วันที่ 26 จนกว่าจะชำระครบ -->
        <NuxtLink v-if="bill?.due" :to="`/tx/new?type=transfer&to=${id}`" class="btn btn-block mt-2.5">💳 ชำระบัตร</NuxtLink>

        <CardUpcoming v-if="bill" :account-id="id" :period-end="bill.periodEnd" class="card mt-2.5" />

        <!-- บัญชีจ่ายบัตร: เงินพอไหม / หน้าบัตร: เฉพาะเมื่อต้องโอนเพิ่ม -->
        <CardTopUp v-if="credit || isCardPayer(account as Account)" :always="!credit" />

        <div class="mt-4 mb-3 grid grid-cols-2 rounded-[14px] bg-card-2 p-1">
          <button
            v-for="t in [{ key: 'list', label: 'รายการ' }, { key: 'stats', label: 'สถิติ' }] as const"
            :key="t.key"
            class="rounded-[10px] p-2 font-semibold"
            :class="tab === t.key ? 'bg-card text-ink shadow-card' : 'text-muted'"
            @click="tab = t.key"
          >
            {{ t.label }}
          </button>
        </div>

        <template v-if="tab === 'list'">
          <CycleNav v-model="cycleKey" />
          <div class="h-2.5" />
          <SummaryCard :row="{ ...row, summary: breakdown }" :credit="credit" :netted="credit ? nettedCashback(cycleTxs, new Set([id])) : 0" :carry="pocketCarry" :pass="pass.total" :income-parts="incomeParts" />
        </template>

        <template v-else>
          <div class="section-title"><span>{{ credit ? 'CashBack–ใช้ไป' : 'รับ–จ่าย' }} 12 รอบล่าสุด</span><span>แตะแท่งเพื่อดูรายละเอียด</span></div>
          <div v-if="statPockets.length" class="mb-2 grid rounded-[14px] bg-card-2 p-1" :style="{ gridTemplateColumns: `repeat(${statPockets.length}, minmax(0, 1fr))` }" role="radiogroup" aria-label="สถิติของกระเป๋า">
            <button
              v-for="p in statPockets"
              :key="p.id"
              type="button"
              role="radio"
              :aria-checked="statPocket === p.id"
              class="truncate rounded-[10px] px-2 py-1.5 text-sm font-semibold"
              :class="statPocket === p.id ? 'bg-card text-accent shadow-card' : 'text-muted'"
              @click="statPick = p.id"
            >
              {{ p.id ? '👛 ' : '' }}{{ p.name }}
            </button>
          </div>
          <CycleChart :rows="shownStats" :credit="credit" :masked="account.salary && salaryHidden" :selected="cycleKey" @select="cycleKey = $event" />
        </template>
      </div>

      <div>
        <template v-if="tab === 'list'">
          <!-- การ์ดกระเป๋า: ดูยอดและกรองรายการด้านล่าง -->
          <div v-if="pocketCards.length" class="mt-5 grid gap-2 lg:mt-12" :class="pocketCards.length === 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'" role="radiogroup" aria-label="กระเป๋า">
            <button
              v-for="p in pocketCards"
              :key="p.id"
              type="button"
              role="radio"
              :aria-checked="pocketFilter === p.id"
              class="card min-w-0 border-2 px-2.5 py-2 text-left tabular-nums"
              :class="pocketFilter === p.id ? 'border-accent' : 'border-transparent hover:bg-card-2'"
              @click="pocketFilter = p.id"
            >
              <div class="truncate text-[11px] leading-4 font-semibold" :class="pocketFilter === p.id ? 'text-accent' : 'text-muted'">{{ p.name }}</div>
              <div class="text-base leading-6 font-bold"><CountUp :value="p.balance" /></div>
              <div class="text-[11px] leading-4 text-income">เข้า <CountUp :value="p.income" /></div>
              <div class="text-[11px] leading-4 text-expense">ออก <CountUp :value="p.expense" /></div>
            </button>
          </div>
          <div class="mb-2 flex items-center justify-between gap-2" :class="pocketCards.length ? 'mt-3' : 'mt-5 lg:mt-0 lg:min-h-12'">
            <div v-for="g in LIST_TOGGLES" :key="g.label" class="inline-flex rounded-[10px] bg-card-2 p-0.5" role="radiogroup" :aria-label="g.label">
              <button
                v-for="o in g.options"
                :key="o.key"
                type="button"
                role="radio"
                :aria-checked="g.value() === o.key"
                class="rounded-lg px-2.5 py-1 text-[13px] font-semibold whitespace-nowrap"
                :class="g.value() === o.key ? 'bg-card text-ink shadow-card' : 'text-muted'"
                @click="g.set(o.key)"
              >
                {{ o.label }}
              </button>
            </div>
          </div>

          <TxList v-if="view === 'day'" :items="shownTxs" :account-id="id" :filtered="filtering" :pocket="pocketFilter || undefined" />
          <template v-else>
            <div v-for="g in categoryGroups" :key="g.type" class="mb-3">
              <div class="mx-1 mb-1.5 flex justify-between text-[13px] font-semibold tabular-nums" :class="g.type === 'income' ? 'text-income' : 'text-expense'">
                <span>{{ g.label }}</span><span><CountUp :value="g.total" /></span>
              </div>
              <CategoryBreakdown
                :key="`${pocketFilter}-${cycleKey}`"
                :summary="g.summary"
                :type="g.type"
                :items-for="categoryItems"
                :cover="cover"
                :account-id="id"
                :amount-for="itemAmount"
                :extra-for="categoryExtra"
              />
            </div>
            <div v-if="!categoryGroups.length" class="card px-4 py-7 text-center text-muted">{{ filtering ? 'ไม่มีรายการที่ตรงกับตัวกรอง' : 'ยังไม่มีรายการในรอบนี้' }}</div>
          </template>
        </template>

        <template v-else>
          <div class="section-title lg:mt-0 lg:mb-2 lg:min-h-12 lg:items-center"><span>แยกรายรอบ</span></div>
          <!-- คอลัมน์แรกชิดซ้าย ที่เหลือชิดขวา -->
          <div
            class="card divide-y divide-line px-3 py-1 [&>*]:grid [&>*]:w-full [&>*]:gap-1.5 [&>*]:px-0.5 [&>*]:py-2.5 [&>*]:text-right [&>*>span:first-child]:text-left"
            :class="credit ? '[&>*]:grid-cols-[1.1fr_1fr_1fr_1fr]' : '[&>*]:grid-cols-[0.75fr_1fr_1fr_1fr_1fr]'"
          >
            <div class="text-xs text-muted">
              <span>รอบ</span><span v-for="c in statCols" :key="c.key">{{ c.label }}</span>
            </div>
            <button v-for="r in shownStats" :key="r.cycle.key" class="text-xs transition-colors hover:text-accent sm:text-sm" @click="pickCycle(r.cycle.key)">
              <span>{{ formatCycleShort(r.cycle.key) }}</span>
              <span v-for="c in statCols" :key="c.key" class="min-w-0 tabular-nums" :class="c.color">
                <template v-if="account.salary && salaryHidden && (c.key === 'opening' || c.key === 'closing')">{{ MASK }}</template>
                <CountUp v-else :value="statValue(r, c.key)" />
                <span v-if="r.notes[c.key]" class="block text-[11px] leading-4 text-muted">{{ r.notes[c.key] }}</span>
              </span>
            </button>
          </div>
        </template>
      </div>
    </div>

    <NuxtLink :to="`/tx/new?account=${id}`" class="fab" aria-label="จดรายการ" title="จดรายการ (N)">+</NuxtLink>
  </main>
  <main v-else class="page">
    <TopBar title="ไม่พบบัญชี" back="/" />
  </main>
</template>
