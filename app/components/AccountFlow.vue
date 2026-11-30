<script setup lang="ts">
// รับ/จ่ายของบัญชีในรอบ แยกเงินโอนไปจ่ายบัตรออกมาให้เห็น
import { fundOf, type CycleSummary } from '#shared/utils/stats'

const props = defineProps<{ summary: CycleSummary }>()
const fund = computed(() => fundOf(props.summary))
</script>

<template>
  <div class="flex flex-wrap gap-x-3 text-[13px] tabular-nums">
    <span class="text-income">รับ <CountUp :value="summary.income - fund.in" /></span>
    <span class="text-expense">จ่าย <CountUp :value="summary.expense - fund.out" /></span>
    <span v-if="summary.refunded" class="text-share">🤝 ได้คืน <CountUp :value="summary.refunded" /></span>
    <span v-if="fund.out" class="text-accent">💳 โอนไปจ่ายบัตร <CountUp :value="fund.out" /></span>
    <span v-if="fund.in" class="text-accent">💳 รับไว้จ่ายบัตร <CountUp :value="fund.in" /></span>
  </div>
</template>
