<script setup lang="ts">
// ป้ายยอดเต็มกับ CashBack ที่หักแล้วของรายการ (amount = ยอดหลังหัก)
import { formatMoney } from '#shared/utils/format'

defineProps<{ amount: number; cashback: number }>()
</script>

<template>
  <div class="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs whitespace-nowrap tabular-nums">
    <span class="text-muted">เต็ม <s>{{ formatMoney(amount + cashback) }}</s></span>
    <span class="rounded-full bg-income px-2 py-0.5 font-semibold text-card">💸 CashBack −{{ formatMoney(cashback) }}</span>
  </div>
</template>
