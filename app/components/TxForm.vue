<script setup lang="ts">
import { cardFundCategory, cardPayCategory } from '#shared/utils/card'
import { CASHBACK, CATEGORIES } from '#shared/utils/categories'
import { todayISO } from '#shared/utils/cycle'
import { formatDay, formatMoney, parseMoney } from '#shared/utils/format'
import { isCardFund, isCardPay, isCredit, pocketsOf, resolvePocket, type Refund, type Transaction, type TxKind } from '#shared/utils/stats'
import { bankById } from '#shared/utils/banks'

// toAccountId: ปลายทางการโอนเริ่มต้น (เช่น กดชำระบัตรจากหน้าบัตรเครดิต)
const props = defineProps<{ initial?: Transaction; accountId?: string; type?: TxKind; toAccountId?: string }>()
// months: จดเป็นรายการผ่อน (เฉพาะรายจ่ายใหม่บนบัตรเครดิต)
const emit = defineEmits<{ save: [value: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>, months?: number] }>()
const { state, hasSalary } = useStore()
// ผู้ใช้ที่ไม่มีเงินเดือนไม่ต้องมีหมวดเงินเดือน, รายรับของบัตรเครดิตมีแค่ CashBack
const categories = computed(() => ({
  expense: CATEGORIES.expense,
  income: onCredit.value
    ? CATEGORIES.income.filter((c) => c.id === CASHBACK)
    : CATEGORIES.income.filter((c) => c.id !== CASHBACK && (hasSalary.value || c.id !== 'salary')),
}))

const salaryId = state.accounts.find((a) => a.salary)?.id
const type = ref<TxKind>(props.initial?.type ?? props.type ?? 'expense')
const amount = ref(props.initial ? formatMoney(props.initial.amount).replace(/,/g, '') : '')
const category = ref(props.initial?.category ?? CATEGORIES.expense[0]!.id)
// โอน: เริ่มจากบัญชีรับเงินเดือน
const accountId = ref(
  props.initial?.accountId ?? props.accountId ?? (type.value === 'transfer' ? (salaryId ?? state.accounts.find((a) => !isCredit(a))?.id) : undefined) ?? state.accounts[0]?.id ?? '',
)
const toAccountId = ref(props.initial?.toAccountId ?? props.toAccountId ?? '')
const pocket = ref(props.initial?.pocket ?? '')
const toPocket = ref(props.initial?.toPocket ?? '')
const date = ref(props.initial?.date ?? todayISO())
const note = ref(props.initial?.note ?? '')
const error = ref('')

// บัตรเครดิตจดได้แค่รายจ่ายกับ CashBack: โอนออกไม่ได้ แต่เป็นปลายทางได้ (ชำระบัตร)
const cashAccounts = computed(() => state.accounts.filter((a) => !isCredit(a)))
const accountOptions = computed(() => (type.value === 'transfer' ? cashAccounts.value : state.accounts))
const onCredit = computed(() => isCredit(state.accounts.find((a) => a.id === accountId.value) ?? { bankId: '' }))

// แท็บประเภทรายการ (โอนได้เมื่อมีบัญชีปลายทาง, บัตรเครดิตมีรายจ่ายกับ CashBack)
const tabs = computed(() =>
  [
    { type: 'expense' as const, label: 'รายจ่าย', color: 'text-expense' },
    { type: 'income' as const, label: onCredit.value ? 'CashBack' : 'รายรับ', color: 'text-income' },
    { type: 'transfer' as const, label: 'โอน', color: 'text-accent' },
  ].filter((t) => t.type !== 'transfer' || (!onCredit.value && cashAccounts.value.length > 0 && state.accounts.length > 1)),
)

