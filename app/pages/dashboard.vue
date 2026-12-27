<script setup lang="ts">
// ภาพรวมของรอบ เรียงตามคำถาม: เหลือใช้ได้จริงเท่าไร → มาจากไหน ไปไหน → เงินจ่ายบัตรพร้อมไหม → เงินอยู่ที่ไหน → หมดไปกับอะไร
// ทุกยอดลงตัวกัน: เงินเข้า − เงินออก = เงินในบัญชี − ที่กันไว้จ่ายบัตร = เหลือใช้ได้จริง (ดู shared/utils/money.ts)
import { bankById } from '#shared/utils/banks'
import { cardBill } from '#shared/utils/card'
import { nettedCashback } from '#shared/utils/cashback'
import { cycleOf, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatDay, formatMoney } from '#shared/utils/format'
import { CARD_PAY, CARRY, categoryById, type TxType } from '#shared/utils/categories'
import { activePlans } from '#shared/utils/installment'
import { balanceOf, cardReserve, carryParts, groupCategoryOf, inCycle, ownAmount, pocketBalance, pocketsOf, type Account, type CycleSummary, type Transaction } from '#shared/utils/stats'

const { state, netTxs, ownTxs, cover, cycleSettings, funding } = useStore()

const currentKey = cycleOf(todayISO(), cycleSettings.value).key
const cycleKey = ref(currentKey)
const cycle = computed(() => shiftCycle(cycleKey.value, 0, cycleSettings.value))
const isCurrent = computed(() => cycleKey.value === currentKey)
const { salaryIds, banks, cards, bankIds, cardIds, bank, credit, spend, carried, rests, held, later, past, money, flow } = useOverview(cycle)

const accountName = (id?: string) => {
  const a = state.accounts.find((x) => x.id === id)
  return a ? a.name || bankById(a.bankId).name : ''
}
const txName = (t: Transaction) => t.note || categoryById(t.type as TxType, t.category).name
const newestFirst = (a: Transaction, b: Transaction) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1)

// แถวที่แตะขยายได้ ใช้ร่วมกันทั้งหน้า
const opened = ref(new Set<string>())
function toggle(key: string) {
  const next = new Set(opened.value)
  if (!next.delete(key)) next.add(key)
  opened.value = next
}

// รายการในหมวด: นับแบบเดียวกับยอดรวม (groupCategoryOf)
const itemsIn = (accounts: Account[]) => (type: TxType, category: string) => {
  const ids = new Set(accounts.map((a) => a.id))
  return inCycle(ownTxs.value, cycle.value).filter((t) => {
    const c = groupCategoryOf(t, ids, salaryIds.value)
    return c?.type === type && c.category === category
  })
}
const bankItems = computed(() => itemsIn(banks.value))
const cardItems = computed(() => itemsIn(cards.value))

// ── มาจากไหน ──
interface Detail { label: string; sub?: string; value: number }
const salaryName = computed(() => accountName([...salaryIds.value][0]))
function sourceLabel(category: string): string {
  if (category === 'salary') return salaryName.value ? `เงินเดือน (จาก${salaryName.value})` : 'เงินเดือน'
  return category === CARRY ? 'เหลือจากเดือนที่แล้ว' : categoryById('income', category).name
}
const savingsName = computed(() => `เงินเดิม${salaryName.value ? `จาก${salaryName.value}` : ''}`)
// เหลือจากเดือนที่แล้วแยกตามกระเป๋า/บัญชี และหักเงินที่กันไว้จ่ายบัตรรอบก่อน
const carryDetails = computed<Detail[]>(() => [
  ...bank.value.rows.flatMap((r) =>
    carryParts(r.account, netTxs.value, cycle.value, salaryIds.value, rests.value.get(r.account.id)!).map((x) => ({ label: x.label, sub: accountName(r.account.id), value: x.value })),
  ),
  ...carried.value.map((x) => ({ label: x.tx.note || 'โอนมาใช้ต่อ', sub: `${accountName(x.tx.accountId)} → ${accountName(x.tx.toAccountId)}`, value: x.amount })),
  ...(held.value ? [{ label: 'หักเงินที่กันไว้จ่ายบัตรรอบก่อน', value: -held.value }] : []),
])
const sources = computed(() =>
  flow.value.sources.map((s) => {
    const details: Detail[] =
      s.category === CARRY
        ? carryDetails.value
        : bankItems.value('income', s.category).sort(newestFirst).map((t) => ({
            label: t.type === 'transfer' ? t.note || `โอนเข้า${accountName(t.toAccountId)}` : txName(t),
            sub: formatDay(t.date),
            value: t.amount,
          }))
    return { ...s, key: `in:${s.category}`, icon: categoryById('income', s.category).icon, label: sourceLabel(s.category), details }
  }),
)
// ใช้ไปกี่ % ของเงินเข้า
const usedPct = computed(() => (flow.value.in > 0 ? Math.round((flow.value.out / flow.value.in) * 100) : flow.value.out ? 100 : 0))

