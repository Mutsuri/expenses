<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { categoryById, type TxType } from '#shared/utils/categories'
import { formatDay, formatMoney } from '#shared/utils/format'
import { groupAmountOf, isSplitPocket, ownAmount, pocketsOf, resolvePocket, sourceId, type Cover, type CycleSummary, type Transaction } from '#shared/utils/stats'

const props = defineProps<{
  summary: CycleSummary
  type: TxType
  /** ใส่มาเมื่อต้องการให้แตะหมวดเพื่อขยายดูรายการในหมวดนั้น */
  itemsFor?: (type: TxType, category: string) => Transaction[]
  ids?: ReadonlySet<string>
  cover?: Cover
  /** หน้าบัญชี: แตะรายการไปแก้ไขได้ และไม่ต้องบอกชื่อบัญชีนี้ซ้ำ */
  accountId?: string
  /** จำนวนที่แสดงของรายการ (ไม่คืนค่า = ยอดตามปกติ) */
  amountFor?: (t: Transaction, category: string) => number | undefined
  /** แถวอธิบายยอดในหมวดที่ไม่มีรายการให้ดู */
  extraFor?: (category: string) => { label: string; value: number }[]
}>()
const { state } = useStore()

const rows = computed(() => {
  const list = props.summary.byCategory.filter((c) => c.type === props.type)
  const total = list.reduce((s, c) => s + c.amount, 0)
  return list.map((c) => ({ ...c, canOpen: !!props.itemsFor?.(c.type, c.category).length || !!props.extraFor?.(c.category).length, cat: categoryById(c.type, c.category), pct: total ? (c.amount / total) * 100 : 0 }))
})

// หมวดที่ขยายอยู่ (เปิดได้หลายหมวดพร้อมกัน)
const open = ref(new Set<string>())
watch(() => props.type, () => (open.value = new Set()))
function toggle(category: string) {
  const next = new Set(open.value)
  if (!next.delete(category)) next.add(category)
  open.value = next
}

const accountName = (id?: string) => {
  const a = state.accounts.find((x) => x.id === id)
  return a ? a.name || bankById(a.bankId).name : ''
}
// ชื่อบัญชีพร้อมกระเป๋า (บัญชีที่แยกกระเป๋า) เช่น กสิกรไทย · ประจำเดือน
function placeName(id?: string, pocket?: string) {
  const a = state.accounts.find((x) => x.id === id)
  const list = a ? pocketsOf(a) : []
  if (!list.length || isSplitPocket(pocket)) return accountName(id)
  const p = list.find((x) => x.id === resolvePocket(a!, pocket))
  return p ? `${accountName(id)} · ${p.name}` : accountName(id)
}
const NuxtLink = resolveComponent('NuxtLink')
// บรรทัดล่างของรายการ: หน้าบัญชีบอกเฉพาะอีกฝั่ง
function peerText(t: Transaction): string {
  if (!props.accountId) return placeName(t.accountId, t.pocket) + (t.toAccountId ? ` → ${placeName(t.toAccountId, t.toPocket)}` : '')
  if (t.accountId !== props.accountId) return `จาก ${accountName(t.accountId)}`
  return t.toAccountId && t.toAccountId !== t.accountId ? `ไป ${accountName(t.toAccountId)}` : ''
}
const shownAmount = (t: Transaction) => groupAmountOf(t, props.type, props.ids ?? new Set(), props.cover)
// ยอดที่แสดงเป็นเฉพาะส่วนที่จ่ายเอง: บอกยอดเต็มกับยอดช่วยออกไว้ด้วย
const partial = (t: Transaction) => props.type === 'expense' && t.type === 'expense' && !!t.shared && shownAmount(t) !== t.amount
// ใหม่สุดก่อน
const items = (category: string) =>
  [...(props.itemsFor?.(props.type, category) ?? [])].sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
</script>

<template>
  <div v-if="rows.length" class="card">
    <div v-for="r in rows" :key="r.category">
      <component
        :is="r.canOpen ? 'button' : 'div'"
        :type="r.canOpen ? 'button' : undefined"
        class="flex w-full items-center gap-3 py-1.5 text-left"
        :aria-expanded="r.canOpen ? open.has(r.category) : undefined"
        @click="r.canOpen && toggle(r.category)"
      >
        <span class="w-8 text-center text-[22px]">{{ r.cat.icon }}</span>
        <div class="flex-1">
          <div class="flex justify-between text-[15px]">
            <span>{{ r.cat.name }}</span>
            <span class="tabular-nums"><span class="mr-1.5 text-[13px] text-muted">{{ r.pct.toFixed(0) }}%</span> {{ formatMoney(r.amount) }}</span>
          </div>
          <div class="mt-1 h-1.5 overflow-hidden rounded-[3px] bg-card-2">
            <div class="bar-grow h-full rounded-[3px]" :class="type === 'income' ? 'bg-income' : 'bg-expense'" :style="{ width: `${r.pct}%` }" />
          </div>
        </div>
        <span v-if="itemsFor" class="w-4 text-center text-muted transition-transform" :class="{ 'rotate-90': open.has(r.category), invisible: !r.canOpen }" aria-hidden="true">›</span>
      </component>

      <!-- รายการในหมวดนี้ (แตะไปแก้ไขได้เฉพาะหน้าบัญชี) -->
      <Transition name="expand">
        <div v-if="r.canOpen && open.has(r.category)" class="mb-2 ml-11 divide-y divide-line rounded-xl bg-card-2 px-3">
        <div v-for="x in extraFor?.(r.category) ?? []" :key="x.label" class="flex items-center justify-between gap-3 py-2 text-sm">
          <span>{{ x.label }}</span><span class="flex-none tabular-nums">{{ formatMoney(x.value) }}</span>
        </div>
        <component :is="accountId ? NuxtLink : 'div'" v-for="t in items(r.category)" :key="t.id" :to="accountId ? `/tx/${sourceId(t)}` : undefined" class="flex items-center gap-3 py-2 text-sm">
          <span class="w-14 flex-none text-[13px] text-muted">{{ formatDay(t.date) }}</span>
          <div class="min-w-0 flex-1">
            <div class="truncate">{{ t.note || r.cat.name }}</div>
            <div v-if="peerText(t)" class="truncate text-xs text-muted">{{ peerText(t) }}</div>
            <CashbackBadge v-if="t.cashback" :amount="t.amount" :cashback="t.cashback" />
            <FundInfo :tx="t" :account-id="accountId" />
            <div v-if="partial(t)" class="flex flex-wrap gap-x-2 text-xs whitespace-nowrap text-share">
              <span v-if="!t.cashback">เต็ม {{ formatMoney(t.amount) }}</span><span>ช่วยออก {{ formatMoney(t.amount - ownAmount(t)) }}</span>
            </div>
          </div>
          <span class="flex-none tabular-nums">{{ formatMoney(amountFor?.(t, r.category) ?? shownAmount(t)) }}</span>
        </component>
      </div>
      </Transition>
    </div>
  </div>
  <div v-else class="card text-center text-sm text-muted">ยังไม่มี{{ type === 'expense' ? 'รายจ่าย' : 'รายรับ' }}ในรอบนี้</div>
</template>
