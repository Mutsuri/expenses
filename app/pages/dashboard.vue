<script setup lang="ts">
// ภาพรวมในรอบที่เลือก สรุปบัญชีและบัตรเครดิตไว้หน้าเดียว
// บัญชี: ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นรายรับหมวดเงินเดือน)
// บัตรเครดิต: ยอดใช้ไปและ CashBack ของบัตรทุกใบ ส่วนที่จ่ายเองนับในรายจ่ายรวมด้วย
import { bankById } from '#shared/utils/banks'
import { cardBill } from '#shared/utils/card'
import { nettedCashback } from '#shared/utils/cashback'
import { cycleOf, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatDay } from '#shared/utils/format'
import { CARD_PAY, CARRY, categoryById, type TxType } from '#shared/utils/categories'
import { activePlans } from '#shared/utils/installment'
import { accountRest, cardDebt, cardOwnSpend, cardReserve, carryParts, carrySources, carryTransfers, groupCategoryOf, inCycle, inOverview, isCredit, overview, ownAmount, pocketsOf, sharedPending, totalSpend, unpaidBefore, type Account, type CycleSummary, type Transaction } from '#shared/utils/stats'

const { state, netTxs, ownTxs, cover, cycleSettings } = useStore()

const cycleKey = ref(cycleOf(todayISO(), cycleSettings.value).key)
const cycle = computed(() => shiftCycle(cycleKey.value, 0, cycleSettings.value))
const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))

const bankAccounts = computed(() => state.accounts.filter(inOverview))
const creditAccounts = computed(() => state.accounts.filter(isCredit))
const bank = computed(() => overview(bankAccounts.value, ownTxs.value, cycle.value, salaryIds.value, cover.value, state.accounts as Account[]))
// ฝั่งบัตรไม่นับช่วยออกที่ได้คืนเป็นเงินสด
const credit = computed(() => overview(creditAccounts.value, ownTxs.value, cycle.value, salaryIds.value))

