<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { cycleOf, daysBetween, shiftCycle } from '#shared/utils/cycle'
import { formatDay, formatWeekdayYear } from '#shared/utils/format'
import { cardBill } from '#shared/utils/card'
import { nettedCashback } from '#shared/utils/cashback'
import { accountRest, accountSummary, balanceOf, cardOwnSpend, cardReserve, inCycle, inOverview, involves, isCash, isCredit, pocketBalance, pocketsOf, receivedFromCarry, summarizeGroup, totalSpend, withoutCarryCross, groupCarryCross, type Account } from '#shared/utils/stats'

const { state, netTxs, ownTxs, cover, hasSalary, cycleSettings, today } = useStore()
const { displayName } = useAuth()

const todayParts = computed(() => {
  const [day, month] = formatDay(today.value).split(' ')
  return { day, month }
})
const cycle = computed(() => cycleOf(today.value, cycleSettings.value))
const nextPayday = computed(() => shiftCycle(cycle.value.key, 1, cycleSettings.value).start)
const paydayText = computed(() => {
  if (!hasSalary.value) return `อีก ${daysBetween(today.value, nextPayday.value)} วันขึ้นเดือนใหม่`
  return today.value === cycle.value.start ? 'เงินเดือนออกวันนี้' : `อีก ${daysBetween(today.value, nextPayday.value)} วันเงินเดือนออก`
})

// บัญชีรับเงินเดือนขึ้นก่อน พร้อมรับ-จ่ายรอบนี้ของแต่ละบัญชี (รวมเงินโอนเข้า-ออก เหมือนหน้าบัญชี)
const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))
const accounts = computed(() =>
  [...state.accounts]
    .sort((a, b) => Number(!!b.salary) - Number(!!a.salary))
    .map((a) => {
      const txs = netTxs.value.filter((t) => involves(t, a.id))
      const cycleTxs = inCycle(txs, cycle.value)
      const sum = accountSummary(a as Account, isCash(a) ? txs : ownTxs.value, cycle.value, salaryIds.value, cover.value)
      const credit = isCredit(a)
      const bill = credit ? cardBill(a, txs, today.value) : null
      return {
        ...a, credit, bill, balance: balanceOf(a, txs),
        cashback: credit ? sum.income + nettedCashback(cycleTxs, new Set([a.id])) : 0,
        cycle: sum,
        rest: accountRest(a as Account, txs, cycle.value, salaryIds.value, sum),
        fromLast: credit || a.salary ? 0 : receivedFromCarry(a as Account, state.accounts as Account[], netTxs.value, cycle.value, salaryIds.value),
        pockets: pocketsOf(a).map((p) => ({ ...p, balance: pocketBalance(a, txs, p.id) })),
      }
    }),
)
// บัญชีรับเงินเดือนซ่อนจำนวนเงินได้ (ปุ่มตา)
const { hidden: salaryHidden } = useHideSalary()