const targets = computed(() => state.accounts.filter((a) => a.id !== accountId.value || pocketsOf(a).length > 0))
const accountPockets = computed(() => pocketsOf(state.accounts.find((a) => a.id === accountId.value)))
const toPockets = computed(() => (type.value === 'transfer' ? pocketsOf(state.accounts.find((a) => a.id === toAccountId.value)) : []))
const pocketMove = computed(() => type.value === 'transfer' && toAccountId.value === accountId.value)
const toCredit = computed(() => isCredit(state.accounts.find((a) => a.id === toAccountId.value) ?? { bankId: '' }))
// ชำระบัตร: บิลที่จ่าย (แก้รายการเดิมที่จ่ายบัตรใบเดิมคงบิลเดิมไว้)
const keepPayCategory = computed(() => !!props.initial && isCardPay(props.initial) && props.initial.toAccountId === toAccountId.value)
const payCategory = computed(() => {
  if (!toCredit.value) return ''
  if (keepPayCategory.value) return props.initial!.category
  const card = state.accounts.find((a) => a.id === toAccountId.value)!
  return cardPayCategory(card, state.transactions, date.value)
})
const payStatement = computed(() => payCategory.value.split('@')[1])
// โอนเพื่อเอาไปจ่ายบัตร (เช่น บัญชีเงินเดือน → บัญชีรอง): นับรอบเดียวกับบิล ไม่ใช่รอบที่โอน
const creditAccounts = computed(() => state.accounts.filter(isCredit))
const forCard = ref(!!props.initial && isCardFund(props.initial))
const fundCategory = computed(() =>
  props.initial && isCardFund(props.initial) ? props.initial.category : cardFundCategory(creditAccounts.value, state.transactions, date.value),
)
const fundStatement = computed(() => fundCategory.value.split('@')[1])

// ผ่อน: เฉพาะตอนจดรายจ่ายใหม่บนบัตรเครดิต (งวดที่สร้างแล้วแก้ทีละงวด)
const installment = ref(false)
const months = ref(10)
const MONTHS = [2, 3, 4, 6, 10, 12, 18, 24, 36]
const canInstall = computed(() => !props.initial && type.value === 'expense' && onCredit.value)
const perMonth = computed(() => {
  const v = parseMoney(amount.value)
  return v ? formatMoney(Math.floor(v / months.value)) : ''
})

const split = ref(!!props.initial?.shared)
const sharedAmount = ref(props.initial?.shared ? formatMoney(props.initial.shared).replace(/,/g, '') : '')
const refundKey = (accountId: string, pocketId?: string) => {
  const a = state.accounts.find((x) => x.id === accountId)
  const p = a ? resolvePocket(a, pocketId) : ''
  return p ? `${accountId}:${p}` : accountId
}
const refundInputs = ref<Record<string, string>>(
  Object.fromEntries((props.initial?.refunds ?? []).map((r) => [refundKey(r.accountId, r.pocket), formatMoney(r.amount).replace(/,/g, '')])),
)
const refundRows = computed(() =>
  cashAccounts.value.flatMap((a) => {
    const name = a.name || bankById(a.bankId).name
    const list = pocketsOf(a)
    return list.length
      ? list.map((p) => ({ key: `${a.id}:${p.id}`, accountId: a.id, pocket: p.id as string | undefined, bankId: a.bankId, label: `${name} · ${p.name}` }))
      : [{ key: a.id, accountId: a.id, pocket: undefined as string | undefined, bankId: a.bankId, label: name }]
  }),
)
const canSplit = computed(() => type.value === 'expense' && !(canInstall.value && installment.value))
const ownShare = computed(() => {
  const total = parseMoney(amount.value)
  const s = parseMoney(sharedAmount.value)
  return total && s && s <= total ? formatMoney(total - s) : ''
})
const refundTotal = computed(() =>
  refundRows.value.reduce((sum, r) => sum + (parseMoney(refundInputs.value[r.key] ?? '') ?? 0), 0),
)
const refundLeft = computed(() => (parseMoney(sharedAmount.value) ?? 0) - refundTotal.value)
function fillRefund(id: string) {
  const left = refundLeft.value + (parseMoney(refundInputs.value[id] ?? '') ?? 0)
  if (left > 0) refundInputs.value[id] = formatMoney(left).replace(/,/g, '')
  error.value = ''
}