// แตะบัตรเพื่อขยายดูรายการในรอบนี้ (ดูอย่างเดียว) ใหม่สุดก่อน
const openCards = ref(new Set<string>())
function toggleCard(id: string) {
  const next = new Set(openCards.value)
  if (!next.delete(id)) next.add(id)
  openCards.value = next
}
const cardItems = (id: string) =>
  inCycle(netTxs.value, cycle.value)
    .filter((t) => t.accountId === id && t.type !== 'transfer')
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
// ค้างชำระสะสมถึงวันนี้ (ไม่ขึ้นกับรอบที่เลือก)
const debtOf = (id: string) => {
  const card = state.accounts.find((a) => a.id === id)
  return card ? cardDebt(card, netTxs.value, todayISO()) : 0
}
// บิลที่สรุปแล้วและยังไม่จ่าย (ตั้งแต่วันที่ 26)
const dueOf = (id: string) => {
  const card = state.accounts.find((a) => a.id === id)
  return card ? cardBill(card, netTxs.value, todayISO()).due : 0
}
const anyDue = computed(() => creditAccounts.value.some((a) => dueOf(a.id) > 0))
const splitOf = (ids: ReadonlySet<string>) => {
  let spent = 0
  let shared = 0
  for (const t of inCycle(ownTxs.value, cycle.value)) {
    if (t.type !== 'expense' || !ids.has(t.accountId)) continue
    spent += t.amount
    shared += t.amount - ownAmount(t)
  }
  return { spent, shared, own: spent - shared }
}
// CashBack ทั้งหมดของบัตร: ที่จดเดี่ยว + ที่หักในรายการแล้ว
const nettedOf = (ids: ReadonlySet<string>) => nettedCashback(inCycle(netTxs.value, cycle.value), ids)
const cardSplit = (id: string) => splitOf(new Set([id]))
const cashbackOf = (id: string) => (credit.value.rows.find((r) => r.account.id === id)?.summary.income ?? 0) + nettedOf(new Set([id]))
// ยอดใต้ชื่อบัตร: ส่วนที่คนอื่นช่วยออก ส่วนที่จ่ายเอง และยอดบิล (เฉพาะเมื่อไม่ซ้ำกับใช้ไปที่อยู่ขวามือ)
interface CardCol { label: string; value: number; color: string }
const cardCols = (split: { spent: number; shared: number; own: number }, cash: number, debt: number, due: boolean): CardCol[] => [
  ...(split.shared ? [{ label: 'ช่วยออก', value: split.shared, color: 'text-share' }] : []),
  ...(split.shared || cash ? [{ label: 'จ่ายเอง', value: split.own - cash, color: 'text-expense' }] : []),
  ...(debt > 0 && (due || debt !== split.spent) ? [{ label: due ? 'ค้างชำระ' : 'รอบบิลนี้', value: debt, color: due ? 'text-expense' : '' }] : []),
]
const colsOf = (id: string, cash: number) => cardCols(cardSplit(id), cash, debtOf(id), dueOf(id) > 0)
const totalDebt = computed(() => creditAccounts.value.reduce((s, a) => s + Math.max(0, debtOf(a.id)), 0))
// รายการผ่อนที่ยังมีงวดเหลือ (นับจากวันนี้ ไม่ขึ้นกับรอบที่เลือก)
const plansOf = (id: string) => activePlans(netTxs.value, id, todayISO())
// รายการในหมวดที่แตะขยาย: นับแบบเดียวกับยอดรวม (groupCategoryOf)
const itemsIn = (accounts: Account[], txs: Transaction[]) => (type: TxType, category: string) => {
  const ids = new Set(accounts.map((a) => a.id))
  return inCycle(txs, cycle.value).filter((t) => {
    const c = groupCategoryOf(t, ids, salaryIds.value)
    return c?.type === type && c.category === category
  })
}
const bankIds = computed(() => new Set(bankAccounts.value.map((a) => a.id)))
const creditIds = computed(() => new Set(creditAccounts.value.map((a) => a.id)))
const bankItems = computed(() => itemsIn(bankAccounts.value, ownTxs.value))
const cardCategoryItems = computed(() => itemsIn(creditAccounts.value, ownTxs.value))
const creditSplit = computed(() => splitOf(creditIds.value))
// ช่วยออกที่ยังไม่ได้คืน ต้องออกเงินจ่ายบัตรแทนไปก่อน
const advance = computed(() => sharedPending(inCycle(ownTxs.value, cycle.value), creditIds.value))
const totalCols = computed<CardCol[]>(() => [
  ...cardCols(creditSplit.value, credit.value.total.income, totalDebt.value, anyDue.value),
  ...(advance.value
    ? [
        { label: 'ออกแทนไปก่อน', value: advance.value, color: 'text-share' },
        { label: 'ต้องเตรียมจ่ายบัตร', value: creditSplit.value.own - credit.value.total.income + advance.value, color: '' },
      ]
    : []),
])
// รายจ่ายรวมนับบัตรทันทีที่รูด หมวดชำระบัตรจึงไม่อยู่ในแยกตามหมวด (กันนับซ้ำ)
const spend = computed(() => totalSpend(bank.value.total, cardOwnSpend(inCycle(ownTxs.value, cycle.value), creditIds.value)))
// ยอดเงินรวมไม่รวมเงินที่กันไว้จ่ายบัตรแล้ว ณ สิ้นรอบ
const reserve = computed(() => cardReserve(netTxs.value.filter((t) => t.date <= cycle.value.end), bankIds.value, creditIds.value))
// เงินเหลือจากเดือนที่แล้ว แสดงแยกจากรายรับของรอบ (ที่โอนมาใช้รอบนี้ และที่อยู่ในบัญชีเดิม) แยกเป็นก้อนของตัวเองในรายรับแยกตามหมวด
const carried = computed(() => bankAccounts.value.flatMap((a) => carryTransfers(a, state.accounts as Account[], netTxs.value, cycle.value, salaryIds.value)))
const lastOf = (id: string) => carried.value.reduce((s, x) => (x.tx.toAccountId === id ? s + x.amount : s), 0)
const rests = computed(() => new Map(bank.value.rows.map((r) => [r.account.id, accountRest(r.account, netTxs.value, cycle.value, salaryIds.value, r.summary)])))
const unpaid = computed(() => unpaidBefore(creditAccounts.value as Account[], netTxs.value, cycle.value.start))
const carry = computed(() => carried.value.reduce((s, x) => s + x.amount, 0) + [...rests.value.values()].reduce((s, r) => s + r.remain + r.bill, 0) - unpaid.value)
const accountName = (id: string) => {
  const a = state.accounts.find((x) => x.id === id)
  return a?.name || bankById(a?.bankId ?? 'other').name
}
const partsOf = (a: Account) => carryParts(a, netTxs.value, cycle.value, salaryIds.value, rests.value.get(a.id)!)
// บรรทัดของบัญชี: มีกระเป๋าใช้ชื่อกระเป๋า ไม่มีใช้ชื่อบัญชี แล้วหักเงินที่กันไว้จ่ายบัตรรอบก่อน (กันไว้พอดีก้อนไหน ไม่ต้องแสดงก้อนนั้น)
function withUnpaid(list: { label: string; value: number }[]) {
  if (!unpaid.value) return list
  const i = list.findIndex((x) => x.value === unpaid.value)
  return i >= 0 ? list.filter((_, j) => j !== i) : [...list, { label: 'หักบัตรรอบก่อนที่ยังไม่จ่าย', value: -unpaid.value }]
}
const label = (a: Account, x: { label: string; value: number }) => (pocketsOf(a).length ? x : { label: `${accountName(a.id)} · ${x.label}`, value: x.value })
const incomeExtra = (category: string) => (category === CARRY ? withUnpaid(bank.value.rows.flatMap((r) => partsOf(r.account).map((x) => label(r.account, x)))) : [])
// เงินเข้ารวม = ได้มาในรอบ + จากเดือนที่แล้ว แจกแจงเหมือนกล่องรายรับของหน้าบัญชี
const incomeTotal = computed(() => bank.value.total.income + carry.value)
const incomeParts = computed(() => {
  const salary = bank.value.total.byCategory.find((c) => c.type === 'income' && c.category === 'salary')?.amount ?? 0
  return [
    { label: 'เงินเดือน', value: salary },
    { label: 'จากเดือนที่แล้ว', value: carry.value },
    { label: 'อื่น ๆ', value: bank.value.total.income - salary },
  ].filter((p) => p.value)
})
// ที่มาของจากเดือนที่แล้วใต้รายรับรวม
const carryFrom = computed(() =>
  withUnpaid(
    bank.value.rows.flatMap((r) => {
      const list = carrySources(r.account, partsOf(r.account), carried.value.filter((x) => x.tx.toAccountId === r.account.id), accountName)
      if (pocketsOf(r.account).length) return list
      const value = list.reduce((s, x) => s + x.value, 0)
      return value ? [{ label: accountName(r.account.id), value }] : []
    }),
  ),
)
const incomeItems = computed(() => (type: TxType, category: string) => (category === CARRY ? carried.value.map((x) => x.tx) : bankItems.value(type, category)))
const incomeAmount = (t: Transaction, category: string) => (category === CARRY ? carried.value.find((x) => x.tx.id === t.id)?.amount : undefined)
const bankByCategory = computed(() => {
  const list = bank.value.total.byCategory.filter((c) => c.category !== CARD_PAY)
  if (carry.value > 0) list.push({ type: 'income', category: CARRY, amount: carry.value })
  return { ...bank.value.total, byCategory: list.sort((a, b) => b.amount - a.amount) }
})
// รายจ่ายแยกตามหมวด: รวมบัญชีกับบัตร หรือกดดูทีละฝั่ง ยอดหลังหัวข้อหัก CashBack แล้ว (ตรงกับรายจ่ายรวม)
const SPEND_VIEWS = [{ id: 'all', name: 'รวม' }, { id: 'bank', name: '🏦 บัญชี' }, { id: 'card', name: '💳 บัตรเครดิต' }] as const
// แยกตามหมวด: รายรับกับรายจ่ายอยู่กล่องเดียวกัน สลับดูทีละฝั่ง
const catPick = ref<TxType>()
// ยังไม่ได้เลือก: รายจ่าย (รอบที่ยังไม่มีรายจ่ายแสดงรายรับ)
const catType = computed<TxType>(() => catPick.value ?? (spend.value.total ? 'expense' : 'income'))
const CAT_TABS = computed(() => [
  { type: 'income' as const, label: carry.value ? 'เงินเข้ารวม' : 'รายรับ', value: incomeTotal.value, color: 'text-income' },
  { type: 'expense' as const, label: 'รายจ่าย', value: spend.value.total, color: 'text-expense' },
])
const spendView = ref<(typeof SPEND_VIEWS)[number]['id']>('all')
const spendShown = computed(() => ({ all: spend.value.total, bank: spend.value.bank, card: spend.value.card })[spendView.value])
const spendSummary = computed<CycleSummary>(() => {
  if (spendView.value === 'bank') return bankByCategory.value
  if (spendView.value === 'card') return credit.value.total
  const cats = new Map<string, CycleSummary['byCategory'][number]>()
  for (const c of [...bankByCategory.value.byCategory, ...credit.value.total.byCategory]) {
    if (c.type === 'expense') cats.set(c.category, { ...c, amount: (cats.get(c.category)?.amount ?? 0) + c.amount })
  }
  return { ...bank.value.total, byCategory: [...cats.values()].sort((a, b) => b.amount - a.amount) }
})
const spendItems = (type: TxType, category: string) => [
  ...(spendView.value === 'card' ? [] : bankItems.value(type, category)),
  ...(spendView.value === 'bank' ? [] : cardCategoryItems.value(type, category)),
]
</script>