// ── เงินจ่ายบัตรพร้อมไหม ──
const readyPct = computed(() => (money.value.cardDue ? Math.min(100, ((money.value.cardDue - money.value.short) / money.value.cardDue) * 100) : 100))
// รายการที่ยังกันเงินไม่ครบ: แสดงเมื่ออธิบายยอดที่ขาดได้พอดีเท่านั้น
const shortItems = computed(() => {
  if (!money.value.short) return []
  const list = [...funding.value.items.values()]
    .filter((i) => i.need > i.funded && i.tx.date >= cycle.value.start && i.tx.date <= cycle.value.end)
    .map((i) => ({ id: i.tx.id, name: txName(i.tx), card: accountName(i.tx.accountId), left: i.need - i.funded }))
  return list.reduce((s, i) => s + i.left, 0) === money.value.short ? list : []
})
const cardRows = computed(() =>
  cards.value.map((a) => {
    const ids = new Set([a.id])
    const txs = inCycle(netTxs.value, cycle.value).filter((t) => t.accountId === a.id && t.type !== 'transfer').sort(newestFirst)
    let spent = 0
    let shared = 0
    for (const t of inCycle(ownTxs.value, cycle.value)) {
      if (t.type !== 'expense' || t.accountId !== a.id) continue
      spent += t.amount
      shared += t.amount - ownAmount(t)
    }
    // CashBack ที่จดเป็นรายการเดี่ยว (ที่ผูกกับรายการถูกหักในยอดแล้ว)
    const alone = credit.value.rows.find((r) => r.account.id === a.id)?.summary.income ?? 0
    const due = -balanceOf(a, past.value)
    const bill = isCurrent.value ? cardBill(a, netTxs.value, todayISO()) : null
    const notes = [
      due !== spent - alone ? `ใช้ไปรอบนี้ ${formatMoney(spent - alone)}` : '',
      ...(shared ? [`จ่ายเอง ${formatMoney(spent - shared - alone)}`, `คนอื่นช่วยออก ${formatMoney(shared)}`] : []),
    ].filter(Boolean)
    return { account: a, key: `card:${a.id}`, txs, due, bill, notes, cashback: alone + nettedCashback(inCycle(netTxs.value, cycle.value), ids), plans: activePlans(netTxs.value, a.id, todayISO()) }
  }),
)

// ── เงินอยู่ที่ไหน ──
const places = computed(() =>
  banks.value.map((a) => ({
    account: a,
    balance: balanceOf(a, past.value),
    kept: cardReserve(past.value, new Set([a.id]), cardIds.value, funding.value),
    pockets: pocketsOf(a).map((p) => ({ id: p.id, name: p.name, balance: pocketBalance(a, past.value, p.id) })),
  })),
)

// บัญชีที่ไม่อยู่ในยอด (บัญชีรับเงินเดือนและเงินสด) บอกชื่อไว้ใต้ยอดใหญ่
const notCounted = computed(() =>
  state.accounts.filter((a) => !bankIds.value.has(a.id) && !cardIds.value.has(a.id)).map((a) => accountName(a.id)).join(' และ '),
)