watch(type, (t) => {
  error.value = ''
  if (t === 'transfer' && onCredit.value) accountId.value = cashAccounts.value[0]?.id ?? ''
})
// หมวดต้องอยู่ในรายการที่เลือกได้ (เปลี่ยนประเภท หรือสลับบัญชีระหว่างบัตรเครดิตกับบัญชีอื่น)
watch(
  [type, onCredit],
  ([t]) => {
    if (t !== 'transfer' && !categories.value[t].some((c) => c.id === category.value)) category.value = categories.value[t][0]!.id
  },
  { immediate: !props.initial },
)
watch(
  accountPockets,
  (list) => {
    if (list.length && !list.some((p) => p.id === pocket.value)) pocket.value = list[0]!.id
  },
  { immediate: true },
)
watch(
  [toPockets, pocket, pocketMove],
  ([list]) => {
    if (!list.length) return
    const bad = !list.some((p) => p.id === toPocket.value) || (pocketMove.value && toPocket.value === pocket.value)
    if (bad) toPocket.value = (pocketMove.value ? list.find((p) => p.id !== pocket.value) : list[0])?.id ?? ''
  },
  { immediate: true },
)
// ปลายทางต้องไม่ใช่บัญชีเดียวกับต้นทาง
watch(
  [type, accountId],
  () => {
    if (type.value === 'transfer' && !targets.value.some((a) => a.id === toAccountId.value)) {
      toAccountId.value = (targets.value.find((a) => a.id !== accountId.value) ?? targets.value[0])?.id ?? ''
    }
  },
  { immediate: true },
)

function submit() {
  const value = parseMoney(amount.value)
  if (!value) return (error.value = 'ใส่จำนวนเงิน')
  if (!accountId.value) return (error.value = 'เลือกบัญชี')
  if (type.value === 'transfer') {
    if (!toAccountId.value || !targets.value.some((a) => a.id === toAccountId.value)) return (error.value = 'เลือกบัญชีปลายทาง')
    if (pocketMove.value && toPocket.value === pocket.value) return (error.value = 'เลือกกระเป๋าปลายทางให้ต่างจากต้นทาง')
    const category = pocketMove.value ? 'transfer' : toCredit.value ? payCategory.value : forCard.value && creditAccounts.value.length ? fundCategory.value : 'transfer'
    return emit('save', {
      type: 'transfer', amount: value, category, accountId: accountId.value, toAccountId: toAccountId.value,
      date: date.value, note: note.value.trim(), shared: undefined, refunds: undefined,
      pocket: accountPockets.value.length ? pocket.value : undefined,
      toPocket: toPockets.value.length ? toPocket.value : undefined,
    })
  }
  if (canInstall.value && installment.value && value < months.value) return (error.value = 'ยอดน้อยเกินกว่าจะแบ่งงวด')
  let shared: number | undefined
  if (canSplit.value && split.value) {
    const s = parseMoney(sharedAmount.value)
    if (!s) return (error.value = 'ใส่ยอดที่คนอื่นช่วยออก')
    if (s > value) return (error.value = 'ยอดที่ช่วยออกต้องไม่เกินยอดรายจ่าย')
    shared = s
  }
  const refunds: Refund[] = []
  if (shared) {
    for (const r of refundRows.value) {
      const text = (refundInputs.value[r.key] ?? '').trim()
      if (!text) continue
      const v = parseMoney(text)
      if (v === null) return (error.value = 'ยอดเงินคืนไม่ถูกต้อง')
      if (v > 0) refunds.push(r.pocket ? { accountId: r.accountId, pocket: r.pocket, amount: v } : { accountId: r.accountId, amount: v })
    }
  }
  // toAccountId: undefined ล้างค่าเดิมเมื่อแก้รายการโอนเป็นรายรับ/รายจ่าย
  emit(
    'save',
    {
      type: type.value, amount: value, category: category.value, accountId: accountId.value, toAccountId: undefined,
      date: date.value, note: note.value.trim(), shared, refunds: refunds.length ? refunds : undefined,
      pocket: accountPockets.value.length ? pocket.value : undefined, toPocket: undefined,
    },
    canInstall.value && installment.value ? months.value : undefined,
  )
}
</script>

