<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { cycleOf, daysBetween, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatDay, formatWeekdayYear } from '#shared/utils/format'
import { cardBill } from '#shared/utils/card'
import { balanceOf, cardDebt, cardPayCover, inCycle, inOverview, involves, isCredit, ownAmount, pocketBalance, pocketsOf, summarize, summarizeGroup, type Transaction } from '#shared/utils/stats'

const { state, hasSalary, cycleSettings } = useStore()
const { displayName } = useAuth()
const today = todayISO()

const cycle = computed(() => cycleOf(today, cycleSettings.value))
const nextPayday = computed(() => shiftCycle(cycle.value.key, 1, cycleSettings.value).start)
const paydayText = computed(() => {
  if (!hasSalary.value) return `อีก ${daysBetween(today, nextPayday.value)} วันขึ้นเดือนใหม่`
  return today === cycle.value.start ? 'เงินเดือนออกวันนี้' : `อีก ${daysBetween(today, nextPayday.value)} วันเงินเดือนออก`
})

// บัญชีรับเงินเดือนขึ้นก่อน พร้อมรับ-จ่ายรอบนี้ของแต่ละบัญชี (ไม่นับเงินโอนระหว่างบัญชี เหมือนหน้าบัญชี)
const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))
function spentOf(txs: Transaction[], id: string) {
  let spent = 0
  let shared = 0
  for (const t of txs) {
    if (t.type !== 'expense' || t.accountId !== id) continue
    spent += t.amount
    shared += t.amount - ownAmount(t)
  }
  return { spent, shared, own: spent - shared }
}
const cover = computed(() => cardPayCover(state.transactions))
const accounts = computed(() =>
  [...state.accounts]
    .sort((a, b) => Number(!!b.salary) - Number(!!a.salary))
    .map((a) => {
      const txs = state.transactions.filter((t) => involves(t, a.id))
      const credit = isCredit(a)
      const bill = credit ? cardBill(a, txs, today) : null
      return {
        ...a, credit, debt: credit ? cardDebt(a, txs, today) : 0, bill, balance: balanceOf(a, txs),
        cycle: summarize(inCycle(txs, cycle.value), 0, a.id, salaryIds.value, cover.value),
        cycleSpent: credit ? spentOf(inCycle(txs, cycle.value), a.id).spent : 0,
        split: bill ? spentOf(inCycle(txs, { start: bill.periodStart, end: today }), a.id) : null,
        pockets: pocketsOf(a).map((p) => ({ ...p, balance: pocketBalance(a, txs, p.id) })),
      }
    }),
)
// บัญชีรับเงินเดือนซ่อนจำนวนเงินได้ (ปุ่มตา)
const { hidden: salaryHidden } = useHideSalary()

// ภาพรวมรอบนี้ ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เหมือนหน้าภาพรวม)
const others = computed(() => accounts.value.filter(inOverview))
const total = computed(() =>
  summarizeGroup(inCycle(state.transactions, cycle.value), 0, new Set(others.value.map((a) => a.id)), salaryIds.value, cover.value),
)
const totalBalance = computed(() => others.value.reduce((s, a) => s + a.balance, 0))
// บัตรเครดิตแยกไว้อีกบรรทัด ไม่รวมกับรายจ่ายด้านบน
const cards = computed(() => accounts.value.filter((a) => a.credit))
const cardsSpent = computed(() => cards.value.reduce((s, a) => s + a.cycleSpent, 0))
const cardsDebt = computed(() => cards.value.reduce((s, a) => s + Math.max(0, a.debt), 0))
</script>

