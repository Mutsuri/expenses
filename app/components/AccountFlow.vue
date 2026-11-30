<script setup lang="ts">
// รับ | จ่าย | เหลือรอบนี้ ของบัญชี แยกเงินโอนไปจ่ายบัตรและเงินได้คืนเป็นช่องของตัวเอง
// เหลือรอบนี้ = รับ + ได้คืน + รับไว้จ่ายบัตร − จ่าย − โอนไปจ่ายบัตร, masked: ซ่อนจำนวนเงิน (บัญชีเงินเดือน)
import { fundOf, type CycleSummary } from '#shared/utils/stats'

// carry: เงินเดือนที่แล้วที่ยังอยู่ในบัญชี (ไม่อยู่ในรายรับ), advance: ออกแทนคนอื่น, fromLast: เงินเดือนที่แล้วที่รับโอนมา (อยู่ในรายรับแล้ว แยกออกมาให้เห็น)
const props = withDefaults(defineProps<{ summary: CycleSummary; masked?: boolean; carry?: number; fromLast?: number; advance?: number }>(), { carry: 0, fromLast: 0, advance: 0 })
const fund = computed(() => fundOf(props.summary))
const net = computed(() => props.carry + props.summary.net + props.summary.refunded - props.advance)
const main = computed(() => {
  const income = { label: 'รับ', value: props.summary.income - fund.value.in - props.fromLast, color: 'text-income' }
  const last = { label: 'จากเดือนที่แล้ว', value: props.fromLast || props.carry, color: 'text-income' }
  const expense = { label: 'จ่าย', value: props.summary.expense - fund.value.out, color: 'text-expense' }
  const list = [last, income, expense].filter((x) => x.value)
  return list.length || allExtras.value.length ? list : [income, expense]
})
const allExtras = computed(() =>
  [
    { label: 'รับไว้จ่ายบัตร', value: fund.value.in, color: 'text-accent', out: false },
    { label: 'คืนเงิน/ช่วยออก', value: props.summary.refunded, color: 'text-share', out: false },
    { label: 'โอนไปจ่ายบัตร', value: fund.value.out, color: 'text-accent', out: true },
  ].filter((x) => x.value),
)
// บรรทัดเล็ก: ส่วนที่รวมอยู่ในเหลือรอบนี้แต่ไม่มีช่องของตัวเอง
const notes = computed(() =>
  [
    { label: 'เงินเดิมในบัญชี', value: props.fromLast ? props.carry : 0 },
    { label: 'ออกแทนคนอื่น', value: -props.advance },
  ].filter((x) => x.value),
)
// เงินเข้าก่อน แล้วเงินออก ปิดด้วยเหลือรอบนี้
const columns = computed(() => [
  ...main.value.filter((x) => x.label !== 'จ่าย'),
  ...allExtras.value.filter((x) => !x.out),
  ...main.value.filter((x) => x.label === 'จ่าย'),
  ...allExtras.value.filter((x) => x.out),
  { label: 'เหลือรอบนี้', value: net.value, color: net.value < 0 ? 'text-expense' : '' },
])
</script>

<template>
  <!-- จอกว้างชิดแนวชื่อบัญชี (โลโก้ 44 + ช่องไฟ 12) มือถือใช้เต็มความกว้างให้อยู่บรรทัดเดียว -->
  <div class="mt-1.5 tabular-nums sm:pl-14">
    <div class="gap-x-3 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-5" :class="columns.length > 4 ? 'grid w-fit grid-cols-3 gap-x-5' : 'flex flex-wrap'">
      <div v-for="c in columns" :key="c.label">
        <div class="text-[11px] leading-4 text-muted">{{ c.label }}</div>
        <div class="text-sm leading-5 font-semibold" :class="c.color">
          <template v-if="masked">{{ MASK }}</template>
          <template v-else>{{ c.value < 0 ? '−' : '' }}<CountUp :value="Math.abs(c.value)" /></template>
        </div>
      </div>
    </div>
    <div v-if="notes.length && !masked" class="mt-0.5 flex flex-wrap gap-x-3 text-[11px] leading-4 text-muted">
      <span v-for="n in notes" :key="n.label">{{ n.label }} {{ n.value < 0 ? '−' : '+' }}<CountUp :value="Math.abs(n.value)" /></span>
    </div>
  </div>
</template>
