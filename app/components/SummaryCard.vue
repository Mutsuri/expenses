<script setup lang="ts">
import type { CycleRow } from '#shared/utils/history'

// credit: บัตรเครดิต รายรับคือ CashBack รายจ่ายคือยอดที่ใช้ไป
defineProps<{ row: CycleRow; credit?: boolean }>()
</script>

<template>
  <div class="card grid grid-cols-2 gap-2.5">
    <div class="rounded-[14px] bg-income-soft px-3 py-2.5">
      <div class="text-[13px] text-muted">{{ credit ? 'CashBack' : 'รายรับ' }}</div>
      <div class="text-xl font-bold tabular-nums text-income"><CountUp :value="row.summary.income" /></div>
    </div>
    <div class="rounded-[14px] bg-expense-soft px-3 py-2.5">
      <div class="text-[13px] text-muted">{{ credit ? 'ใช้ไป' : 'รายจ่าย' }}</div>
      <div class="text-xl font-bold tabular-nums text-expense"><CountUp :value="row.summary.expense" /></div>
    </div>
    <div v-if="!credit && row.summary.refunded" class="col-span-2 flex justify-between rounded-[14px] bg-share-soft px-3 py-2 text-sm">
      <span class="font-semibold text-share">🤝 ได้คืนจากคนช่วยออก (ไม่นับเป็นรายรับ)</span>
      <b class="text-share"><CountUp :value="row.summary.refunded" /></b>
    </div>
    <!-- ชำระบัตรเครดิตไม่อยู่ในรายรับ/รายจ่าย แยกไว้บรรทัดล่าง -->
    <div v-if="credit && row.summary.cardPay" class="col-span-2 flex justify-between px-1 text-sm">
      <span class="text-muted">💳 ชำระบัตรแล้ว</span>
      <b class="tabular-nums"><CountUp :value="Math.abs(row.summary.cardPay)" /></b>
    </div>
  </div>
</template>
