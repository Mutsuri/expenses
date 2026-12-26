<script setup lang="ts">
// รายการบนบัตรที่ลงล่วงหน้าไว้ (เช่น งวดผ่อนที่เหลือ): ที่อยู่ในรอบบิลนี้รวมในยอดรอบนี้แล้ว (cardBill)
import { categoryById } from '#shared/utils/categories'
import { formatDay, formatMoney } from '#shared/utils/format'
import { upcomingCharges } from '#shared/utils/installment'

const props = defineProps<{ accountId: string; periodEnd: string }>()
const { netTxs, today } = useStore()
const rows = computed(() => upcomingCharges(netTxs.value, props.accountId, today.value))
</script>

<template>
  <div v-if="rows.length">
    <div class="mb-1.5 text-[13px] font-semibold">⏳ กำลังจะตัด</div>
    <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
      <NuxtLink v-for="r in rows" :key="r.next.id" :to="`/tx/${r.next.id}`" class="flex items-center gap-3 py-2 text-sm">
        <span class="min-w-0 flex-1">
          <span class="block truncate">{{ r.name || categoryById('expense', r.next.category).name }}</span>
          <span class="block text-xs text-muted">ตัด {{ formatDay(r.next.date) }}<template v-if="r.count > 1"> · เหลือ {{ r.count }} งวด รวม {{ formatMoney(r.total) }}</template><template v-if="r.next.date > periodEnd"> · อยู่บิลหน้า ยังไม่รวมในยอดรอบนี้</template></span>
        </span>
        <span class="flex-none tabular-nums">{{ formatMoney(r.next.amount) }}</span>
        <span class="flex-none text-muted" aria-hidden="true">›</span>
      </NuxtLink>
    </div>
  </div>
</template>