<template>
  <form @submit.prevent="submit">
    <div class="mb-3 grid auto-cols-fr grid-flow-col rounded-[14px] bg-card-2 p-1">
      <button
        v-for="t in tabs"
        :key="t.type"
        type="button"
        class="rounded-[10px] p-2.5 font-semibold"
        :class="type === t.type ? `bg-card shadow-card ${t.color}` : 'text-muted'"
        @click="type = t.type"
      >
        {{ t.label }}
      </button>
    </div>

    <label class="card flex items-center gap-2 px-[18px] py-3.5">
      <span class="text-[28px] font-semibold text-muted">฿</span>
      <input
        v-model="amount"
        class="min-w-0 flex-1 bg-transparent text-4xl font-bold tabular-nums outline-none"
        :class="tabs.find((t) => t.type === type)?.color"
        inputmode="decimal"
        placeholder="0.00"
        autofocus
        @input="error = ''"
      >
    </label>

    <template v-if="type !== 'transfer'">
      <div class="section-title"><span>หมวด</span></div>
      <div class="grid grid-cols-4 gap-2">
        <button
          v-for="c in categories[type]"
          :key="c.id"
          type="button"
          class="chip flex flex-col items-center gap-0.5 rounded-[14px] border-2 bg-card px-1 py-2.5 text-xs shadow-card"
          :class="category === c.id ? 'border-accent' : 'border-transparent'"
          @click="category = c.id"
        >
          <span class="text-2xl">{{ c.icon }}</span>
          <span>{{ c.name }}</span>
        </button>
      </div>
    </template>

    <div class="section-title"><span>รายละเอียด</span></div>
    <div class="card">
      <div class="field">
        <span>{{ type === 'transfer' ? 'จากบัญชี' : 'บัญชี' }}</span>
        <AccountPicker v-model="accountId" :accounts="accountOptions" />
        <div v-if="accountPockets.length" class="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="กระเป๋า">
          <button
            v-for="p in accountPockets"
            :key="p.id"
            type="button"
            role="radio"
            :aria-checked="pocket === p.id"
            class="chip rounded-full border-2 px-3 py-1 text-sm"
            :class="pocket === p.id ? 'border-accent bg-card font-semibold text-accent' : 'border-transparent bg-card-2'"
            @click="pocket = p.id; error = ''"
          >
            👛 {{ p.name }}
          </button>
        </div>
      </div>
      <div v-if="type === 'transfer'" class="field">
        <span>ไปบัญชี</span>
        <AccountPicker v-model="toAccountId" :accounts="targets" />
        <div v-if="toPockets.length" class="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="กระเป๋าปลายทาง">
          <button
            v-for="p in toPockets"
            :key="p.id"
            type="button"
            role="radio"
            :aria-checked="toPocket === p.id"
            :disabled="pocketMove && p.id === pocket"
            class="chip rounded-full border-2 px-3 py-1 text-sm disabled:opacity-40"
            :class="toPocket === p.id ? 'border-accent bg-card font-semibold text-accent' : 'border-transparent bg-card-2'"
            @click="toPocket = p.id; error = ''"
          >
            👛 {{ p.name }}
          </button>
        </div>
        <p v-if="pocketMove" class="mx-1 mt-1.5 text-[13px] text-muted">ย้ายเงินระหว่างกระเป๋าในบัญชีเดียวกัน ยอดบัญชีไม่เปลี่ยน ไม่นับเป็นรายรับหรือรายจ่าย</p>
        <p v-else-if="toCredit" class="mx-1 mt-1.5 text-[13px] text-muted">
          💳 ชำระบิลสรุปยอด {{ payStatement ? formatDay(payStatement) : '' }} · นับเป็นรายจ่ายรอบเดียวกับที่รูดบัตร ไม่นับในรอบที่จ่าย
        </p>
        <template v-else-if="creditAccounts.length && !pocketMove">
          <label class="mt-2.5 flex cursor-pointer items-center gap-2.5">
            <input v-model="forCard" type="checkbox" class="size-[22px] flex-none accent-accent">
            <b>โอนไปจ่ายบัตรเครดิต</b>
          </label>
          <p v-if="forCard" class="mx-1 mt-1.5 text-[13px] text-muted">
            นับเป็นรอบเดียวกับบิลสรุปยอด {{ fundStatement ? formatDay(fundStatement) : '' }} (รอบที่รูดบัตร) ไม่นับในรอบที่โอน
          </p>
        </template>
      </div>
      <div v-if="canInstall" class="field">
        <label class="flex cursor-pointer items-center gap-2.5">
          <input v-model="installment" type="checkbox" class="size-[22px] flex-none accent-accent">
          <b>ผ่อนชำระ</b>
        </label>
        <div v-if="installment" class="mt-2 flex flex-wrap gap-1.5">
          <button
            v-for="m in MONTHS"
            :key="m"
            type="button"
            class="chip rounded-full border-2 bg-card-2 px-3 py-1 text-sm tabular-nums"
            :class="months === m ? 'border-accent font-semibold text-accent' : 'border-transparent'"
            @click="months = m"
          >
            {{ m }} เดือน
          </button>
        </div>
        <p v-if="installment && perMonth" class="mx-1 mt-1.5 text-sm">งวดละ ~{{ perMonth }}</p>
        <p v-if="installment" class="mx-1 mt-1.5 text-[13px] text-muted">นับเป็นรายจ่ายรอบละงวด งวดแรกวันที่ซื้อ งวดต่อไปวันแรกของรอบถัด ๆ ไป</p>
      </div>
      <div v-if="canSplit" class="field">
        <label class="flex cursor-pointer items-center gap-2.5">
          <input v-model="split" type="checkbox" class="size-[22px] flex-none accent-accent" @change="error = ''">
          <b>มีคนช่วยออก</b>
        </label>
        <template v-if="split">
          <label class="mt-2 flex items-center gap-2 rounded-xl bg-card-2 px-3.5 py-2.5">
            <span class="text-muted">คนอื่นช่วยออก ฿</span>
            <input
              v-model="sharedAmount"
              class="min-w-0 flex-1 bg-transparent text-lg font-semibold tabular-nums outline-none"
              inputmode="decimal"
              placeholder="0.00"
              @input="error = ''"
            >
          </label>
          <p class="mx-1 mt-1.5 text-[13px] text-muted">
            <template v-if="ownShare">จ่ายเอง {{ ownShare }} · </template>{{ onCredit ? 'ยอดบัตรยังนับเต็ม' : 'เงินออกจากบัญชีเต็มจำนวน' }} แต่สรุปรายจ่ายนับเฉพาะส่วนที่จ่ายเอง
          </p>
          <div class="mx-1 mt-3 mb-1.5 text-[13px] text-muted">คืนเข้าบัญชี (แบ่งได้หลายบัญชี)</div>
          <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
            <div v-for="r in refundRows" :key="r.key" class="flex items-center gap-2 py-2">
              <BankLogo :bank-id="r.bankId" :size="24" />
              <span class="min-w-0 flex-1 truncate text-sm">{{ r.label }}</span>
              <button v-if="refundLeft > 0 && !refundInputs[r.key]" type="button" class="flex-none text-[13px] text-accent" @click="fillRefund(r.key)">ใส่ที่เหลือ</button>
              <input
                v-model="refundInputs[r.key]"
                class="w-24 flex-none rounded-lg bg-card px-2 py-1 text-right tabular-nums outline-none"
                inputmode="decimal"
                placeholder="0.00"
                :aria-label="`เงินคืนเข้า ${r.label}`"
                @input="error = ''"
              >
            </div>
          </div>
          <p class="mx-1 mt-1.5 text-[13px]" :class="refundLeft < 0 ? 'font-semibold text-income' : 'text-muted'">
            <template v-if="refundLeft < 0">ได้มาเกินยอดที่ช่วยออก {{ formatMoney(-refundLeft) }} · ส่วนเกินนับเป็นรายรับ (อื่น ๆ)</template>
            <template v-else-if="refundTotal && refundLeft > 0">คืนแล้ว {{ formatMoney(refundTotal) }} · ยังไม่ระบุ {{ formatMoney(refundLeft) }}</template>
            <template v-else-if="refundTotal">คืนครบตามยอดที่ช่วยออก</template>
            <template v-else>ไม่ใส่ก็ได้ ยอดที่ใส่จะเข้าบัญชีนั้นเป็นเงินได้คืน (ไม่นับเป็นรายรับ)</template>
          </p>
        </template>
      </div>
      <div class="field">
        <span>วันที่</span>
        <DatePicker v-model="date" />
      </div>
      <label class="field mb-0">
        <span>บันทึกช่วยจำ</span>
        <input v-model="note" class="input" :placeholder="type === 'transfer' ? (toCredit ? 'เช่น จ่ายบิลเดือนนี้' : 'เช่น ค่าใช้จ่ายเดือนนี้') : 'เช่น ข้าวเที่ยง'">
      </label>
    </div>

    <p v-if="error" class="mt-3 text-center text-expense">{{ error }}</p>
    <button class="btn btn-primary btn-block mt-[18px]" type="submit">{{ type === 'transfer' ? (toCredit ? 'บันทึกการชำระบัตร' : 'บันทึกการโอน') : 'บันทึก' }}</button>
  </form>
</template>
