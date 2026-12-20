<script setup lang="ts">
// แจ้งเมื่อขึ้นเดือนใหม่: ยกมาจากเดือนที่แล้วเท่าไหร่ แต่ละบัญชีเหลือเท่าไหร่ และย้ายไปเก็บที่ไหน
// ขึ้นครั้งเดียวต่อรอบ จำไว้ในเครื่องว่าเห็นรอบไหนแล้ว
import { bankById } from '#shared/utils/banks'
import { cycleOf, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatCycleLong, formatCycleShort, formatMoney } from '#shared/utils/format'
import { balanceOf, cardReserve, inOverview, involves, isCredit, pocketBalance, pocketsOf } from '#shared/utils/stats'

const KEY = 'expenses.seenCycle'
const { state, netTxs, cycleSettings, funding } = useStore()
const today = todayISO()
const current = computed(() => cycleOf(today, cycleSettings.value))

function readSeen(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}
function markSeen() {
  try {
    localStorage.setItem(KEY, current.value.key)
  } catch {}
  seen.value = current.value.key
}

const seen = ref(readSeen())
// เปิดแอปครั้งแรก: ถือว่าเห็นรอบนี้แล้ว ไม่ต้องแจ้ง
if (!seen.value) markSeen()

// ยอด ณ ตอนขึ้นรอบ: ก่อนรายการแรกของรอบ แต่รวมเงินเหลือที่ย้ายกระเป๋าให้อัตโนมัติ
const opening = computed(() => netTxs.value.filter((t) => t.date < current.value.start || (t.auto && t.date === current.value.start)))
const cardIds = computed(() => new Set(state.accounts.filter(isCredit).map((a) => a.id)))
const rows = computed(() =>
  state.accounts
    // เฉพาะบัญชีในภาพรวม (ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต)
    .filter(inOverview)
    .map((a) => {
      const txs = opening.value.filter((t) => involves(t, a.id))
      const moves = txs.filter((t) => t.auto && t.date === current.value.start)
      return {
        id: a.id,
        bankId: a.bankId,
        name: a.name || bankById(a.bankId).name,
        amount: balanceOf(a, txs),
        reserve: cardReserve(opening.value, new Set([a.id]), cardIds.value, funding.value),
        pockets: pocketsOf(a).map((p) => {
          const now = pocketBalance(a, txs, p.id)
          const out = moves.find((t) => t.pocket === p.id)
          const into = moves.filter((t) => t.toPocket === p.id)
          return { id: p.id, name: p.name, now, sentTo: out && pocketsOf(a).find((x) => x.id === out.toPocket)?.name, before: now + (out?.amount ?? 0) - into.reduce((sum, t) => sum + t.amount, 0) }
        }),
      }
    })
    .filter((r) => r.amount !== 0),
)
// ตรงกับจากเดือนที่แล้วของภาพรวม: ไม่รวมบัญชีเงินเดือน เงินสด และเงินที่กันไว้จ่ายบัตร
const total = computed(() => {
  const ids = new Set(state.accounts.filter(inOverview).map((a) => a.id))
  return rows.value.reduce((sum, r) => sum + r.amount, 0) - cardReserve(opening.value, ids, cardIds.value, funding.value)
})
const show = computed(() => seen.value !== null && seen.value < current.value.key)
const prevLabel = computed(() => formatCycleShort(shiftCycle(current.value.key, -1, cycleSettings.value).key))
</script>

<template>
  <section v-if="show" class="card mb-3.5 border-2 border-accent" role="status">
    <div class="flex items-center justify-between gap-2">
      <b>🎉 ขึ้นเดือนใหม่แล้ว</b>
      <button class="px-1 text-[22px] leading-none text-muted" type="button" aria-label="ปิด" @click="markSeen">×</button>
    </div>
    <div class="text-[13px] text-muted">รอบ{{ formatCycleLong(current.key) }}</div>
    <template v-if="rows.length">
      <div class="mt-2.5 flex items-baseline justify-between gap-2 rounded-[14px] bg-income-soft px-3 py-2.5">
        <span class="text-[13px] text-muted">ยกมาจากรอบ {{ prevLabel }}</span>
        <b class="text-xl tabular-nums text-income">฿{{ formatMoney(total) }}</b>
      </div>
      <ul class="mt-1 divide-y divide-line text-sm tabular-nums">
        <li v-for="r in rows" :key="r.id" class="py-2.5">
          <div class="flex items-center gap-2.5">
            <BankLogo :bank-id="r.bankId" :size="28" />
            <span class="min-w-0 flex-1 truncate font-semibold">{{ r.name }}</span>
            <b class="flex-none">{{ formatMoney(r.amount) }}</b>
          </div>
          <div v-if="r.pockets.length || r.reserve" class="mt-1 space-y-0.5 pl-[38px] text-[13px] text-muted">
            <div v-for="p in r.pockets" :key="p.id">
              <div class="flex justify-between gap-2">
                <span class="min-w-0">👛 {{ p.name }}<template v-if="p.sentTo"> → ย้ายไปเก็บที่{{ p.sentTo }}</template><template v-else-if="p.now !== p.before"> (เดิม {{ formatMoney(p.before) }})</template></span>
                <span class="flex-none">{{ formatMoney(p.sentTo ? p.before : p.now) }}</span>
              </div>
            </div>
            <div v-if="r.reserve" class="flex justify-between gap-2"><span>💳 กันไว้จ่ายบัตร</span><span class="flex-none">{{ formatMoney(r.reserve) }}</span></div>
          </div>
        </li>
      </ul>
    </template>
    <p v-else class="mt-1.5 text-[15px]">รอบ {{ prevLabel }} ไม่มีเงินคงเหลือให้ยกมา</p>
    <button class="btn btn-block mt-3" type="button" @click="markSeen">รับทราบ</button>
  </section>
</template>
