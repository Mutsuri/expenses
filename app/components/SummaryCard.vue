<script setup lang="ts">
import type { CycleRow } from '#shared/utils/history'
import { fundOf } from '#shared/utils/stats'

// credit: บัตรเครดิต รายรับคือ CashBack รายจ่ายคือยอดที่ใช้ไป, netted: CashBack ที่หักในรายการแล้ว (ไม่อยู่ในรายรับของรอบ), incomeParts: รายรับมาจากไหน (from: ที่มาย่อย), carry: เงินเหลือจากเดือนที่แล้วที่อยู่ในบัญชี (นับรวมในรายรับ), pass: เงินที่แค่ผ่านไปจ่ายบัตร (หักออกทั้งสองฝั่ง)
const props = withDefaults(defineProps<{ row: CycleRow; credit?: boolean; netted?: number; carry?: number; pass?: number; incomeParts?: { label: string; value: number; from?: { label: string; value: number }[] }[] }>(), {
  netted: 0,
  carry: 0,
  pass: 0,
  incomeParts: () => [],
})
const hasLast = computed(() => props.incomeParts.some((p) => p.label === 'จากเดือนที่แล้ว'))
</script>

<template>
  <div class="card grid grid-cols-2 gap-2.5">
    <div class="rounded-[14px] bg-income-soft px-3 py-2.5">
      <div class="text-[13px] text-muted">{{ credit ? 'CashBack' : hasLast ? 'เงินเข้ารวม' : 'รายรับ' }}</div>
      <div class="text-xl font-bold tabular-nums text-income"><CountUp :value="row.summary.income + netted + carry - pass" /></div>
      <div v-if="incomeParts.length" class="mt-0.5 text-xs tabular-nums text-muted">
        <div v-for="p in incomeParts" :key="p.label">
          {{ p.label }} <CountUp :value="p.value" />
          <div v-for="f in p.from ?? []" :key="f.label" class="flex justify-between gap-2 pl-2 text-[11px] leading-4">
            <span class="min-w-0">• {{ f.label }}</span><CountUp class="flex-none" :value="f.value" />
          </div>
        </div>
      </div>
      <div v-if="netted" class="text-xs tabular-nums text-muted">หักในรายการแล้ว <CountUp :value="netted" /></div>
    </div>
    <div class="rounded-[14px] bg-expense-soft px-3 py-2.5">
      <div class="text-[13px] text-muted">{{ credit ? 'ใช้ไป' : 'รายจ่าย' }}</div>
      <div class="text-xl font-bold tabular-nums text-expense"><CountUp :value="row.summary.expense - pass" /></div>
      <div v-if="fundOf(row.summary).out - pass" class="text-xs tabular-nums text-muted">รวมโอนไปจ่ายบัตร <CountUp :value="fundOf(row.summary).out - pass" /></div>
    </div>
    <div v-if="!credit && row.summary.refunded" class="col-span-2 flex justify-between rounded-[14px] bg-share-soft px-3 py-2 text-sm">
      <span class="font-semibold text-share">🤝 ได้คืนจากคนช่วยออก (ไม่นับเป็นรายรับ)</span>
      <b class="text-share"><CountUp :value="row.summary.refunded" /></b>
    </div>
    <div v-if="row.summary.savings" class="col-span-2 flex justify-between rounded-[14px] bg-card-2 px-3 py-2 text-sm">
      <span class="font-semibold text-accent">🏷️ ซื้อของ หักจากเงินเดิม (ไม่นับเป็นรายจ่าย)</span>
      <b class="tabular-nums text-accent"><CountUp :value="row.summary.savings" /></b>
    </div>
    <div v-if="pass" class="col-span-2 flex justify-between rounded-[14px] bg-card-2 px-3 py-2 text-sm">
      <span class="font-semibold text-accent">💳 ผ่านไปจ่ายบัตร (ไม่นับรับ-จ่าย)</span>
      <b class="tabular-nums text-accent"><CountUp :value="pass" /></b>
    </div>
    <!-- ชำระบัตรเครดิตไม่อยู่ในรายรับ/รายจ่าย แยกไว้บรรทัดล่าง -->
    <div v-if="credit && row.summary.cardPay" class="col-span-2 flex justify-between px-1 text-sm">
      <span class="text-muted">💳 ชำระบัตรแล้ว</span>
      <b class="tabular-nums"><CountUp :value="Math.abs(row.summary.cardPay)" /></b>
    </div>
  </div>
</template>
