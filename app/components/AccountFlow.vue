<script setup lang="ts">
// รับ | จ่าย | เหลือรอบนี้ ของบัญชี เงินได้คืนเป็นช่องของตัวเอง
// โอนไปจ่ายบัตรด้วยเงินของรอบนี้ (ค่าข้าว ของใช้) นับเป็นจ่าย ส่วนเงินที่แค่ผ่านบัญชีไปจ่ายบัตร (cardPass) ไม่อยู่ทั้งในรับและจ่าย
// เหลือรอบนี้ = รับ + ได้คืน + รับไว้จ่ายบัตร − จ่าย (ซื้อของที่หักจากเงินเดิมไม่นับ)
import { cardPass } from '#shared/utils/money'
import { fundOf, type AccountRest, type CycleSummary } from '#shared/utils/stats'

// rest: ส่วนที่ทำให้เหลือรอบนี้ตรงกับคงเหลือ, fromLast: เงินเดือนที่แล้วที่รับโอนมา (หักออกจากรับ ไม่แสดงบนการ์ด ดูได้ในหน้าบัญชี), sale: รายรับที่ผูกไว้จ่ายของบนบัตร
const props = withDefaults(defineProps<{ summary: CycleSummary; fromLast?: number; sale?: number; rest?: AccountRest; showNet?: boolean }>(), {
  fromLast: 0,
  sale: 0,
  rest: () => ({ remain: 0, bill: 0, advance: 0 }),
})
const fund = computed(() => fundOf(props.summary))
const pass = computed(() => cardPass(props.summary, props.sale))
const net = computed(() => props.rest.remain + props.rest.bill + props.summary.net + props.summary.refunded - props.rest.advance)
const main = computed(() => {
  const income = { label: 'รับ', value: props.summary.income - fund.value.in - props.fromLast - pass.value.saleIn - pass.value.savingsIn, color: 'text-income' }
  const expense = { label: 'จ่าย', value: props.summary.expense - pass.value.total, color: 'text-expense' }
  const list = [income, expense].filter((x) => x.value)
  return list.length || allExtras.value.length || props.summary.savings || pass.value.total ? list : [income, expense]
})
const allExtras = computed(() =>
  [
    { label: 'เงินเดิมไว้ซื้อของ', value: pass.value.savingsIn - pass.value.savings, color: 'text-accent' },
    { label: 'รับไว้จ่ายบัตร', value: fund.value.in - pass.value.relay + pass.value.saleIn - pass.value.sale, color: 'text-accent' },
    { label: 'คืนเงิน/ช่วยออก', value: props.summary.refunded, color: 'text-share' },
  ].filter((x) => x.value),
)
// เหลือรอบนี้แสดงเฉพาะบัญชีที่ต่างจากคงเหลือ (บัญชีเงินเดือน) และมีรายจ่ายแล้ว
const hasOut = computed(() => props.showNet && !!props.summary.expense)
// รับ จ่าย ยอดเสริม = เหลือรอบนี้ แล้วปิดด้วยซื้อของจากเงินเดิม และเงินที่แค่ผ่านไปจ่ายบัตร (ไม่อยู่ในเหลือรอบนี้)
const columns = computed(() => [
  ...main.value,
  ...allExtras.value,
  ...(hasOut.value ? [{ label: 'เหลือรอบนี้', value: net.value, color: net.value < 0 ? 'text-expense' : '' }] : []),
  ...(props.summary.savings ? [{ label: 'ซื้อของ (เงินเดิม)', value: props.summary.savings, color: 'text-accent' }] : []),
  ...(pass.value.total ? [{ label: 'ผ่านไปจ่ายบัตร', value: pass.value.total, color: 'text-muted' }] : []),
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
