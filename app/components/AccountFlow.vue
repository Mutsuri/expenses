<script setup lang="ts">
// รับ | จ่าย | เหลือรอบนี้ ของบัญชี แยกเงินโอนไปจ่ายบัตรและเงินได้คืนเป็นช่องของตัวเอง
// เหลือรอบนี้ = รับ + ได้คืน + รับไว้จ่ายบัตร − จ่าย − โอนไปจ่ายบัตร (ซื้อของที่หักจากเงินเดิมไม่นับ)
import { fundOf, type AccountRest, type CycleSummary } from '#shared/utils/stats'

// rest: ส่วนที่ทำให้เหลือรอบนี้ตรงกับคงเหลือ, fromLast: เงินเดือนที่แล้วที่รับโอนมา (อยู่ในรายรับแล้ว แยกออกมาให้เห็น)
const props = withDefaults(defineProps<{ summary: CycleSummary; fromLast?: number; rest?: AccountRest; showNet?: boolean }>(), {
  fromLast: 0,
  rest: () => ({ remain: 0, bill: 0, advance: 0 }),
})
const fund = computed(() => fundOf(props.summary))
const net = computed(() => props.rest.remain + props.rest.bill + props.summary.net + props.summary.refunded - props.rest.advance)
const main = computed(() => {
  const income = { label: 'รับ', value: props.summary.income - fund.value.in - props.fromLast, color: 'text-income' }
  const last = { label: 'จากเดือนที่แล้ว', value: props.fromLast + props.rest.remain + props.rest.bill, color: 'text-income' }
  const expense = { label: 'จ่าย', value: props.summary.expense - fund.value.out, color: 'text-expense' }
  const list = [last, income, expense].filter((x) => x.value)
  return list.length || allExtras.value.length || props.summary.savings ? list : [income, expense]
})
const allExtras = computed(() =>
  [
    { label: 'รับไว้จ่ายบัตร', value: fund.value.in, color: 'text-accent' },
    { label: 'คืนเงิน/ช่วยออก', value: props.summary.refunded, color: 'text-share' },
    { label: 'โอนไปจ่ายบัตร', value: fund.value.out, color: 'text-accent' },
  ].filter((x) => x.value),
)
// เหลือรอบนี้แสดงเฉพาะบัญชีที่ต่างจากคงเหลือ (บัญชีเงินเดือน) และมีรายจ่ายแล้ว
const hasOut = computed(() => props.showNet && !!props.summary.expense)
// จากเดือนที่แล้ว รับ จ่าย ยอดเสริม = เหลือรอบนี้ แล้วปิดด้วยซื้อของจากเงินเดิม (ไม่อยู่ในเหลือรอบนี้)
const columns = computed(() => [
  ...main.value,
  ...allExtras.value,
  ...(hasOut.value ? [{ label: 'เหลือรอบนี้', value: net.value, color: net.value < 0 ? 'text-expense' : '' }] : []),
  ...(props.summary.savings ? [{ label: 'ซื้อของ (เงินเดิม)', value: props.summary.savings, color: 'text-accent' }] : []),
])
</script>

<template>
  <!-- จอกว้างชิดแนวชื่อบัญชี (โลโก้ 44 + ช่องไฟ 12) มือถือใช้เต็มความกว้างให้อยู่บรรทัดเดียว -->
  <div class="mt-1.5 tabular-nums sm:pl-14">
    <div class="gap-x-3 gap-y-1 sm:flex sm:flex-wrap sm:gap-x-5" :class="columns.length > 4 ? 'grid w-fit grid-cols-3 gap-x-5' : 'flex flex-wrap'">
      <div v-for="c in columns" :key="c.label">
        <div class="text-[11px] leading-4 text-muted">{{ c.label }}</div>
        <div class="text-sm leading-5 font-semibold" :class="c.color">
          {{ c.value < 0 ? '−' : '' }}<CountUp :value="Math.abs(c.value)" />
        </div>
      </div>
    </div>
  </div>
</template>