// ── หมดไปกับอะไร: ไม่รวมหมวดชำระบัตร (นับตอนรูดแล้ว) ──
const SPEND_VIEWS = [{ id: 'all', name: 'รวม' }, { id: 'bank', name: '🏦 จากบัญชี' }, { id: 'card', name: '💳 รูดบัตร' }] as const
const spendView = ref<(typeof SPEND_VIEWS)[number]['id']>('all')
const spendShown = computed(() => ({ all: spend.value.total, bank: spend.value.bank, card: spend.value.card })[spendView.value])
const spendSummary = computed<CycleSummary>(() => {
  const cats = new Map<string, CycleSummary['byCategory'][number]>()
  for (const c of [...(spendView.value === 'card' ? [] : bank.value.total.byCategory), ...(spendView.value === 'bank' ? [] : credit.value.total.byCategory)]) {
    if (c.type === 'expense' && c.category !== CARD_PAY) cats.set(c.category, { ...c, amount: (cats.get(c.category)?.amount ?? 0) + c.amount })
  }
  return { ...bank.value.total, byCategory: [...cats.values()].sort((a, b) => b.amount - a.amount) }
})
const spendItems = (type: TxType, category: string) => [
  ...(spendView.value === 'card' ? [] : bankItems.value(type, category)),
  ...(spendView.value === 'bank' ? [] : cardItems.value(type, category)),
]
</script>

