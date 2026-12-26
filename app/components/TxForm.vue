<script setup lang="ts">
import { cashbackIdOf } from '#shared/utils/cashback'
import { billFits, cardBill, cardFundCategory, cardPayCategory } from '#shared/utils/card'
import { CASHBACK, CATEGORIES, categoryById } from '#shared/utils/categories'
import { todayISO } from '#shared/utils/cycle'
import { formatDay, formatMoney, parseMoney } from '#shared/utils/format'
import { cardFunding, fundItemIds, fundStatementOf, incomeItemOf, withFundItems, withSavings } from '#shared/utils/funding'
import { cardReserve, isCardFund, isCardPay, isCardPayer, isCash, isCredit, isFromSavings, isSplitPocket, joinPockets, pocketsOf, resolvePocket, statementOfDate, toPocketParts, type Account, type Refund, type Transaction, type TxKind } from '#shared/utils/stats'
import { bankById } from '#shared/utils/banks'

// toAccountId: ปลายทางการโอนเริ่มต้น (เช่น กดชำระบัตรจากหน้าบัตรเครดิต), topUp: เติมเงินเข้าบัญชีจ่ายบัตร เลือกรายการที่ยังขาดไว้ให้
const props = defineProps<{ initial?: Transaction; accountId?: string; type?: TxKind; toAccountId?: string; topUp?: boolean }>()
// months: จดเป็นรายการผ่อน (เฉพาะรายจ่ายใหม่บนบัตรเครดิต), cashback: ยอด CashBack ที่ได้จากรายจ่ายนี้ (ไม่มี = ลบของเดิม)
const emit = defineEmits<{ save: [value: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt'>, months?: number, cashback?: number] }>()
const { state, funding, hasSalary, wholeTxs: netTxs } = useStore()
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
const payerId = (state.accounts as Account[]).find(isCardPayer)?.id
// ชำระบัตร: เริ่มจากบัญชีจ่ายบัตรที่ตั้งไว้ ไม่ได้ตั้งใช้บัญชีที่กันเงินไว้จ่ายบัตรมากที่สุด
function reservedFor(cardId?: string): string | undefined {
  const card = state.accounts.find((a) => a.id === cardId)
  if (!card || !isCredit(card)) return
  if (payerId) return payerId
  const cardIds = new Set(state.accounts.filter(isCredit).map((a) => a.id))
  const list = state.accounts
    .filter((a) => !isCredit(a))
    .map((a) => ({ id: a.id, kept: cardReserve(netTxs.value, new Set([a.id]), cardIds, funding.value) }))
    .sort((a, b) => b.kept - a.kept)
  return list[0]?.kept ? list[0].id : undefined
}
// โอน: เริ่มจากบัญชีรับเงินเดือน
const accountId = ref(
  props.initial?.accountId ?? props.accountId ?? reservedFor(props.toAccountId) ?? (type.value === 'transfer' ? (salaryId ?? state.accounts.find((a) => !isCredit(a) && a.id !== props.toAccountId)?.id) : undefined) ?? state.accounts[0]?.id ?? '',
)
const toAccountId = ref(props.initial?.toAccountId ?? props.toAccountId ?? '')
const pocket = ref(props.initial?.pocket ?? '')
const toPocket = ref(isSplitPocket(props.initial?.toPocket) ? '' : (props.initial?.toPocket ?? ''))
// แบ่งเงินโอนเข้าหลายกระเป๋าในรายการเดียว
const splitTo = ref(isSplitPocket(props.initial?.toPocket))
const splitInputs = ref<Record<string, string>>(
  Object.fromEntries(
    splitTo.value
      ? toPocketParts(props.initial!, state.accounts.find((a) => a.id === props.initial!.toAccountId) ?? {}).map((p) => [p.pocket, formatMoney(p.amount).replace(/,/g, '')])
      : [],
  ),
)
const date = ref(props.initial?.date ?? todayISO())
const note = ref(props.initial?.note ?? '')
const error = ref('')

// บัตรเครดิตจดได้แค่รายจ่ายกับ CashBack: โอนออกไม่ได้ แต่เป็นปลายทางได้ (ชำระบัตร)
const cashAccounts = computed(() => state.accounts.filter((a) => !isCredit(a)))
const accountOptions = computed(() => (type.value === 'transfer' ? cashAccounts.value : state.accounts))
const onCredit = computed(() => isCredit(state.accounts.find((a) => a.id === accountId.value) ?? { bankId: '' }))

// แท็บประเภทรายการ (โอนได้เมื่อมีบัญชีปลายทาง) บัตรเครดิตไม่มีแท็บ ใส่ CashBack ในช่องติ๊กแทน
const COLORS: Record<TxKind, string> = { expense: 'text-expense', income: 'text-income', transfer: 'text-accent' }
const tabs = computed(() =>
  [
    { type: 'expense' as const, label: 'รายจ่าย' },
    { type: 'income' as const, label: 'รายรับ' },
    { type: 'transfer' as const, label: 'โอน' },
  ].filter((t) => t.type !== 'transfer' || (cashAccounts.value.length > 0 && state.accounts.length > 1)),
)
// CashBack ที่ได้จากรายจ่ายบนบัตร (เก็บเป็นรายรับแยกรายการที่ผูกกัน)
const linkedCashback = props.initial && state.transactions.find((t) => t.id === cashbackIdOf(props.initial!.id))
const cashback = ref(!!linkedCashback)
const cashbackAmount = ref(linkedCashback ? formatMoney(linkedCashback.amount).replace(/,/g, '') : '')
const canCashback = computed(() => onCredit.value && type.value === 'expense')
// จดใหม่ในแท็บรายรับแล้วเลือกบัตรเครดิต: เป็นรายจ่าย (บัตรไม่มีแท็บให้สลับกลับ)
watch(onCredit, (on) => {
  if (on && !props.initial && type.value === 'income') type.value = 'expense'
})

const targets = computed(() => state.accounts.filter((a) => a.id !== accountId.value || pocketsOf(a).length > 0))
const accountPockets = computed(() => pocketsOf(state.accounts.find((a) => a.id === accountId.value)))
const toPockets = computed(() => (type.value === 'transfer' ? pocketsOf(state.accounts.find((a) => a.id === toAccountId.value)) : []))
const canSplitTo = computed(() => toPockets.value.length > 0 && !pocketMove.value)
const splitParts = computed(() => toPockets.value.map((p) => ({ pocket: p.id, amount: parseMoney(splitInputs.value[p.id] ?? '') ?? 0 })).filter((p) => p.amount > 0))
const splitSum = computed(() => splitParts.value.reduce((s, p) => s + p.amount, 0))
const splitLeft = computed(() => (parseMoney(amount.value) ?? 0) - splitSum.value)
function fillSplit(id: string) {
  const left = splitLeft.value + (parseMoney(splitInputs.value[id] ?? '') ?? 0)
  if (left > 0) splitInputs.value[id] = formatMoney(left).replace(/,/g, '')
  error.value = ''
}
const pocketMove = computed(() => type.value === 'transfer' && toAccountId.value === accountId.value)
const toCredit = computed(() => isCredit(state.accounts.find((a) => a.id === toAccountId.value) ?? { bankId: '' }))
// ชำระบัตร: บิลที่จ่าย (แก้รายการเดิมที่จ่ายบัตรใบเดิมคงบิลเดิมไว้ ถ้าวันที่ยังตรงกับบิลนั้น)
const keepPayCategory = computed(() => !!props.initial && isCardPay(props.initial) && props.initial.toAccountId === toAccountId.value && billFits(props.initial.category, date.value))
const payCategory = computed(() => {
  if (!toCredit.value) return ''
  if (keepPayCategory.value) return props.initial!.category
  const card = state.accounts.find((a) => a.id === toAccountId.value)!
  return cardPayCategory(card, state.transactions, date.value)
})
const payStatement = computed(() => payCategory.value.split('@')[1])
// กดชำระบัตร: เติมยอดบิลที่ค้างให้ (แก้เองได้ เปลี่ยนบัตรแล้วเติมใหม่เฉพาะเมื่อยังไม่ได้แก้)
let autoAmount = ''
watch(
  toAccountId,
  (id) => {
    if (props.initial || !props.toAccountId || amount.value !== autoAmount) return
    const card = toCredit.value ? state.accounts.find((a) => a.id === id) : undefined
    const due = card ? cardBill(card, netTxs.value, todayISO()).due : 0
    amount.value = autoAmount = due ? formatMoney(due).replace(/,/g, '') : ''
  },
  { immediate: true },
)
// โอนเพื่อเอาไปจ่ายบัตร (เช่น บัญชีเงินเดือน → บัญชีรอง): นับรอบเดียวกับบิล ไม่ใช่รอบที่โอน
const creditAccounts = computed(() => state.accounts.filter(isCredit))
const forCard = ref(!!props.initial && isCardFund(props.initial))
// จดใหม่: โอนเข้าบัญชีจ่ายบัตร = โอนไปจ่ายบัตร และติ๊กโอนไปจ่ายบัตร = เข้าบัญชีจ่ายบัตร (เปลี่ยนเองได้)
let autoCard = false
watch(
  toAccountId,
  (id, old) => {
    if (props.initial || !payerId || type.value !== 'transfer') return
    if (id === payerId && accountId.value !== payerId && !forCard.value) forCard.value = autoCard = true
    else if (old === payerId && id !== payerId && autoCard) forCard.value = autoCard = false
  },
  { immediate: true },
)
function pickPayer() {
  autoCard = false
  if (forCard.value && !props.initial && payerId && accountId.value !== payerId) toAccountId.value = payerId
}
// เลือกบัตรเป็นปลายทางเอง: จ่ายจากบัญชีจ่ายบัตร (ถ้ายังไม่ได้เปลี่ยนบัญชีต้นทาง)
const startAccount = accountId.value
watch(toCredit, (on) => {
  if (props.initial || props.accountId || !payerId) return
  if (on && accountId.value === startAccount) accountId.value = payerId
  else if (!on && accountId.value === payerId && toAccountId.value !== startAccount) accountId.value = startAccount
})
const fundCategory = computed(() =>
  props.initial && isCardFund(props.initial) && billFits(props.initial.category, date.value) ? props.initial.category : cardFundCategory(creditAccounts.value, state.transactions, date.value),
)
const fundStatement = computed(() => fundStatementOf(fundCategory.value))
// เลือกรายการบนบัตรที่โอนก้อนนี้จ่าย (ไม่เลือกก็ได้) ยอดที่เหลือไม่นับโอนก้อนที่กำลังแก้
const fundPicked = ref<string[]>(props.initial && isCardFund(props.initial) ? fundItemIds(props.initial.category) : [])
// สถานะกันเงินโดยไม่นับรายการที่กำลังแก้
const otherTxs = computed(() => (props.initial ? netTxs.value.filter((t) => t.id !== props.initial!.id) : netTxs.value))
const otherFunding = computed(() => (props.initial ? cardFunding(otherTxs.value, state.accounts as Account[]) : funding.value))
const fundList = computed(() => {
  if (type.value !== 'transfer' || !forCard.value) return []
  const mine = new Map((props.initial ? funding.value.byFund.get(props.initial.id) : undefined)?.map((p) => [p.item.tx.id, p.amount]))
  return [...otherFunding.value.items.values()]
    .filter((i) => i.need > 0 && statementOfDate(i.tx.date) === fundStatement.value)
    .map((i) => ({
      id: i.tx.id,
      name: i.tx.note || categoryById('expense', i.tx.category).name,
      card: state.accounts.find((a) => a.id === i.tx.accountId)?.name ?? '',
      date: i.tx.date,
      // เงินที่กันไว้ในบัญชีต้นทางอยู่แล้ว (เช่น ขายของเก่าได้มา) โอนต่อไปบัญชีจ่ายบัตรได้
      left: Math.max(i.need - i.funded + (i.held.get(accountId.value) ?? 0), mine.get(i.tx.id) ?? 0),
    }))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
})
const fundChosen = computed(() => fundList.value.filter((i) => fundPicked.value.includes(i.id)))
const fundSum = computed(() => fundChosen.value.reduce((s, i) => s + i.left, 0))
const fundDiff = computed(() => (parseMoney(amount.value) ?? 0) - fundSum.value)
function toggleFund(id: string) {
  fundPicked.value = fundPicked.value.includes(id) ? fundPicked.value.filter((x) => x !== id) : [...fundPicked.value, id]
  // จดใหม่: เติมยอดโอนให้ตามที่เลือก (แก้เองทีหลังได้) แก้รายการเดิม: ไม่แตะยอดที่จดไว้
  if (!props.initial) amount.value = fundSum.value ? formatMoney(fundSum.value).replace(/,/g, '') : ''
  error.value = ''
}

// เติมเงินเข้าบัญชีจ่ายบัตร: เลือกทุกรายการที่ยังขาด และใส่ยอดให้ (เปลี่ยนบัญชีต้นทางแล้วคิดใหม่ ถ้ายังไม่ได้แก้เอง)
if (props.topUp && !props.initial) {
  forCard.value = true
  let filled = ''
  let picked = ''
  watch(
    accountId,
    () => {
      if (amount.value !== filled || fundPicked.value.join() !== picked) return
      fundPicked.value = fundList.value.filter((i) => i.left > 0).map((i) => i.id)
      picked = fundPicked.value.join()
      amount.value = filled = fundSum.value ? formatMoney(fundSum.value).replace(/,/g, '') : ''
    },
    { immediate: true },
  )
}

// โอนออกจากบัญชีเงินเดือนไปซื้อของ: หักจากเงินเดิม ไม่เป็นรายจ่ายของรอบ
const savings = ref(!!props.initial && isFromSavings(props.initial))
const canSavings = computed(() => type.value === 'transfer' && !pocketMove.value && !toCredit.value && !!state.accounts.find((a) => a.id === accountId.value)?.salary)

// รายรับที่เอาไปจ่ายของบนบัตร เช่น ขายของเก่าไปซื้อของใหม่ ('' = ไม่ได้เอาไปจ่าย)
const incomeItem = ref(props.initial ? incomeItemOf(props.initial) : '')
const incomeForCard = ref(!!incomeItem.value)
const incomeItems = computed(() => {
  const account = state.accounts.find((a) => a.id === accountId.value)
  if (type.value !== 'income' || !account || isCredit(account) || isCash(account)) return []
  const statement = fundStatementOf(cardFundCategory(creditAccounts.value as Account[], state.transactions as Transaction[], date.value))
  return [...otherFunding.value.items.values()]
    .filter((i) => i.need > 0 && (statementOfDate(i.tx.date) === statement || i.tx.id === incomeItem.value))
    .sort((a, b) => (a.tx.date < b.tx.date ? 1 : a.tx.date > b.tx.date ? -1 : b.tx.createdAt - a.tx.createdAt))
    .map((i) => ({ id: i.tx.id, need: i.need, name: `${i.tx.note || categoryById('expense', i.tx.category).name} · ${formatMoney(i.need)}` }))
})
const incomePicked = computed(() => (incomeForCard.value ? incomeItems.value.find((i) => i.id === incomeItem.value) : undefined))
// ลองนับรายรับก้อนนี้เข้าไป แล้วดูว่าของชิ้นนั้นยังขาดอีกเท่าไร
const incomeLeft = computed(() => {
  const v = parseMoney(amount.value)
  if (!v || !incomePicked.value) return null
  const draft: Transaction = {
    id: 'draft', createdAt: 0, updatedAt: 0, ...props.initial, type: 'income', amount: v, category: category.value, note: '', date: date.value,
    accountId: accountId.value, refunds: [{ accountId: accountId.value, amount: v, forItem: incomePicked.value.id }],
  }
  const f = cardFunding([...otherTxs.value, draft], state.accounts as Account[])
  const item = f.items.get(incomePicked.value.id)!
  return { used: f.income.get(draft.id)?.amount ?? 0, left: item.need - item.funded }
})
watch(incomeForCard, (on) => {
  if (on && !incomeItems.value.some((i) => i.id === incomeItem.value)) incomeItem.value = incomeItems.value[0]?.id ?? ''
})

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
// เงินคืนของรายการบนบัตรที่ไม่ได้ไว้จ่ายบัตร (ปกติติ๊กไว้ให้)
const refundNotForCard = ref(new Set((props.initial?.refunds ?? []).filter((r) => r.forCard === false).map((r) => refundKey(r.accountId, r.pocket))))
// เงินคืนไว้จ่ายของรายการไหน ('' = รายการนี้) เลือกได้เฉพาะรายการในบิลเดียวกัน
const refundItem = ref<Record<string, string>>(
  Object.fromEntries((props.initial?.refunds ?? []).filter((r) => r.forItem).map((r) => [refundKey(r.accountId, r.pocket), r.forItem!])),
)
const refundItems = computed(() =>
  onCredit.value
    ? [...funding.value.items.values()]
        .filter((i) => i.tx.id !== props.initial?.id && statementOfDate(i.tx.date) === statementOfDate(date.value))
        .map((i) => ({ id: i.tx.id, name: `${i.tx.note || categoryById('expense', i.tx.category).name} · ${formatMoney(i.tx.amount)}` }))
    : [],
)
function toggleForCard(key: string) {
  const next = new Set(refundNotForCard.value)
  if (!next.delete(key)) next.add(key)
  refundNotForCard.value = next
}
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
// คืนเข้าเงินสดอย่างเดียว: ส่วนเกินเป็นเงินได้คืน ไม่ใช่รายรับ
const cashOnly = computed(() => refundRows.value.every((r) => isCash(r) || !parseMoney(refundInputs.value[r.key] ?? '')))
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
  let back: number | undefined
  if (canCashback.value && cashback.value) {
    back = parseMoney(cashbackAmount.value) ?? undefined
    if (!back) return (error.value = 'ใส่ยอด CashBack')
  }
  // เว้นยอดรายจ่ายว่าง = จดเฉพาะ CashBack (เช่น ได้ตอนสรุปยอด)
  if (back && !props.initial && !amount.value.trim() && !installment.value && !split.value) {
    return emit('save', { type: 'income', amount: back, category: CASHBACK, accountId: accountId.value, date: date.value, note: note.value.trim() })
  }
  const splitting = canSplitTo.value && splitTo.value
  // แบ่งกระเป๋าโดยไม่ใส่ยอดรวม: ใช้ผลรวมที่แบ่ง
  if (splitting && !amount.value.trim() && splitSum.value) amount.value = formatMoney(splitSum.value).replace(/,/g, '')
  const value = parseMoney(amount.value)
  if (!value) return (error.value = 'ใส่จำนวนเงิน')
  if (!accountId.value) return (error.value = 'เลือกบัญชี')
  if (type.value === 'transfer') {
    if (!toAccountId.value || !targets.value.some((a) => a.id === toAccountId.value)) return (error.value = 'เลือกบัญชีปลายทาง')
    if (pocketMove.value && toPocket.value === pocket.value) return (error.value = 'เลือกกระเป๋าปลายทางให้ต่างจากต้นทาง')
    if (splitting && splitLeft.value) return (error.value = `แบ่งเข้ากระเป๋า${splitLeft.value > 0 ? 'ขาด' : 'เกิน'} ${formatMoney(Math.abs(splitLeft.value))}`)
    const base = pocketMove.value ? 'transfer' : toCredit.value ? payCategory.value : forCard.value && creditAccounts.value.length ? withFundItems(fundCategory.value, fundChosen.value.map((i) => i.id)) : 'transfer'
    const category = canSavings.value ? withSavings(base, savings.value) : base
    return emit('save', {
      type: 'transfer', amount: value, category, accountId: accountId.value, toAccountId: toAccountId.value,
      date: date.value, note: note.value.trim(), shared: undefined, refunds: undefined,
      pocket: accountPockets.value.length ? pocket.value : undefined,
      toPocket: !toPockets.value.length ? undefined : splitting ? (splitParts.value.length > 1 ? joinPockets(splitParts.value) : splitParts.value[0]!.pocket) : toPocket.value,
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
      if (v > 0) {
        const r2: Refund = r.pocket ? { accountId: r.accountId, pocket: r.pocket, amount: v } : { accountId: r.accountId, amount: v }
        if (onCredit.value && !isCash(r) && refundNotForCard.value.has(r.key)) r2.forCard = false
        else if (onCredit.value && !isCash(r) && refundItems.value.some((i) => i.id === refundItem.value[r.key])) r2.forItem = refundItem.value[r.key]
        refunds.push(r2)
      }
    }
  }
  if (incomePicked.value) {
    refunds.push({ accountId: accountId.value, ...(accountPockets.value.length ? { pocket: pocket.value } : {}), amount: value, forItem: incomePicked.value.id })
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
    back,
  )
}
</script>

<template>
  <form @submit.prevent="submit">
    <div v-if="!onCredit || type === 'transfer'" class="mb-3 grid auto-cols-fr grid-flow-col rounded-[14px] bg-card-2 p-1">
      <button
        v-for="t in tabs"
        :key="t.type"
        type="button"
        class="rounded-[10px] p-2.5 font-semibold"
        :class="type === t.type ? `bg-card shadow-card ${COLORS[t.type]}` : 'text-muted'"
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
        :class="COLORS[type]"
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
        <div v-if="toPockets.length && !(canSplitTo && splitTo)" class="mt-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="กระเป๋าปลายทาง">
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
        <div v-if="canSplitTo" class="mt-2.5">
          <label class="flex cursor-pointer items-center gap-2.5">
            <input v-model="splitTo" type="checkbox" class="size-[22px] flex-none accent-accent" @change="error = ''">
            <b>แบ่งเข้าหลายกระเป๋า</b>
          </label>
          <template v-if="splitTo">
            <div class="mt-2 divide-y divide-line rounded-xl bg-card-2 px-3">
              <div v-for="p in toPockets" :key="p.id" class="flex items-center gap-2 py-2">
                <span class="min-w-0 flex-1 truncate text-sm">👛 {{ p.name }}</span>
                <button v-if="splitLeft > 0 && !splitInputs[p.id]" type="button" class="flex-none text-[13px] text-accent" @click="fillSplit(p.id)">ใส่ที่เหลือ</button>
                <input
                  v-model="splitInputs[p.id]"
                  class="w-24 flex-none rounded-lg bg-card px-2 py-1 text-right tabular-nums outline-none"
                  inputmode="decimal"
                  placeholder="0.00"
                  :aria-label="`แบ่งเข้า ${p.name}`"
                  @input="error = ''"
                >
              </div>
            </div>
            <p v-if="amount.trim() && splitLeft" class="mx-1 mt-1.5 text-[13px] tabular-nums" :class="splitLeft > 0 ? 'text-muted' : 'text-expense'">
              {{ splitLeft > 0 ? 'ยังไม่แบ่ง' : 'แบ่งเกิน' }} {{ formatMoney(Math.abs(splitLeft)) }}
            </p>
          </template>
        </div>
        <p v-if="pocketMove" class="mx-1 mt-1.5 text-[13px] text-muted">ย้ายเงินระหว่างกระเป๋าในบัญชีเดียวกัน ยอดบัญชีไม่เปลี่ยน ไม่นับเป็นรายรับหรือรายจ่าย</p>
        <p v-else-if="toCredit" class="mx-1 mt-1.5 text-[13px] text-muted">
          💳 ชำระบิลสรุปยอด {{ payStatement ? formatDay(payStatement) : '' }} · นับเป็นรายจ่ายรอบเดียวกับที่รูดบัตร ไม่นับในรอบที่จ่าย
        </p>
        <template v-if="canSavings">
          <label class="mt-2.5 flex cursor-pointer items-center gap-2.5">
            <input v-model="savings" type="checkbox" class="size-[22px] flex-none accent-accent">
            <b>ซื้อของ (หักจากเงินเดิม)</b>
          </label>
          <p v-if="savings" class="mx-1 mt-1.5 text-[13px] text-muted">แยกจากรายจ่ายของรอบนี้ ไม่เอาไปหักกับเงินที่ได้มา ยอดคงเหลือของบัญชีลดตามปกติ</p>
        </template>
        <template v-if="creditAccounts.length && !pocketMove && !toCredit">
          <label class="mt-2.5 flex cursor-pointer items-center gap-2.5">
            <input v-model="forCard" type="checkbox" class="size-[22px] flex-none accent-accent" @change="pickPayer">
            <b>โอนไปจ่ายบัตรเครดิต</b>
          </label>
          <p v-if="forCard" class="mx-1 mt-1.5 text-[13px] text-muted">
            นับเป็นรอบเดียวกับบิลสรุปยอด {{ fundStatement ? formatDay(fundStatement) : '' }} (รอบที่รูดบัตร) ไม่นับในรอบที่โอน
          </p>
          <div v-if="forCard && fundList.length" class="mt-2.5">
            <div class="mx-1 mb-1.5 text-[13px] text-muted">จ่ายของรายการไหน (ไม่เลือกก็ได้)</div>
            <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
              <label
                v-for="i in fundList"
                :key="i.id"
                class="flex items-center gap-2.5 py-2"
                :class="i.left > 0 || fundPicked.includes(i.id) ? 'cursor-pointer' : 'opacity-60'"
              >
                <input
                  type="checkbox"
                  class="size-5 flex-none accent-accent"
                  :checked="fundPicked.includes(i.id)"
                  :disabled="i.left <= 0 && !fundPicked.includes(i.id)"
                  @change="toggleFund(i.id)"
                >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm">{{ i.name }}</span>
                  <span class="block truncate text-xs text-muted">{{ formatDay(i.date) }} · {{ i.card }}</span>
                </span>
                <span v-if="i.left > 0" class="flex-none text-sm tabular-nums">{{ formatMoney(i.left) }}</span>
                <span v-else class="flex-none text-xs font-semibold text-income">✓ กันเงินแล้ว</span>
              </label>
            </div>
            <div v-if="fundChosen.length" class="mx-1 mt-1.5 flex flex-wrap justify-between gap-x-3 text-[13px] tabular-nums">
              <span class="text-muted">รวมที่เลือก <b class="text-ink">{{ formatMoney(fundSum) }}</b></span>
              <span v-if="fundDiff" class="text-accent">ยอดโอน{{ fundDiff > 0 ? 'เกิน' : 'ขาด' }} {{ formatMoney(Math.abs(fundDiff)) }}</span>
            </div>
          </div>
        </template>
      </div>
      <div v-if="incomeItems.length" class="field">
        <label class="flex cursor-pointer items-center gap-2.5">
          <input v-model="incomeForCard" type="checkbox" class="size-[22px] flex-none accent-accent">
          <b>เอาไปจ่ายของที่รูดบัตร</b>
        </label>
        <template v-if="incomeForCard">
          <select v-model="incomeItem" class="mt-2 w-full rounded-xl bg-card-2 px-3.5 py-2.5 outline-none" aria-label="จ่ายของรายการไหน">
            <option v-for="i in incomeItems" :key="i.id" :value="i.id">{{ i.name }}</option>
          </select>
          <p v-if="incomePicked && incomeLeft" class="mx-1 mt-1.5 text-[13px] tabular-nums text-muted">
            ราคา {{ formatMoney(incomePicked.need) }} · ใช้เงินก้อนนี้ {{ formatMoney(incomeLeft.used) }} ·
            <b v-if="incomeLeft.left" class="text-accent">ต้องโอนเพิ่มอีก {{ formatMoney(incomeLeft.left) }}</b><b v-else class="text-income">✓ กันเงินครบแล้ว</b>
          </p>
          <p v-else class="mx-1 mt-1.5 text-[13px] text-muted">เช่น ขายของเก่าแล้วเอาเงินไปซื้อของใหม่ ยังนับเป็นรายรับตามเดิม</p>
        </template>
      </div>
      <div v-if="canCashback" class="field">
        <label class="flex cursor-pointer items-center gap-2.5">
          <input v-model="cashback" type="checkbox" class="size-[22px] flex-none accent-accent" @change="error = ''">
          <b>CashBack</b>
        </label>
        <template v-if="cashback">
          <label class="mt-2 flex items-center gap-2 rounded-xl bg-card-2 px-3.5 py-2.5">
            <span class="text-muted">ได้ CashBack ฿</span>
            <input
              v-model="cashbackAmount"
              class="min-w-0 flex-1 bg-transparent text-lg font-semibold text-income tabular-nums outline-none"
              inputmode="decimal"
              placeholder="0.00"
              @input="error = ''"
            >
          </label>
          <p v-if="!initial" class="mx-1 mt-1.5 text-[13px] text-muted">ถ้าจดเฉพาะ CashBack ให้เว้นยอดรายจ่ายด้านบนว่างไว้</p>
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
            <div v-for="r in refundRows" :key="r.key" class="py-2">
              <div class="flex items-center gap-2">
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
              <label v-if="onCredit && !isCash(r) && refundInputs[r.key]?.trim()" class="mt-1.5 flex cursor-pointer items-center gap-2 pl-8 text-[13px]">
                <input type="checkbox" class="size-[18px] flex-none accent-accent" :checked="!refundNotForCard.has(r.key)" @change="toggleForCard(r.key)">
                โอนไปจ่ายบัตรเครดิต
              </label>
              <label v-if="onCredit && !isCash(r) && refundInputs[r.key]?.trim() && !refundNotForCard.has(r.key)" class="mt-1.5 flex items-center gap-2 pl-8 text-[13px]">
                <span class="flex-none text-muted">จ่ายของ</span>
                <select
                  class="min-w-0 flex-1 rounded-lg bg-card px-2 py-1 outline-none"
                  :value="refundItem[r.key] ?? ''"
                  @change="refundItem[r.key] = ($event.target as HTMLSelectElement).value"
                >
                  <option value="">{{ note.trim() || 'รายการนี้' }}</option>
                  <option v-for="i in refundItems" :key="i.id" :value="i.id">{{ i.name }}</option>
                </select>
              </label>
            </div>
          </div>
          <p class="mx-1 mt-1.5 text-[13px]" :class="refundLeft < 0 ? 'font-semibold text-income' : 'text-muted'">
            <template v-if="refundLeft < 0">ได้มาเกินยอดที่ช่วยออก {{ formatMoney(-refundLeft) }} · {{ cashOnly ? 'นับเป็นเงินได้คืนทั้งหมด ไม่นับเป็นรายรับ' : 'ส่วนเกินที่เข้าบัญชีธนาคารนับเป็นรายรับ (อื่น ๆ)' }}</template>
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
