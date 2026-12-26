<script setup lang="ts">
// รายการโอนไปจ่ายบัตร: จ่ายของชิ้นไหน / รายการบนบัตร: กันเงินแล้วหรือยัง จากไหน (ไม่ได้เลือกไว้ = ไม่แสดง)
import { bankById } from '#shared/utils/banks'
import { categoryById } from '#shared/utils/categories'
import { formatMoney } from '#shared/utils/format'
import { isCash, isCredit, pocketsOf, resolvePocket, sourceId, type Transaction } from '#shared/utils/stats'

// accountId = บัญชีที่กำลังดู: เงินคืนที่เข้าบัญชีนี้บอกว่าไว้จ่ายบัตรไหม แทนสถานะกันเงินของรายการบนบัตร
const props = defineProps<{ tx: Transaction; accountId?: string }>()
const { state, funding } = useStore()

const paysFor = computed(() =>
  (funding.value.byFund.get(sourceId(props.tx)) ?? [])
    .map(({ item, amount }) => `${item.tx.note || categoryById('expense', item.tx.category).name} ${formatMoney(amount)}`)
    .join(' · '),
)

function sourceName(s: { fund: Transaction; accountId: string; pocket?: string }): string {
  // รายรับที่เอามาจ่าย บอกว่าได้มาจากอะไร
  if (s.fund.type === 'income') return s.fund.note || categoryById('income', s.fund.category).name
  const a = state.accounts.find((x) => x.id === s.accountId)
  if (!a) return ''
  const pocket = pocketsOf(a).find((p) => p.id === resolvePocket(a, s.pocket))
  const name = a.name || bankById(a.bankId).name
  return pocket ? `${name} 👛 ${pocket.name}` : name
}
const isRefund = computed(() => !!props.accountId && props.tx.type === 'expense' && props.tx.accountId !== props.accountId)
const refundForCard = computed(() => {
  if (!isRefund.value) return ''
  const here = state.accounts.find((a) => a.id === props.accountId)
  const from = state.accounts.find((a) => a.id === props.tx.accountId)
  if (!here || !from || !isCredit(from) || isCash(here)) return ''
  return (props.tx.refunds ?? [])
    .filter((r) => r.accountId === props.accountId && r.forCard !== false)
    .map((r) => {
      const item = funding.value.items.get(r.forItem ?? '')?.tx ?? props.tx
      return `${item.note || categoryById('expense', item.category).name} ${formatMoney(r.amount)}`
    })
    .join(' · ')
})
const item = computed(() => {
  if (isRefund.value) return null
  const i = funding.value.items.get(props.tx.id)
  return i?.funded ? { ...i, from: [...new Set(i.sources.map(sourceName))].filter(Boolean).join(', ') } : null
})
</script>

<template>
  <div v-if="refundForCard" class="mt-0.5 text-xs tabular-nums text-accent">💳 ไว้จ่ายบัตรเครดิต · 🧾 {{ refundForCard }}</div>
  <div v-else-if="paysFor" class="mt-0.5 text-xs tabular-nums text-accent">🧾 {{ paysFor }}</div>
  <div v-else-if="item" class="mt-0.5 text-xs tabular-nums" :class="item.funded >= item.need ? 'text-income' : 'text-accent'">
    {{ item.funded >= item.need ? '✓ กันเงินแล้ว' : `กันเงินแล้ว ${formatMoney(item.funded)}/${formatMoney(item.need)}` }}<template v-if="item.from"> · {{ item.from }}</template>
  </div>
</template>