<template>
  <main class="page page-wide">
    <TopBar title="ภาพรวม" back="/" />

    <!-- มือถือ: ยอดรวม → แต่ละบัญชี/บัตร → แยกตามหมวด / จอกว้าง: ยอดรวมกับหมวดซ้าย แต่ละบัญชี/บัตรขวา -->
    <div class="lg:grid lg:grid-cols-[400px_1fr] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
      <div class="lg:col-start-1 lg:row-start-1">
        <CycleNav v-model="cycleKey" />

        <section class="card rise mt-2.5" style="--i: 1">
          <div class="text-[13px] text-muted">🏦 ยอดเงินรวม ณ สิ้นรอบ</div>
          <div class="text-[28px] leading-[1.2] font-bold tabular-nums">฿<CountUp :value="bank.total.closing - reserve" /></div>
          <div class="mt-3 grid grid-cols-2 gap-2.5">
            <div class="rounded-[14px] bg-income-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">{{ carry ? 'เงินเข้ารวม' : 'รายรับรวม' }}</div>
              <div class="text-xl font-bold tabular-nums text-income"><CountUp :value="incomeTotal" /></div>
              <div v-for="p in carry ? incomeParts : []" :key="p.label" class="text-xs tabular-nums text-muted">
                {{ p.label }} <CountUp :value="p.value" />
                <div v-for="f in p.label === 'จากเดือนที่แล้ว' && carryFrom.length > 1 ? carryFrom : []" :key="f.label" class="flex justify-between gap-2 pl-2 text-[11px] leading-4">
                  <span class="min-w-0">• {{ f.label }}</span><span class="flex-none">{{ f.value < 0 ? '−' : '' }}<CountUp :value="Math.abs(f.value)" /></span>
                </div>
              </div>
            </div>
            <div class="rounded-[14px] bg-expense-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">รายจ่ายรวม</div>
              <div class="text-xl font-bold tabular-nums text-expense"><CountUp :value="spend.total" /></div>
              <div v-if="creditAccounts.length && spend.total" class="flex flex-wrap gap-x-2 text-xs tabular-nums text-muted">
                <span>บัญชี <CountUp :value="spend.bank" /></span><span>บัตร <CountUp :value="spend.card" /></span>
              </div>
            </div>
          </div>
          <div v-if="bank.total.refunded || reserve" class="mt-3 space-y-1 px-1 text-sm">
            <div v-if="bank.total.refunded" class="flex justify-between text-share"><span>🤝 ได้คืนจากคนช่วยออก</span><b class="tabular-nums"><CountUp :value="bank.total.refunded" /></b></div>
            <div v-if="reserve" class="flex justify-between text-muted"><span>💳 กันไว้จ่ายบัตร (ไม่รวมในยอด)</span><span class="tabular-nums"><CountUp :value="reserve" /></span></div>
          </div>
          <details class="mt-2 px-1 text-xs text-muted">
            <summary class="cursor-pointer">ยอดนี้นับอะไรบ้าง</summary>
            <p class="mt-1">ยอดเงินไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นรายรับ) เงินเข้ารวม = รายรับของรอบ + เงินเหลือจากเดือนที่แล้ว ไม่นับเงินที่โอนระหว่างบัญชี และเงินที่ได้คืนจากคนช่วยออกไม่นับเป็นรายรับ รายจ่ายรวมนับบัตรส่วนที่จ่ายเองทันทีที่รูด (หัก CashBack) ไม่นับซ้ำตอนชำระบัตร</p>
          </details>
        </section>
      </div>

      <div class="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <!-- บัญชีปกติ: ดูอย่างเดียว ไม่ใช่ลิงก์ (กันสับสนกับหน้าแรก) -->
        <div class="section-title lg:mt-0"><span>🏦 บัญชี</span><span>รวมเงินโอนเข้า-ออก</span></div>
        <div v-if="bank.rows.length" class="card rise divide-y divide-line py-1" style="--i: 1">
          <div v-for="r in bank.rows" :key="r.account.id" class="py-3">
            <div class="flex items-center gap-3">
              <BankLogo :bank-id="r.account.bankId" />
              <div class="min-w-0 flex-1 truncate font-semibold">{{ r.account.name || bankById(r.account.bankId).name }}</div>
              <div class="flex-none text-right">
                <div class="text-[11px] text-muted">คงเหลือ</div>
                <div class="text-[17px] font-bold tabular-nums"><CountUp :value="r.summary.closing" /></div>
              </div>
            </div>
            <AccountFlow :summary="r.summary" :from-last="lastOf(r.account.id)" :rest="rests.get(r.account.id)" />
          </div>
        </div>
        <div v-else class="card text-center text-sm text-muted">ยังไม่มีบัญชีในภาพรวม</div>

        <!-- บัตรเครดิต: แตะบัตรเพื่อดูรายการที่รูดและงวดผ่อน -->
        <template v-if="creditAccounts.length">
          <div class="section-title"><span>💳 บัตรเครดิต</span><span>แตะบัตรเพื่อดูรายการ</span></div>
          <div class="card rise divide-y divide-line py-1" style="--i: 2">
            <div v-if="credit.rows.length > 1" class="py-3 tabular-nums">
              <div class="flex items-center gap-3">
                <div class="min-w-0 flex-1">
                  <div class="font-semibold">รวมทุกบัตร</div>
                  <div v-if="credit.total.income + nettedOf(creditIds)" class="mt-1 w-fit rounded-full bg-income px-2 py-0.5 text-xs font-semibold text-card">💸 CashBack +<CountUp :value="credit.total.income + nettedOf(creditIds)" /></div>
                </div>
                <div class="text-right">
                  <div class="text-[11px] text-muted">ใช้ไปทั้งหมด</div>
                  <div class="text-[17px] font-bold text-expense"><CountUp :value="creditSplit.spent" /></div>
                </div>
                <span class="w-4" />
              </div>
              <div v-if="totalCols.length" class="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
                <div v-for="c in totalCols" :key="c.label">
                  <div class="text-[11px] leading-4 text-muted">{{ c.label }}</div>
                  <div class="text-sm leading-5 font-semibold" :class="c.color"><CountUp :value="c.value" /></div>
                </div>
              </div>
            </div>
            <div v-for="r in credit.rows" :key="r.account.id" class="py-3">
              <button
                type="button"
                class="flex w-full items-center gap-3 text-left"
                :aria-expanded="openCards.has(r.account.id)"
                @click="toggleCard(r.account.id)"
              >
                <BankLogo :bank-id="r.account.bankId" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-semibold">{{ r.account.name || bankById(r.account.bankId).name }}</div>
                  <div v-if="cashbackOf(r.account.id)" class="pop mt-1 w-fit rounded-full bg-income px-2 py-0.5 text-xs font-semibold tabular-nums text-card">💸 CashBack +<CountUp :value="cashbackOf(r.account.id)" /></div>
                </div>
                <div class="text-right">
                  <div class="text-[11px] text-muted">ใช้ไปทั้งหมด</div>
                  <div class="text-[17px] font-bold tabular-nums text-expense"><CountUp :value="cardSplit(r.account.id).spent" /></div>
                </div>
                <span class="w-4 text-center text-muted transition-transform" :class="{ 'rotate-90': openCards.has(r.account.id) }" aria-hidden="true">›</span>
              </button>
              <div v-if="colsOf(r.account.id, r.summary.income).length" class="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 tabular-nums sm:pl-14">
                <div v-for="c in colsOf(r.account.id, r.summary.income)" :key="c.label">
                  <div class="text-[11px] leading-4 text-muted">{{ c.label }}</div>
                  <div class="text-sm leading-5 font-semibold" :class="c.color"><CountUp :value="c.value" /></div>
                </div>
              </div>

              <!-- รายการที่รูดบัตรในรอบนี้ (ดูอย่างเดียว) -->
              <Transition name="expand">
              <div v-if="openCards.has(r.account.id)" class="mt-3 divide-y divide-line rounded-xl bg-card-2 px-3">
                <div v-for="t in cardItems(r.account.id)" :key="t.id" class="flex items-center gap-3 py-2 text-sm">
                  <span class="w-14 flex-none text-[13px] text-muted">{{ formatDay(t.date) }}</span>
                  <span class="flex-none text-lg">{{ categoryById(t.type as TxType, t.category).icon }}</span>
                  <div class="min-w-0 flex-1">
                    <div class="truncate">{{ t.note || categoryById(t.type as TxType, t.category).name }}</div>
                    <div v-if="t.note" class="truncate text-xs text-muted">{{ categoryById(t.type as TxType, t.category).name }}</div>
                    <CashbackBadge v-if="t.cashback" :amount="t.amount" :cashback="t.cashback" />
                    <FundInfo :tx="t" />
                    <div v-if="t.type === 'expense' && t.shared" class="mt-0.5 inline-block rounded-full bg-share-soft px-2 py-0.5 text-xs font-semibold text-share">🤝 ช่วยออก <CountUp :value="t.amount - ownAmount(t)" /> · จ่ายเอง <CountUp :value="ownAmount(t)" /></div>
                  </div>
                  <!-- CashBack เป็นเงินเข้า -->
                  <span class="flex-none tabular-nums" :class="{ 'text-income': t.type === 'income' }">{{ t.type === 'income' ? '+' : '' }}<CountUp :value="t.amount" /></span>
                </div>
                <p v-if="!cardItems(r.account.id).length" class="py-3 text-center text-sm text-muted">ยังไม่มีรายการในรอบนี้</p>
              </div>
              </Transition>

              <!-- กำลังผ่อน: งวดที่จ่ายแล้วและยอดที่ยังเหลือ -->
              <template v-if="openCards.has(r.account.id) && plansOf(r.account.id).length">
                <div class="mt-3 mb-1.5 text-[13px] font-semibold text-muted">กำลังผ่อน</div>
                <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
                  <div v-for="p in plansOf(r.account.id)" :key="p.planId" class="flex items-center gap-3 py-2 text-sm">
                    <span class="flex-none text-lg">{{ categoryById('expense', p.category).icon }}</span>
                    <div class="min-w-0 flex-1">
                      <div class="truncate">{{ p.name || categoryById('expense', p.category).name }}</div>
                      <div class="text-xs text-muted">จ่ายแล้ว {{ p.paid }}/{{ p.of }} งวด · เหลือ {{ p.of - p.paid }} งวด</div>
                    </div>
                    <div class="text-right">
                      <div class="text-[11px] text-muted">ยังเหลือ</div>
                      <div class="tabular-nums"><CountUp :value="p.remaining" /></div>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>
      </div>

      <div class="lg:col-start-1 lg:row-start-2">
        <div class="section-title"><span>แยกตามหมวด</span></div>
        <div class="mb-2 grid grid-cols-2 rounded-[14px] bg-card-2 p-1" role="radiogroup" aria-label="แยกตามหมวดของ">
          <button
            v-for="t in CAT_TABS"
            :key="t.type"
            type="button"
            role="radio"
            :aria-checked="catType === t.type"
            class="rounded-[10px] p-2 text-sm font-semibold tabular-nums"
            :class="catType === t.type ? ['bg-card shadow-card', t.color] : 'text-muted'"
            @click="catPick = t.type"
          >
            {{ t.label }} <CountUp :value="t.value" />
          </button>
        </div>
        <CategoryBreakdown v-if="catType === 'income'" :summary="bankByCategory" type="income" :items-for="incomeItems" :ids="bankIds" :cover="cover" :amount-for="incomeAmount" :extra-for="incomeExtra" />
        <template v-else>
        <div v-if="creditAccounts.length" class="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="รายจ่ายแยกตามหมวดของ">
          <button
            v-for="v in SPEND_VIEWS"
            :key="v.id"
            type="button"
            role="radio"
            :aria-checked="spendView === v.id"
            class="chip rounded-full border-2 px-3 py-1 text-sm"
            :class="spendView === v.id ? 'border-accent bg-card font-semibold text-accent' : 'border-transparent bg-card-2'"
            @click="spendView = v.id"
          >
            {{ v.name }}<span v-if="spendView === v.id && v.id !== 'all'" class="ml-1 tabular-nums"><CountUp :value="spendShown" /></span>
          </button>
        </div>
        <CategoryBreakdown :key="spendView" :summary="spendSummary" type="expense" :items-for="spendItems" :ids="bankIds" :cover="cover" />
        <div v-if="spendView !== 'bank' && credit.total.income" class="mx-1 mt-1.5 flex justify-between text-[13px] text-income">
          <span>💸 หักจาก CashBack</span><span class="tabular-nums">−<CountUp :value="credit.total.income" /></span>
        </div>
        </template>
      </div>
    </div>
  </main>
</template>