// ภาพรวมรอบนี้ ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เหมือนหน้าภาพรวม)
const others = computed(() => accounts.value.filter(inOverview))
const total = computed(() =>
  withoutCarryCross(
    summarizeGroup(inCycle(ownTxs.value, cycle.value), 0, new Set(others.value.map((a) => a.id)), salaryIds.value, cover.value),
    groupCarryCross(others.value as Account[], state.accounts as Account[], netTxs.value, cycle.value, salaryIds.value),
  ),
)
const totalBalance = computed(() => others.value.reduce((s, a) => s + a.balance, 0))
// รายจ่ายรวมนับบัตรส่วนที่จ่ายเองทันทีที่รูด ส่วนยอดบัตร (หัก CashBack แล้ว) แยกไว้อีกบรรทัด
const cards = computed(() => accounts.value.filter((a) => a.credit))
const spend = computed(() => {
  const ids = new Set(cards.value.map((a) => a.id))
  return totalSpend(total.value, cardOwnSpend(inCycle(ownTxs.value, cycle.value), ids))
})
// ยอดใหญ่ไม่รวมเงินที่กันไว้จ่ายบัตรแล้ว
const reserve = computed(() =>
  cardReserve(netTxs.value, new Set(others.value.map((a) => a.id)), new Set(cards.value.map((a) => a.id))),
)
// บิลที่สรุปแล้ว (ตั้งแต่วันที่ 26) และยังไม่จ่าย = ค้างชำระ ก่อนหน้านั้นเป็นยอดใช้ไปของรอบบิล
const cardsDue = computed(() => cards.value.reduce((s, a) => s + (a.bill?.due ?? 0), 0))
const cardsCurrent = computed(() => cards.value.reduce((s, a) => s + (a.bill?.current ?? 0), 0))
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
          <!-- วันนี้: แผ่นปฏิทินขาว -->
          <div class="mb-3 flex items-center gap-3 border-b border-white/25 pb-3">
            <div class="w-[60px] flex-none overflow-hidden rounded-[14px] bg-white text-center shadow-lg" aria-hidden="true">
              <div class="bg-[#e5484d] py-0.5 text-xs font-bold">{{ todayParts.month }}</div>
              <div class="py-0.5 text-[28px] leading-9 font-extrabold text-[#3b2fb0] tabular-nums">{{ todayParts.day }}</div>
            </div>
            <div class="min-w-0">
              <div class="text-[13px] opacity-85">วันนี้</div>
              <div class="text-xl leading-[1.3] font-bold">{{ formatWeekdayYear(today) }}</div>
            </div>
          </div>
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
          <div class="mt-0.5 text-[22px] font-bold tabular-nums">฿<CountUp :value="totalBalance - reserve" /></div>
          <div class="mt-0.5 flex flex-wrap gap-x-3 text-sm font-semibold tabular-nums">
            <span class="text-income">รับ <CountUp :value="total.income" /></span>
            <span class="text-expense">จ่าย <CountUp :value="spend.total" /></span>
          </div>
          <!-- เว้นเหนือและใต้บรรทัดบัตรเท่ากัน (pt-3 กับ pb-3 ของการ์ด) -->
          <div v-if="cards.length" class="mt-3 border-t border-line pt-3 text-sm tabular-nums">
            <template v-if="cardsDue"><span class="text-muted">💳 บัตรเครดิตค้างชำระ</span> <b class="text-expense"><CountUp :value="cardsDue" /></b></template>
            <template v-if="!cardsDue || cardsCurrent"><span class="text-muted">{{ cardsDue ? ' · ใช้ไปรอบนี้' : '💳 บัตรเครดิตใช้ไปรอบนี้' }}</span> <b class="text-expense"><CountUp :value="cardsCurrent" /></b></template>
          </div>
        </NuxtLink>
      </div>

      <div>
        <div class="section-title lg:mt-0">
          <span>บัญชี ({{ accounts.length }})</span>
          <NuxtLink to="/accounts/new" class="font-semibold text-accent">+ เพิ่มบัญชี</NuxtLink>
        </div>

        <div v-if="accounts.length" class="grid grid-cols-1 gap-2.5">
          <NuxtLink v-for="(a, i) in accounts" :key="a.id" :to="`/accounts/${a.id}`" class="card rise block py-3" :style="{ '--i': i + 1 }">
            <div class="flex items-center gap-3">
              <BankLogo :bank-id="a.bankId" />
              <div class="min-w-0 flex-1">
                <!-- ชื่อยาวถูกตัดเฉพาะชื่อ ป้ายเงินเดือนแสดงเต็มเสมอ (ที่ไม่พอให้ลงบรรทัดใหม่) -->
                <div class="flex flex-wrap items-center gap-x-1.5 font-semibold">
                  <span class="truncate">{{ a.name || bankById(a.bankId).name }}</span>
                  <span
                    v-if="a.salary"
                    class="flex-none -translate-y-0.5 rounded-full bg-card-2 px-2 pt-[3px] pb-0.5 text-[11px] font-semibold whitespace-nowrap text-accent"
                  >
                    💼 รับเงินเดือน
                  </span>
                </div>
                <div v-if="a.bill?.due" class="text-[13px] tabular-nums text-expense">🧾 บิลรอชำระ <CountUp :value="a.bill.due" /> · ครบ {{ formatDay(a.bill.dueDate) }}</div>
                <div v-if="a.cashback" class="pop mt-1 w-fit rounded-full bg-income px-2.5 py-0.5 text-[13px] font-semibold tabular-nums text-card">💸 CashBack +<CountUp :value="a.cashback" /></div>
              </div>
              <!-- บัตรเครดิตแสดงยอดรอบบิลที่ยังไม่ได้ชำระแทนยอดคงเหลือ (จ่ายแล้วเป็น 0) -->
              <div v-if="a.bill" class="text-right">
                <div class="text-[11px] text-muted">ยอดรอบนี้</div>
                <div class="text-[17px] font-bold tabular-nums" :class="{ 'text-expense': a.bill.current }"><CountUp :value="a.bill.current" /></div>
              </div>
              <EyeToggle v-if="a.salary" class="-mr-1" />
              <div v-if="!a.credit" class="flex-none text-right">
                <div class="text-[11px] text-muted">คงเหลือ</div>
                <div class="text-[17px] font-bold tabular-nums"><template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="a.balance" /></div>
              </div>
            </div>
            <AccountFlow v-if="!a.credit" :summary="a.cycle" :from-last="a.fromLast" :rest="a.rest" :show-net="!!a.salary" />
            <div v-if="a.pockets.length" class="mt-1.5 flex flex-wrap gap-1.5 sm:pl-14">
              <span v-for="p in a.pockets" :key="p.id" class="rounded-full bg-card-2 px-2 py-0.5 text-xs tabular-nums">
                👛 {{ p.name }} <b><template v-if="a.salary && salaryHidden">{{ MASK }}</template><CountUp v-else :value="p.balance" /></b>
              </span>
            </div>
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
