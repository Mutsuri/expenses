<script setup lang="ts">
// บอกว่าต้องโอนเข้าบัญชีจ่ายบัตรอีกเท่าไรถึงจะพอจ่ายบัตรทุกใบ (รอบนี้) แสดงเมื่อตั้งบัญชีจ่ายบัตรไว้
import { bankById } from '#shared/utils/banks'
import { cycleOf } from '#shared/utils/cycle'
import { formatMoney } from '#shared/utils/format'

// always: แสดงแม้เงินพอแล้ว, bare: อยู่ในการ์ดอื่น ไม่ต้องมีกรอบ
defineProps<{ always?: boolean; bare?: boolean }>()

const { cycleSettings, today } = useStore()
const cycle = computed(() => cycleOf(today.value, cycleSettings.value))
const { payer, topUp, money } = useOverview(cycle)
const name = computed(() => (payer.value ? payer.value.name || bankById(payer.value.bankId).name : ''))
</script>

<template>
  <section v-if="payer && topUp && (topUp.need || (always && money.cardDue))" class="tabular-nums" :class="bare ? 'mt-3' : 'card mt-2.5'">
    <div class="flex items-center gap-3">
      <BankLogo :bank-id="payer.bankId" :size="36" />
      <div class="min-w-0 flex-1">
        <div v-if="topUp.need" class="font-semibold">โอนเข้า{{ name }}อีก {{ formatMoney(topUp.need) }}</div>
        <div v-else class="font-semibold text-income">✓ เงินพอจ่ายบัตรแล้ว</div>
        <div class="text-[13px] text-muted"><span class="mr-2 inline-block">ต้องจ่ายบัตร {{ formatMoney(money.cardDue) }}</span><span class="inline-block">มีแล้ว {{ formatMoney(topUp.kept) }}</span></div>
        <div v-if="topUp.elsewhere" class="text-[13px] text-muted">ในนี้ {{ formatMoney(topUp.elsewhere) }} กันไว้ในบัญชีอื่นแล้ว แค่โอนต่อมา</div>
      </div>
      <NuxtLink v-if="topUp.need" :to="`/tx/new?type=transfer&to=${payer.id}&card=1`" class="btn btn-primary flex-none px-4 py-2 text-sm">โอน</NuxtLink>
    </div>
  </section>
</template>
