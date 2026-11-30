<script setup lang="ts">
// รายการโอนไปจ่ายบัตร: จ่ายของชิ้นไหน / รายการบนบัตร: กันเงินแล้วหรือยัง จากไหน (ไม่ได้เลือกไว้ = ไม่แสดง)
import { bankById } from '#shared/utils/banks'
import { categoryById } from '#shared/utils/categories'
import { formatMoney } from '#shared/utils/format'
import { pocketsOf, resolvePocket, type Transaction } from '#shared/utils/stats'

const props = defineProps<{ tx: Transaction }>()
const { state, funding } = useStore()

const paysFor = computed(() =>
  (funding.value.byFund.get(props.tx.id) ?? [])
    .map(({ item, amount }) => `${item.tx.note || categoryById('expense', item.tx.category).name} ${formatMoney(amount)}`)
    .join(' · '),
)

function sourceName(fund: Transaction): string {
  const a = state.accounts.find((x) => x.id === fund.accountId)
  if (!a) return ''
  const pocket = pocketsOf(a).find((p) => p.id === resolvePocket(a, fund.pocket))
  const name = a.name || bankById(a.bankId).name
  return pocket ? `${name} 👛 ${pocket.name}` : name
}
const item = computed(() => {
  const i = funding.value.items.get(props.tx.id)
  return i?.funded ? { ...i, from: [...new Set(i.sources.map((s) => sourceName(s.fund)))].filter(Boolean).join(', ') } : null
})
</script>

<template>
  <div v-if="paysFor" class="mt-0.5 text-xs tabular-nums text-accent">🧾 {{ paysFor }}</div>
  <div v-else-if="item" class="mt-0.5 text-xs tabular-nums" :class="item.funded >= item.need ? 'text-income' : 'text-accent'">
    {{ item.funded >= item.need ? '✓ กันเงินแล้ว' : `กันเงินแล้ว ${formatMoney(item.funded)}/${formatMoney(item.need)}` }}<template v-if="item.from"> · {{ item.from }}</template>
  </div>
</template>