<template>
  <main class="page page-wide">
    <div class="mt-1 -mb-2 text-sm text-muted">สวัสดี {{ displayName }}</div>
    <TopBar title="จดจ่าย">
      <SyncBadge />
      <ThemeToggle />
      <NuxtLink to="/settings" class="tap grid size-10 place-items-center rounded-full bg-card text-xl shadow-card" aria-label="ตั้งค่า">⚙︎</NuxtLink>
    </TopBar>

    <!-- จอกว้าง: รอบเดือนซ้าย บัญชีขวา -->
    <div class="lg:grid lg:grid-cols-[380px_1fr] lg:items-start lg:gap-8">
      <div>
        <SyncWarning />
        <CycleNotice />

        <section class="hero-shine rise rounded-[22px] bg-linear-135 from-[#2f6fed] via-[#6a4ff0] to-[#2f6fed] p-[18px] text-white">
          <div class="text-[13px] opacity-85">{{ hasSalary ? 'รอบเงินเดือนนี้' : 'เดือนนี้' }}</div>
          <div class="mt-0.5 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span class="text-2xl leading-[1.2] font-bold">{{ formatDay(cycle.start) }} – {{ formatDay(cycle.end) }}</span>
            <span class="rounded-full bg-white/20 px-2.5 py-px text-[13px] font-semibold">{{ paydayText }}</span>
          </div>
          <div v-if="hasSalary" class="mt-3 border-t border-white/25 pt-2.5 text-xs opacity-85">เงินเดือนรอบหน้า: {{ formatWeekdayYear(nextPayday) }}</div>
        </section>

        <NuxtLink v-if="others.length" to="/dashboard" class="card rise mt-2.5 block" :class="{ 'pb-3': cards.length }">
          <div class="flex items-center justify-between text-[13px] text-muted">
            <span>📊 ภาพรวมรอบนี้</span>
            <span class="text-xl leading-none">›</span>
          </div>
          <div class="mt-0.5 text-[22px] font-bold tabular-nums">฿<CountUp :value="totalBalance" /></div>
          <div class="mt-0.5 flex flex-wrap gap-x-3 text-sm font-semibold tabular-nums">
            <span class="text-income">รับ <CountUp :value="total.income" /></span>
            <span class="text-expense">จ่าย <CountUp :value="total.expense" /></span>
            <span v-if="total.refunded" class="text-share">🤝 ได้คืน <CountUp :value="total.refunded" /></span>
          </div>
          <!-- เว้นเหนือและใต้บรรทัดบัตรเท่ากัน (pt-3 กับ pb-3 ของการ์ด) -->
          <div v-if="cards.length" class="mt-3 border-t border-line pt-3 text-sm tabular-nums">
            <span class="text-muted">💳 บัตรเครดิตใช้ไป</span> <b class="text-expense"><CountUp :value="cardsSpent" /></b>
            <template v-if="cardsDebt"><span class="ml-1.5 text-muted">· ค้างชำระ</span> <b><CountUp :value="cardsDebt" /></b></template>
          </div>
        </NuxtLink>
      </div>

      <div>
        <div class="section-title lg:mt-0">
          <span>บัญชี ({{ accounts.length }})</span>
          <NuxtLink to="/accounts/new" class="font-semibold text-accent">+ เพิ่มบัญชี</NuxtLink>
        </div>

        <div v-if="accounts.length" class="grid gap-2.5">
          <NuxtLink v-for="(a, i) in accounts" :key="a.id" :to="`/accounts/${a.id}`" class="card rise flex items-center gap-3" :style="{ '--i': i + 1 }">
            <BankLogo :bank-id="a.bankId" />
            <div class="min-w-0 flex-1">
              <!-- ชื่อยาวถูกตัดเฉพาะชื่อ ป้ายเงินเดือนแสดงเต็มเสมอ -->
              <div class="flex items-center gap-1.5 font-semibold">
                <span class="truncate">{{ a.name || bankById(a.bankId).name }}</span>
                <span
                  v-if="a.salary"
                  class="flex-none -translate-y-0.5 rounded-full bg-card-2 px-2 pt-[3px] pb-0.5 text-[11px] font-semibold whitespace-nowrap text-accent"
                >
                  💼 รับเงินเดือน
                </span>
              </div>
              <div v-if="a.bill?.due" class="text-[13px] tabular-nums text-expense">🧾 บิลรอชำระ <CountUp :value="a.bill.due" /> · ครบ {{ formatDay(a.bill.dueDate) }}</div>
              <div v-if="a.credit && a.cycle.income" class="text-[13px] tabular-nums text-income">💸 CashBack +<CountUp :value="a.cycle.income" /></div>
              <div v-if="a.split?.shared" class="pop mt-1 inline-flex flex-wrap gap-x-1.5 rounded-full bg-share px-2.5 py-0.5 text-[13px] font-semibold tabular-nums text-card">
                <span>🤝 ช่วยออก <CountUp :value="a.split.shared" /></span><span>· จ่ายเอง <CountUp :value="a.split.own" /></span>
              </div>
              <div v-if="!a.credit" class="flex flex-wrap gap-x-3 text-[13px] tabular-nums">
                <span class="text-income">รับ <template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="a.cycle.income" /></span>
                <span class="text-expense">จ่าย <template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="a.cycle.expense" /></span>
                <span v-if="a.cycle.refunded" class="text-share">🤝 ได้คืน <template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="a.cycle.refunded" /></span>
              </div>
              <div v-if="a.pockets.length" class="mt-1 flex flex-wrap gap-1.5">
                <span v-for="p in a.pockets" :key="p.id" class="rounded-full bg-card-2 px-2 py-0.5 text-xs tabular-nums">
                  👛 {{ p.name }} <b><template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="p.balance" /></b>
                </span>
              </div>
            </div>
            <!-- บัตรเครดิตแสดงยอดรอบบิลที่ยังไม่ได้ชำระแทนยอดคงเหลือ (จ่ายแล้วเป็น 0) -->
            <div v-if="a.bill" class="text-right">
              <div class="text-[11px] text-muted">ยอดรอบนี้</div>
              <div class="text-[17px] font-bold tabular-nums" :class="{ 'text-expense': a.bill.current }"><CountUp :value="a.bill.current" /></div>
            </div>
            <EyeToggle v-if="a.salary" class="-mr-1" />
            <div v-if="!a.credit" class="text-right text-[17px] font-bold tabular-nums"><template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="a.balance" /></div>
          </NuxtLink>
        </div>
        <NuxtLink v-else to="/accounts/new" class="card block px-4 py-7 text-center">
          <div class="text-[40px]">🏦</div>
          <b>เพิ่มบัญชีแรก</b>
          <div class="text-muted">เลือกธนาคาร ตั้งชื่อ แล้วใส่ยอดเงินตอนนี้</div>
        </NuxtLink>
      </div>
    </div>
  </main>
</template>
