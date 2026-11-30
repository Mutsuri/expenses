<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { accountCycles, type CycleRow } from '#shared/utils/history'
import { cycleOf, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatCycleShort, formatDay } from '#shared/utils/format'
import { cardBill } from '#shared/utils/card'
import { nettedCashback } from '#shared/utils/cashback'
import { balanceOf, cardPayCover, inCycle, involves, isCash, isCredit, pocketAmount, pocketBalance, pocketOfTx, pocketsOf, refundsWhole, signedFor, summarize, touchesPocket, type Transaction } from '#shared/utils/stats'

const { state, netTxs, cycleSettings } = useStore()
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
// บัตรเครดิต: บิลที่สรุปแล้ว (ชำระแล้วเป็น 0) และยอดรอบบิลที่กำลังใช้
const bill = computed(() => (account.value && credit.value ? cardBill(account.value, txs.value, todayISO()) : null))
const periodSummary = computed(() =>
  bill.value ? summarize(inCycle(txs.value, { start: bill.value.periodStart, end: todayISO() }), 0, id) : null,
)
const cycleTxs = computed(() => inCycle(txs.value, cycle.value))
const breakdownType = ref<'expense' | 'income'>('expense')

const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))
const history = computed(() =>
  account.value ? accountCycles(account.value, netTxs.value, cycleSettings.value, todayISO(), salaryIds.value) : [],
)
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
        for (const t of cycleTxs.value) {
          const v = pocketAmount(t, account.value!, p.id)
          if (v > 0) income += v
          else expense -= v
        }
        return { ...p, balance: pocketBalance(account.value!, txs.value, p.id), income, expense }
      })
    : [],
)
// แยกตามหมวดของกระเป๋าที่เลือก ('' = ทั้งหมด) แตะการ์ดกระเป๋าด้านบนแล้วเปลี่ยนตาม
const breakdownPocket = ref('')
watch(pocketFilter, (p) => (breakdownPocket.value = p))
const breakdown = computed(() => {
  const a = account.value
  if (!a || !breakdownPocket.value) return row.value.summary
  const list = cycleTxs.value.filter((t) => pocketOfTx(t, a) === breakdownPocket.value)
  const sum = summarize(list, 0, id, salaryIds.value, cardPayCover(netTxs.value))
  return isCash(a) ? refundsWhole(sum, list, id) : sum
})
const needPocket = computed(() => pockets.value.length > 0 && !pocketFilter.value)
const inPocket = (t: Transaction) => !pocketFilter.value || !account.value || touchesPocket(t, account.value, pocketFilter.value)
const shownTxs = computed(() =>
  cycleTxs.value.filter((t) => inPocket(t) && (filterDir.value === 'all' || dirOf(t) === filterDir.value)),
)
const filtering = computed(() => filterDir.value !== 'all' || !!pocketFilter.value)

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
        <section class="card flex items-center gap-3.5" :class="{ 'pb-5': account.salary || credit }">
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

        <template v-if="pocketRows.length">
          <div class="section-title"><span>👛 กระเป๋าย่อย</span><span>แตะเพื่อดูเฉพาะกระเป๋า</span></div>
          <div class="grid grid-cols-2 gap-2.5">
            <button
              v-for="(p, i) in pocketRows"
              :key="p.id"
              type="button"
              class="card rise border-2 text-left"
              :style="{ '--i': i + 1 }"
              :class="pocketFilter === p.id ? 'border-accent' : 'border-transparent hover:bg-card-2'"
              :aria-pressed="pocketFilter === p.id"
              @click="pocketFilter = pocketFilter === p.id ? '' : p.id"
            >
              <div class="truncate text-[13px] font-semibold text-muted">{{ p.name }}</div>
              <div class="text-xl font-bold tabular-nums">฿<CountUp :value="p.balance" /></div>
              <div class="flex flex-wrap gap-x-2 text-xs tabular-nums">
                <span class="text-income">เข้า <CountUp :value="p.income" /></span>
                <span class="text-expense">ออก <CountUp :value="p.expense" /></span>
              </div>
            </button>
          </div>
          <NuxtLink :to="`/tx/new?type=transfer&account=${id}&to=${id}`" class="btn btn-block mt-2.5">👛 ย้ายเงินระหว่างกระเป๋า</NuxtLink>
        </template>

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
          <SummaryCard :row="row" :credit="credit" :netted="credit ? nettedCashback(cycleTxs, new Set([id])) : 0" />

          <div class="section-title">
            <span>แยกตามหมวด</span>
            <span class="inline-flex rounded-[10px] bg-card-2 p-0.5">
              <button
                v-for="t in [{ key: 'expense', label: 'จ่าย' }, { key: 'income', label: 'รับ' }] as const"
                :key="t.key"
                class="rounded-lg px-3 py-0.5 text-[13px] font-semibold"
                :class="breakdownType === t.key ? 'bg-card text-ink shadow-card' : 'text-muted'"
                @click="breakdownType = t.key"
              >
                {{ t.label }}
              </button>
            </span>
          </div>
          <div v-if="pockets.length" class="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="แยกตามหมวดของกระเป๋า">
            <button
              v-for="p in [{ id: '', name: 'ทั้งหมด' }, ...pockets]"
              :key="p.id"
              type="button"
              role="radio"
              :aria-checked="breakdownPocket === p.id"
              class="chip rounded-full border-2 px-3 py-1 text-sm"
              :class="breakdownPocket === p.id ? 'border-accent bg-card font-semibold text-accent' : 'border-transparent bg-card-2'"
              @click="breakdownPocket = p.id"
            >
              <template v-if="p.id">👛 </template>{{ p.name }}
            </button>
          </div>
          <CategoryBreakdown :summary="breakdown" :type="breakdownType" />
        </template>

        <template v-else>
          <div class="section-title"><span>รายรับ–รายจ่าย 12 รอบล่าสุด</span><span>แตะแท่งเพื่อดูรายละเอียด</span></div>
          <CycleChart :rows="history" :selected="cycleKey" @select="cycleKey = $event" />
        </template>
      </div>

      <div>
        <template v-if="tab === 'list' && needPocket">
          <div class="section-title lg:mt-0 lg:mb-2 lg:min-h-12 lg:items-center"><span>รายการ</span></div>
          <div class="card px-4 py-7 text-center text-muted">
            <div class="float text-[32px]">👛</div>
            เลือกกระเป๋าด้านบนเพื่อดูรายการ
          </div>
        </template>
        <template v-else-if="tab === 'list'">
          <div class="section-title lg:mt-0 lg:mb-2 lg:min-h-12 lg:items-center">
            <span>รายการ<template v-if="pocketFilter"> · 👛 {{ pockets.find((p) => p.id === pocketFilter)?.name }}</template> ({{ filtering ? `${shownTxs.length}/${cycleTxs.length}` : cycleTxs.length }})</span>
            <span class="inline-flex rounded-[10px] bg-card-2 p-0.5">
              <button
                v-for="t in [{ key: 'all', label: 'ทั้งหมด' }, { key: 'income', label: 'รับ' }, { key: 'expense', label: 'จ่าย' }] as const"
                :key="t.key"
                type="button"
                class="rounded-lg px-3 py-0.5 text-[13px] font-semibold"
                :class="filterDir === t.key ? 'bg-card text-ink shadow-card' : 'text-muted'"
                @click="filterDir = t.key"
              >
                {{ t.label }}
              </button>
            </span>
          </div>
          <TxList :items="shownTxs" :account-id="id" :filtered="filtering" :pocket="pocketFilter || undefined" />
        </template>

        <template v-else>
          <div class="section-title lg:mt-0 lg:mb-2 lg:min-h-12 lg:items-center"><span>แยกรายรอบ</span></div>
          <!-- คอลัมน์แรกชิดซ้าย ที่เหลือชิดขวา -->
          <div
            class="card divide-y divide-line px-3 py-1 [&>*]:grid [&>*]:w-full [&>*]:grid-cols-[1.1fr_1fr_1fr_1fr] [&>*]:gap-1.5 [&>*]:px-0.5 [&>*]:py-2.5 [&>*]:text-right [&>*>span:first-child]:text-left"
          >
            <div class="text-xs text-muted">
              <span>รอบ</span><span>รับ</span><span>จ่าย</span><span>คงเหลือ</span>
            </div>
            <button v-for="r in history" :key="r.cycle.key" class="text-sm transition-colors hover:text-accent" @click="pickCycle(r.cycle.key)">
              <span>{{ formatCycleShort(r.cycle.key) }}</span>
              <span class="tabular-nums text-income"><CountUp :value="r.summary.income" short /></span>
              <span class="tabular-nums text-expense"><CountUp :value="r.summary.expense" short /></span>
              <span class="tabular-nums"><CountUp :value="r.summary.closing" short /></span>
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