<template>
  <main class="page page-wide">
    <TopBar title="ภาพรวม" back="/" />

    <div v-if="!banks.length" class="card text-center text-sm text-muted">ยังไม่มีบัญชีในภาพรวม เพิ่มบัญชีที่ใช้จ่ายก่อน</div>
    <!-- มือถือเรียงบนลงล่าง / จอกว้าง: ยอดกับหมวดซ้าย บัตรกับบัญชีขวา -->
    <div v-else class="lg:grid lg:grid-cols-[440px_1fr] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
      <div class="lg:col-start-1 lg:row-start-1">
        <CycleNav v-model="cycleKey" />

        <!-- 1. เหลือใช้ได้จริง -->
        <section class="card rise mt-2.5" style="--i: 1">
          <div class="text-sm font-semibold text-muted">{{ isCurrent ? 'เหลือใช้ได้จริง' : 'เหลือ ณ สิ้นรอบ' }}</div>
          <div class="text-[40px] leading-[1.2] font-bold tabular-nums" :class="{ 'text-expense': money.left < 0 }">฿<CountUp :value="money.left" /></div>
          <div class="mt-2 space-y-0.5 border-t border-line pt-2.5 text-sm tabular-nums">
            <div v-for="p in places" :key="p.account.id" class="flex justify-between gap-3"><span class="min-w-0 truncate text-muted">เงินใน{{ accountName(p.account.id) }}</span><span class="flex-none">{{ formatMoney(p.balance) }}</span></div>
            <div v-if="money.reserve" class="flex justify-between gap-3"><span class="text-muted">หักเงินที่กันไว้จ่ายบัตร</span><span>{{ formatMoney(-money.reserve) }}</span></div>
            <div v-if="money.short" class="pt-1 text-[13px] text-muted">ยังไม่หักบัตรที่ยังไม่ได้จ่าย {{ formatMoney(money.short) }}</div>
            <div v-if="notCounted" class="pt-1 text-[13px] text-muted">ไม่รวมเงินใน{{ notCounted }}</div>
          </div>
        </section>

        <!-- 2. มาจากไหน ไปไหน -->
        <div class="section-title"><span>เงินรอบนี้ มาจากไหน ไปไหน</span></div>
        <section class="card rise tabular-nums" style="--i: 2">
          <div class="flex items-baseline justify-between gap-3 font-semibold">
            <span>เงินเข้า</span><span class="text-lg text-income">{{ formatMoney(flow.in) }}</span>
          </div>
          <div class="mt-1">
            <div v-for="s in sources" :key="s.key">
              <button type="button" class="flex w-full items-center gap-2.5 py-1.5 text-left text-[15px]" :aria-expanded="opened.has(s.key)" :disabled="!s.details.length" @click="toggle(s.key)">
                <span class="w-6 flex-none text-center" aria-hidden="true">{{ s.icon }}</span>
                <span class="min-w-0 flex-1">{{ s.label }}</span>
                <span class="flex-none">{{ formatMoney(s.amount) }}</span>
                <span class="w-3 flex-none text-center text-muted transition-transform" :class="{ 'rotate-90': opened.has(s.key), invisible: !s.details.length }" aria-hidden="true">›</span>
              </button>
              <Transition name="expand">
                <div v-if="opened.has(s.key)" class="mb-1.5 ml-[34px] divide-y divide-line rounded-xl bg-card-2 px-3 text-sm">
                  <div v-for="(d, i) in s.details" :key="i" class="flex items-center justify-between gap-3 py-2">
                    <span class="min-w-0"><span class="block truncate">{{ d.label }}</span><span v-if="d.sub" class="block truncate text-xs text-muted">{{ d.sub }}</span></span>
                    <span class="flex-none">{{ formatMoney(d.value) }}</span>
                  </div>
                </div>
              </Transition>
            </div>
            <p v-if="!sources.length" class="py-1.5 text-sm text-muted">ยังไม่มีเงินเข้าในรอบนี้</p>
          </div>

          <div class="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-3 font-semibold">
            <span>เงินออก</span><span class="text-lg text-expense">{{ formatMoney(-flow.out) }}</span>
          </div>
          <div class="mt-1 text-[15px]">
            <div class="flex items-center gap-2.5 py-1.5"><span class="w-6 flex-none text-center" aria-hidden="true">🏦</span><span class="flex-1">จ่ายจากบัญชี</span><span>{{ formatMoney(-spend.bank) }}</span><span class="w-3 flex-none" /></div>
            <div v-if="cards.length" class="flex items-center gap-2.5 py-1.5"><span class="w-6 flex-none text-center" aria-hidden="true">💳</span><span class="min-w-0 flex-1">บัตรที่จ่ายหรือกันเงินแล้ว<span v-if="later" class="block text-xs text-muted">รูดแล้วยังไม่จ่าย {{ formatMoney(later) }} ยังไม่นับ</span></span><span>{{ formatMoney(later - spend.card) }}</span><span class="w-3 flex-none" /></div>
            <div v-if="flow.over">
              <button type="button" class="flex w-full items-center gap-2.5 py-1.5 text-left" :aria-expanded="opened.has('out:over')" @click="toggle('out:over')">
                <span class="w-6 flex-none text-center" aria-hidden="true">↩️</span>
                <span class="min-w-0 flex-1">ชดเชยที่ใช้เกินรอบก่อน</span>
                <span class="flex-none">{{ formatMoney(-flow.over) }}</span>
                <span class="w-3 flex-none text-center text-muted transition-transform" :class="{ 'rotate-90': opened.has('out:over') }" aria-hidden="true">›</span>
              </button>
              <Transition name="expand">
                <div v-if="opened.has('out:over')" class="mb-1.5 ml-[34px] divide-y divide-line rounded-xl bg-card-2 px-3 text-sm">
                  <div v-for="(d, i) in carryDetails" :key="i" class="flex items-center justify-between gap-3 py-2">
                    <span class="min-w-0"><span class="block truncate">{{ d.label }}</span><span v-if="d.sub" class="block truncate text-xs text-muted">{{ d.sub }}</span></span>
                    <span class="flex-none">{{ formatMoney(d.value) }}</span>
                  </div>
                </div>
              </Transition>
            </div>
            <div v-if="flow.savings" class="flex items-center gap-2.5 py-1.5 text-muted"><span class="w-6 flex-none text-center" aria-hidden="true">🏷️</span><span class="flex-1">ส่วนที่จ่ายด้วย{{ savingsName }}</span><span>+{{ formatMoney(flow.savings) }}</span><span class="w-3 flex-none" /></div>
          </div>
          <div v-if="flow.savingsLeft" class="mt-2 flex items-center gap-2.5 border-t border-line pt-3 text-[15px]">
            <span class="w-6 flex-none text-center" aria-hidden="true">🏷️</span><span class="flex-1">{{ savingsName }} ยังไม่ได้ใช้</span><span>{{ formatMoney(flow.savingsLeft) }}</span><span class="w-3 flex-none" />
          </div>
          <div v-if="flow.others" class="mt-2 flex items-center gap-2.5 border-t border-line pt-3 text-[15px] text-share">
            <span class="w-6 flex-none text-center" aria-hidden="true">🤝</span><span class="flex-1">{{ flow.others < 0 ? 'ออกแทนคนอื่น ยังไม่ได้คืน' : 'ได้คืนของที่ออกแทนไว้ก่อน' }}</span><span>{{ formatMoney(flow.others) }}</span><span class="w-3 flex-none" />
          </div>

          <div class="mt-2 border-t border-line pt-3">
            <div class="flex items-baseline justify-between gap-3 font-bold"><span>เหลือ</span><span class="text-lg" :class="{ 'text-expense': money.left < 0 }">{{ formatMoney(money.left) }}</span></div>
            <div class="mt-2 h-2 overflow-hidden rounded-full bg-card-2" aria-hidden="true"><div class="bar-grow h-full rounded-full bg-expense" :style="{ width: `${Math.min(100, usedPct)}%` }" /></div>
            <div class="mt-1 text-[13px] text-muted">ใช้ไป {{ usedPct }}% ของเงินเข้า</div>
          </div>
        </section>
      </div>

      <div class="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <!-- 3. เงินจ่ายบัตรพร้อมไหม -->
        <template v-if="cards.length">
          <div class="section-title lg:mt-0"><span>เงินจ่ายบัตรพร้อมไหม</span></div>
          <section class="card rise tabular-nums" style="--i: 2">
            <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <div>
                <div class="text-[13px] text-muted">ต้องจ่ายบัตรทั้งหมด</div>
                <div class="text-[22px] leading-tight font-bold">{{ formatMoney(money.cardDue) }}</div>
              </div>
              <span v-if="!money.cardDue" class="rounded-full bg-card-2 px-3 py-1 text-sm font-semibold text-muted">ไม่มียอดค้าง</span>
              <span v-else-if="money.short" class="rounded-full bg-expense-soft px-3 py-1 text-sm font-semibold text-expense">ขาดอีก {{ formatMoney(money.short) }}</span>
              <span v-else class="rounded-full bg-income-soft px-3 py-1 text-sm font-semibold text-income">✓ กันเงินครบแล้ว</span>
            </div>
            <template v-if="money.cardDue">
              <div class="mt-3 h-2 overflow-hidden rounded-full bg-card-2" aria-hidden="true"><div class="bar-grow h-full rounded-full" :class="money.short ? 'bg-accent' : 'bg-income'" :style="{ width: `${readyPct}%` }" /></div>
              <div class="mt-1 text-[13px] text-muted">กันไว้แล้ว {{ formatMoney(money.reserve) }}</div>
            </template>
            <div v-if="shortItems.length" class="mt-2.5 rounded-xl bg-expense-soft px-3 py-2 text-sm">
              <div v-for="i in shortItems" :key="i.id" class="flex items-baseline justify-between gap-3 py-0.5">
                <span class="min-w-0"><span class="block">{{ i.name }}</span><span class="block text-xs text-muted">{{ i.card }}</span></span><span class="flex-none font-semibold text-expense">ขาด {{ formatMoney(i.left) }}</span>
              </div>
            </div>
            <CardTopUp v-if="isCurrent" bare />

            <div class="mt-3 divide-y divide-line border-t border-line">
              <div v-for="c in cardRows" :key="c.key" class="py-3 last:pb-0">
                <button type="button" class="flex w-full items-center gap-3 text-left" :aria-expanded="opened.has(c.key)" @click="toggle(c.key)">
                  <BankLogo :bank-id="c.account.bankId" :size="36" />
                  <span class="min-w-0 flex-1">
                    <span class="block leading-snug font-semibold">{{ accountName(c.account.id) }}</span>
                    <span v-for="n in c.notes" :key="n" class="block text-xs text-muted">{{ n }}</span>
                    <span v-if="c.bill?.due" class="block text-xs font-semibold text-expense">บิลรอชำระ {{ formatMoney(c.bill.due) }} · ครบ {{ formatDay(c.bill.dueDate) }}</span>
                    <span v-if="c.cashback" class="block text-xs font-semibold text-income">ได้ CashBack {{ formatMoney(c.cashback) }}</span>
                  </span>
                  <span class="flex-none font-bold">{{ formatMoney(c.due) }}</span>
                  <span class="w-3 flex-none text-center text-muted transition-transform" :class="{ 'rotate-90': opened.has(c.key) }" aria-hidden="true">›</span>
                </button>
                <Transition name="expand">
                  <div v-if="opened.has(c.key)">
                    <div class="mt-3 divide-y divide-line rounded-xl bg-card-2 px-3">
                      <div v-for="t in c.txs" :key="t.id" class="flex items-center gap-3 py-2 text-sm">
                        <span class="w-14 flex-none text-[13px] text-muted">{{ formatDay(t.date) }}</span>
                        <div class="min-w-0 flex-1">
                          <div class="truncate">{{ txName(t) }}</div>
                          <CashbackBadge v-if="t.cashback" :amount="t.amount" :cashback="t.cashback" />
                          <FundInfo :tx="t" />
                          <div v-if="t.type === 'expense' && t.shared" class="mt-0.5 text-xs text-share">ช่วยออก {{ formatMoney(t.amount - ownAmount(t)) }} · จ่ายเอง {{ formatMoney(ownAmount(t)) }}</div>
                        </div>
                        <span class="flex-none" :class="{ 'text-income': t.type === 'income' }">{{ t.type === 'income' ? '+' : '' }}{{ formatMoney(t.amount) }}</span>
                      </div>
                      <p v-if="!c.txs.length" class="py-3 text-center text-sm text-muted">ยังไม่มีรายการในรอบนี้</p>
                    </div>
                    <template v-if="c.plans.length">
                      <div class="mt-3 mb-1.5 text-[13px] font-semibold text-muted">กำลังผ่อน</div>
                      <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
                        <div v-for="p in c.plans" :key="p.planId" class="flex items-center gap-3 py-2 text-sm">
                          <div class="min-w-0 flex-1">
                            <div class="truncate">{{ p.name || categoryById('expense', p.category).name }}</div>
                            <div class="text-xs text-muted">จ่ายแล้ว {{ p.paid }}/{{ p.of }} งวด</div>
                          </div>
                          <span class="flex-none">เหลือ {{ formatMoney(p.remaining) }}</span>
                        </div>
                      </div>
                    </template>
                  </div>
                </Transition>
              </div>
            </div>
          </section>
        </template>

        <!-- 4. เงินอยู่ที่ไหน -->
        <div class="section-title" :class="{ 'lg:mt-0': !cards.length }"><span>เงินอยู่ที่ไหน</span><span class="tabular-nums">รวม {{ formatMoney(money.inBank) }}</span></div>
        <section class="card rise divide-y divide-line py-1 tabular-nums" style="--i: 3">
          <div v-for="p in places" :key="p.account.id" class="flex items-start gap-3 py-3">
            <BankLogo :bank-id="p.account.bankId" :size="36" />
            <div class="min-w-0 flex-1">
              <div class="flex items-baseline justify-between gap-3 font-semibold">
                <span class="truncate">{{ accountName(p.account.id) }}</span><span class="flex-none font-bold" :class="{ 'text-expense': p.balance < 0 }">{{ formatMoney(p.balance) }}</span>
              </div>
              <div v-for="x in p.pockets" :key="x.id" class="flex justify-between gap-3 text-sm text-muted"><span class="truncate">{{ x.name }}</span><span class="flex-none" :class="{ 'font-semibold text-expense': x.balance < 0 }">{{ formatMoney(x.balance) }}</span></div>
              <template v-if="p.kept">
                <div class="flex justify-between gap-3 text-sm text-accent"><span>กันไว้จ่ายบัตร</span><span class="flex-none">{{ formatMoney(p.kept) }}</span></div>
                <div v-if="p.balance !== p.kept" class="flex justify-between gap-3 text-sm text-muted"><span>ใช้ได้</span><span class="flex-none">{{ formatMoney(p.balance - p.kept) }}</span></div>
              </template>
            </div>
          </div>
        </section>
      </div>

      <!-- 5. หมดไปกับอะไร -->
      <div class="lg:col-start-1 lg:row-start-2">
        <div class="section-title"><span>หมดไปกับอะไร</span><span class="tabular-nums">{{ formatMoney(spendShown) }}</span></div>
        <div v-if="cards.length" class="mb-2 grid grid-cols-3 rounded-[14px] bg-card-2 p-1" role="radiogroup" aria-label="รายจ่ายของ">
          <button
            v-for="v in SPEND_VIEWS"
            :key="v.id"
            type="button"
            role="radio"
            :aria-checked="spendView === v.id"
            class="rounded-[10px] p-2 text-sm font-semibold"
            :class="spendView === v.id ? 'bg-card shadow-card' : 'text-muted'"
            @click="spendView = v.id"
          >
            {{ v.name }}
          </button>
        </div>
        <CategoryBreakdown :key="spendView" :summary="spendSummary" type="expense" :items-for="spendItems" :ids="bankIds" :cover="cover" />
        <div v-if="spendView !== 'bank' && credit.total.income" class="mx-1 mt-1.5 flex justify-between text-[13px] text-income">
          <span>หักจาก CashBack</span><span class="tabular-nums">{{ formatMoney(-credit.total.income) }}</span>
        </div>

        <div v-if="spendView === 'all' && flow.savings" class="mx-1 mt-1.5 flex justify-between text-[13px] text-muted">
          <span>ในนี้จ่ายด้วย{{ savingsName }}</span><span class="tabular-nums">{{ formatMoney(flow.savings) }}</span>
        </div>

        <details class="mx-1 mt-4 text-[13px] text-muted">
          <summary class="cursor-pointer">หน้านี้นับอะไรบ้าง</summary>
          <ul class="mt-1.5 list-disc space-y-1 pl-5">
            <li>ไม่รวมเงินในบัญชีรับเงินเดือนและเงินสด เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นเงินเข้า</li>
            <li>เงินเดิมที่โอนมาซื้อของไม่นับเป็นเงินเข้า แต่เอาไปหักจากเงินออก</li>
            <li>ของที่รูดบัตรนับเป็นเงินออกเมื่อโอนเงินมากันไว้หรือจ่ายบิล ก่อนหน้านั้นยังไม่หักจากเงินที่เหลือ</li>
            <li>"หมดไปกับอะไร" นับของที่รูดบัตรทันทีที่รูด และหัก CashBack แล้ว ยอดจึงอาจมากกว่าเงินออก</li>
            <li>บิลของรอบไหนนับเป็นของรอบนั้น แม้จ่ายหรือโอนเงินมาจ่ายหลังขึ้นรอบใหม่แล้ว</li>
            <li>โอนระหว่างบัญชีตัวเองไม่นับ ส่วนที่คนอื่นช่วยออกไม่นับเป็นรายจ่ายของเรา</li>
          </ul>
        </details>
      </div>
    </div>
  </main>
</template>
