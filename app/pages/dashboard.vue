<script setup lang="ts">
// ภาพรวมในรอบที่เลือก สรุปบัญชีและบัตรเครดิตไว้หน้าเดียว
// บัญชี: ไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นรายรับหมวดเงินเดือน)
// บัตรเครดิต: ยอดใช้ไปและ CashBack ของบัตรทุกใบ ส่วนที่จ่ายเองนับในรายจ่ายรวมด้วย
import { bankById } from '#shared/utils/banks'
import { cardBill } from '#shared/utils/card'
import { nettedCashback } from '#shared/utils/cashback'
import { cycleOf, shiftCycle, todayISO } from '#shared/utils/cycle'
import { formatDay } from '#shared/utils/format'
import { CARD_PAY, CARRY, categoryById, type TxType } from '#shared/utils/categories'
import { activePlans } from '#shared/utils/installment'
import { accountRest, cardDebt, cardOwnSpend, cardPayCover, cardReserve, carryTransfers, groupCategoryOf, ignoreCashShare, inCycle, inOverview, isCash, isCredit, overview, ownAmount, restParts, sharedPending, totalSpend, type Account, type CycleSummary, type Transaction } from '#shared/utils/stats'

const { state, netTxs, cycleSettings } = useStore()

const cycleKey = ref(cycleOf(todayISO(), cycleSettings.value).key)
const cycle = computed(() => shiftCycle(cycleKey.value, 0, cycleSettings.value))
const salaryIds = computed(() => new Set(state.accounts.filter((a) => a.salary).map((a) => a.id)))

const bankAccounts = computed(() => state.accounts.filter(inOverview))
const creditAccounts = computed(() => state.accounts.filter(isCredit))
const cover = computed(() => cardPayCover(netTxs.value))
const bank = computed(() => overview(bankAccounts.value, netTxs.value, cycle.value, salaryIds.value))
// ฝั่งบัตรไม่นับช่วยออกที่ได้คืนเป็นเงินสด
const cardTxs = computed(() => {
  const ids = (list: Account[]) => new Set(list.map((a) => a.id))
  return ignoreCashShare(netTxs.value, ids(creditAccounts.value), ids(state.accounts.filter(isCash)))
})
const credit = computed(() => overview(creditAccounts.value, cardTxs.value, cycle.value, salaryIds.value))

// แตะบัตรเพื่อขยายดูรายการในรอบนี้ (ดูอย่างเดียว) ใหม่สุดก่อน
const openCards = ref(new Set<string>())
function toggleCard(id: string) {
  const next = new Set(openCards.value)
  if (!next.delete(id)) next.add(id)
  openCards.value = next
}
const cardItems = (id: string) =>
  inCycle(netTxs.value, cycle.value)
    .filter((t) => t.accountId === id && t.type !== 'transfer')
    .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
// ค้างชำระสะสมถึงวันนี้ (ไม่ขึ้นกับรอบที่เลือก)
const debtOf = (id: string) => {
  const card = state.accounts.find((a) => a.id === id)
  return card ? cardDebt(card, netTxs.value, todayISO()) : 0
}
// บิลที่สรุปแล้วและยังไม่จ่าย (ตั้งแต่วันที่ 26)
const dueOf = (id: string) => {
  const card = state.accounts.find((a) => a.id === id)
  return card ? cardBill(card, netTxs.value, todayISO()).due : 0
}
const anyDue = computed(() => creditAccounts.value.some((a) => dueOf(a.id) > 0))
const splitOf = (ids: ReadonlySet<string>) => {
  let spent = 0
  let shared = 0
  for (const t of inCycle(cardTxs.value, cycle.value)) {
    if (t.type !== 'expense' || !ids.has(t.accountId)) continue
    spent += t.amount
    shared += t.amount - ownAmount(t)
  }
  return { spent, shared, own: spent - shared }
}
// CashBack ทั้งหมดของบัตร: ที่จดเดี่ยว + ที่หักในรายการแล้ว
const nettedOf = (ids: ReadonlySet<string>) => nettedCashback(inCycle(netTxs.value, cycle.value), ids)
const cardSplit = (id: string) => splitOf(new Set([id]))
const totalDebt = computed(() => creditAccounts.value.reduce((s, a) => s + Math.max(0, debtOf(a.id)), 0))
// รายการผ่อนที่ยังมีงวดเหลือ (นับจากวันนี้ ไม่ขึ้นกับรอบที่เลือก)
const plansOf = (id: string) => activePlans(netTxs.value, id, todayISO())
// รายการในหมวดที่แตะขยาย: นับแบบเดียวกับยอดรวม (groupCategoryOf)
const itemsIn = (accounts: Account[], txs: Transaction[]) => (type: TxType, category: string) => {
  const ids = new Set(accounts.map((a) => a.id))
  return inCycle(txs, cycle.value).filter((t) => {
    const c = groupCategoryOf(t, ids, salaryIds.value)
    return c?.type === type && c.category === category
  })
}
const bankIds = computed(() => new Set(bankAccounts.value.map((a) => a.id)))
const creditIds = computed(() => new Set(creditAccounts.value.map((a) => a.id)))
const bankItems = computed(() => itemsIn(bankAccounts.value, netTxs.value))
const cardCategoryItems = computed(() => itemsIn(creditAccounts.value, cardTxs.value))
const creditSplit = computed(() => splitOf(creditIds.value))
// ช่วยออกที่ยังไม่ได้คืน ต้องออกเงินจ่ายบัตรแทนไปก่อน
const advance = computed(() => sharedPending(inCycle(cardTxs.value, cycle.value), creditIds.value))
// รายจ่ายรวมนับบัตรทันทีที่รูด หมวดชำระบัตรจึงไม่อยู่ในแยกตามหมวด (กันนับซ้ำ)
const spend = computed(() => totalSpend(bank.value.total, cardOwnSpend(inCycle(cardTxs.value, cycle.value), creditIds.value)))
// ยอดเงินรวมไม่รวมเงินที่กันไว้จ่ายบัตรแล้ว ณ สิ้นรอบ
const reserve = computed(() => cardReserve(netTxs.value.filter((t) => t.date <= cycle.value.end), bankIds.value, creditIds.value))
// รายรับรวมนับเงินเหลือจากเดือนที่แล้วด้วย (ที่โอนมาใช้รอบนี้ และที่อยู่ในบัญชีเดิม) แยกเป็นก้อนของตัวเองในรายรับแยกตามหมวด
const carried = computed(() => bankAccounts.value.flatMap((a) => carryTransfers(a, state.accounts as Account[], netTxs.value, cycle.value, salaryIds.value)))
const lastOf = (id: string) => carried.value.reduce((s, x) => (x.tx.toAccountId === id ? s + x.amount : s), 0)
const rests = computed(() => new Map(bank.value.rows.map((r) => [r.account.id, accountRest(r.account, netTxs.value, cycle.value, salaryIds.value, r.summary)])))
const carry = computed(() => carried.value.reduce((s, x) => s + x.amount, 0) + [...rests.value.values()].reduce((s, r) => s + r.remain + r.bill, 0))
const incomeExtra = (category: string) =>
  category === CARRY ? bank.value.rows.flatMap((r) => restParts(rests.value.get(r.account.id)!).map((x) => ({ ...x, label: `${r.account.name || bankById(r.account.bankId).name} · ${x.label}` }))) : []
const incomeItems = computed(() => (type: TxType, category: string) => (category === CARRY ? carried.value.map((x) => x.tx) : bankItems.value(type, category)))
const incomeAmount = (t: Transaction, category: string) => (category === CARRY ? carried.value.find((x) => x.tx.id === t.id)?.amount : undefined)
const bankByCategory = computed(() => {
  const list = bank.value.total.byCategory.filter((c) => c.category !== CARD_PAY)
  if (carry.value > 0) list.push({ type: 'income', category: CARRY, amount: carry.value })
  return { ...bank.value.total, byCategory: list.sort((a, b) => b.amount - a.amount) }
})
// รายจ่ายแยกตามหมวด: รวมบัญชีกับบัตร หรือกดดูทีละฝั่ง ยอดหลังหัวข้อหัก CashBack แล้ว (ตรงกับรายจ่ายรวม)
const SPEND_VIEWS = [{ id: 'all', name: 'รวม' }, { id: 'bank', name: '🏦 บัญชี' }, { id: 'card', name: '💳 บัตรเครดิต' }] as const
const spendView = ref<(typeof SPEND_VIEWS)[number]['id']>('all')
const spendShown = computed(() => ({ all: spend.value.total, bank: spend.value.bank, card: spend.value.card })[spendView.value])
const spendSummary = computed<CycleSummary>(() => {
  if (spendView.value === 'bank') return bankByCategory.value
  if (spendView.value === 'card') return credit.value.total
  const cats = new Map<string, CycleSummary['byCategory'][number]>()
  for (const c of [...bankByCategory.value.byCategory, ...credit.value.total.byCategory]) {
    if (c.type === 'expense') cats.set(c.category, { ...c, amount: (cats.get(c.category)?.amount ?? 0) + c.amount })
  }
  return { ...bank.value.total, byCategory: [...cats.values()].sort((a, b) => b.amount - a.amount) }
})
const spendItems = (type: TxType, category: string) => [
  ...(spendView.value === 'card' ? [] : bankItems.value(type, category)),
  ...(spendView.value === 'bank' ? [] : cardCategoryItems.value(type, category)),
]
// ยอดรวมของหมวดที่แสดง (ไว้หลังหัวข้อ)
const sumOf = (s: CycleSummary, type: TxType) => s.byCategory.reduce((sum, c) => (c.type === type ? sum + c.amount : sum), 0)
</script>

<template>
  <main class="page page-wide">
    <TopBar title="ภาพรวม" back="/" />

    <!-- มือถือ: ยอดรวม → แต่ละบัญชี/บัตร → แยกตามหมวด / จอกว้าง: ยอดรวมกับหมวดซ้าย แต่ละบัญชี/บัตรขวา -->
    <div class="lg:grid lg:grid-cols-[400px_1fr] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-8">
      <div class="lg:col-start-1 lg:row-start-1">
        <CycleNav v-model="cycleKey" />

        <section class="card rise mt-2.5" style="--i: 1">
          <div class="text-[13px] text-muted">🏦 ยอดเงินรวม ณ สิ้นรอบ</div>
          <div class="text-[28px] leading-[1.2] font-bold tabular-nums">฿<CountUp :value="bank.total.closing - reserve" /></div>
          <div v-if="reserve" class="text-xs tabular-nums text-muted">ไม่รวมเงินกันไว้จ่ายบัตร <CountUp :value="reserve" /></div>
          <div class="mt-3 grid grid-cols-2 gap-2.5">
            <div class="rounded-[14px] bg-income-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">รายรับรวม</div>
              <div class="text-xl font-bold tabular-nums text-income"><CountUp :value="carry + bank.total.income" /></div>
              <div v-if="carry" class="text-xs tabular-nums text-muted">
                <div>จากเดือนที่แล้ว <CountUp :value="carry" /></div>
                <div>รับรอบนี้ <CountUp :value="bank.total.income" /></div>
              </div>
            </div>
            <div class="rounded-[14px] bg-expense-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">รายจ่ายรวม</div>
              <div class="text-xl font-bold tabular-nums text-expense"><CountUp :value="spend.total" /></div>
              <div v-if="creditAccounts.length" class="text-xs tabular-nums text-muted">
                <div>บัญชี <CountUp :value="spend.bank" /></div>
                <div>บัตร <CountUp :value="spend.card" /></div>
              </div>
            </div>
          </div>
          <div v-if="bank.total.refunded" class="pop mt-2.5 flex justify-between rounded-[14px] bg-share-soft px-3 py-2 text-sm">
            <span class="font-semibold text-share">🤝 ได้คืนจากคนช่วยออก</span>
            <b class="text-share"><CountUp :value="bank.total.refunded" /></b>
          </div>
          <p class="mt-2 text-xs text-muted">ยอดเงินไม่รวมบัญชีรับเงินเดือน เงินสด และบัตรเครดิต (เงินที่โอนมาจากบัญชีรับเงินเดือนนับเป็นรายรับ) รายรับรวมมีเงินเหลือจากเดือนที่แล้ว ไม่นับเงินที่โอนระหว่างบัญชี และเงินที่ได้คืนจากคนช่วยออกไม่นับเป็นรายรับ รายจ่ายรวมนับบัตรส่วนที่จ่ายเองทันทีที่รูด (หัก CashBack) ไม่นับซ้ำตอนชำระบัตร</p>
        </section>

        <section v-if="creditAccounts.length" class="card rise mt-2.5" style="--i: 2">
          <div class="text-[13px] text-muted">💳 บัตรเครดิต</div>
          <div class="mt-2 grid grid-cols-2 gap-2.5">
            <div class="rounded-[14px] bg-expense-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">ใช้ไปรวม</div>
              <div class="text-xl font-bold tabular-nums text-expense"><CountUp :value="creditSplit.spent" /></div>
            </div>
            <div class="rounded-[14px] bg-income-soft px-3 py-2.5">
              <div class="text-[13px] text-muted">CashBack รวม</div>
              <div class="text-xl font-bold tabular-nums text-income"><CountUp :value="credit.total.income + nettedOf(creditIds)" /></div>
              <div v-if="nettedOf(creditIds)" class="text-xs tabular-nums text-muted">หักในรายการแล้ว <CountUp :value="nettedOf(creditIds)" /></div>
            </div>
          </div>
          <!-- จ่ายเอง = ใช้ไป − ช่วยออก − CashBack -->
          <div v-if="creditSplit.shared || credit.total.income" class="pop mt-2.5 space-y-1 rounded-[14px] border-2 border-share bg-share-soft px-3 py-2.5 text-sm">
            <div v-if="creditSplit.shared" class="flex justify-between font-semibold text-share"><span>🤝 คนอื่นช่วยออก</span><span class="tabular-nums">−<CountUp :value="creditSplit.shared" /></span></div>
            <div v-if="credit.total.income" class="flex justify-between font-semibold text-income"><span>💸 หักจาก CashBack</span><span class="tabular-nums">−<CountUp :value="credit.total.income" /></span></div>
            <div class="flex justify-between"><span class="font-semibold">จ่ายเอง</span><b class="text-base tabular-nums text-expense"><CountUp :value="creditSplit.own - credit.total.income" /></b></div>
            <div v-if="advance" class="mt-2 space-y-1 border-t border-share/40 pt-2">
              <div class="flex justify-between text-share"><span>+ ช่วยออกที่ยังไม่ได้คืน (ออกแทนไปก่อน)</span><span class="tabular-nums"><CountUp :value="advance" /></span></div>
              <div class="flex justify-between"><span class="font-semibold">ต้องเตรียมเงินจ่ายบัตร</span><b class="text-base tabular-nums"><CountUp :value="creditSplit.own - credit.total.income + advance" /></b></div>
            </div>
          </div>
          <div class="mt-2.5 flex justify-between px-1 text-sm">
            <span class="text-muted">{{ anyDue ? 'ค้างชำระรวม (ถึงวันนี้)' : 'ใช้ไปรอบบิลนี้รวม' }}</span>
            <b class="tabular-nums"><CountUp :value="totalDebt" /></b>
          </div>
        </section>
      </div>

      <div class="lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <!-- บัญชีปกติ: ดูอย่างเดียว ไม่ใช่ลิงก์ (กันสับสนกับหน้าแรก) -->
        <div class="section-title lg:mt-0"><span>แต่ละบัญชี ({{ bank.rows.length }})</span><span>รวมเงินโอนเข้า-ออก</span></div>
        <div v-if="bank.rows.length" class="grid grid-cols-1 gap-2.5">
          <div v-for="(r, i) in bank.rows" :key="r.account.id" class="card rise py-3" :style="{ '--i': i + 1 }">
            <div class="flex items-center gap-3">
              <BankLogo :bank-id="r.account.bankId" />
              <div class="min-w-0 flex-1 truncate font-semibold">{{ r.account.name || bankById(r.account.bankId).name }}</div>
              <div class="flex-none text-right">
                <div class="text-[11px] text-muted">คงเหลือ</div>
                <div class="text-[17px] font-bold tabular-nums"><CountUp :value="r.summary.closing" /></div>
              </div>
            </div>
            <AccountFlow :summary="r.summary" :from-last="lastOf(r.account.id)" :rest="rests.get(r.account.id)" />
          </div>
        </div>
        <div v-else class="card text-center text-sm text-muted">ยังไม่มีบัญชีในภาพรวม</div>

        <!-- บัตรเครดิต: แตะบัตรเพื่อดูรายการที่รูดและงวดผ่อน -->
        <template v-if="creditAccounts.length">
          <div class="section-title"><span>แต่ละบัตร ({{ credit.rows.length }})</span><span>แตะเพื่อดูรายการ</span></div>
          <div class="grid grid-cols-1 gap-2.5">
            <div v-for="(r, i) in credit.rows" :key="r.account.id" class="card rise" :style="{ '--i': i + 3 }">
              <button
                type="button"
                class="flex w-full items-center gap-3 text-left"
                :aria-expanded="openCards.has(r.account.id)"
                @click="toggleCard(r.account.id)"
              >
                <BankLogo :bank-id="r.account.bankId" />
                <div class="min-w-0 flex-1">
                  <div class="truncate font-semibold">{{ r.account.name || bankById(r.account.bankId).name }}</div>
                  <div v-if="debtOf(r.account.id) > 0" class="text-[13px] tabular-nums text-muted">{{ dueOf(r.account.id) ? 'ค้างชำระ' : 'รอบบิลนี้' }} <CountUp :value="debtOf(r.account.id)" /></div>
                  <div v-if="r.summary.income + nettedOf(new Set([r.account.id]))" class="pop mt-1 w-fit rounded-full bg-income px-2.5 py-0.5 text-[13px] font-semibold tabular-nums text-card">💸 CashBack +<CountUp :value="r.summary.income + nettedOf(new Set([r.account.id]))" /></div>
                  <div v-if="cardSplit(r.account.id).shared" class="pop mt-1 inline-flex flex-wrap gap-x-1.5 rounded-full bg-share px-2.5 py-0.5 text-[13px] font-semibold tabular-nums text-card">
                    <span>🤝 ช่วยออก <CountUp :value="cardSplit(r.account.id).shared" /></span><span>· จ่ายเอง <CountUp :value="cardSplit(r.account.id).own - r.summary.income" /></span>
                  </div>
                </div>
                <div class="text-right">
                  <div class="text-[11px] text-muted">ใช้ไปรอบนี้</div>
                  <div class="text-[17px] font-bold tabular-nums text-expense"><CountUp :value="cardSplit(r.account.id).spent" /></div>
                </div>
                <span class="w-4 text-center text-muted transition-transform" :class="{ 'rotate-90': openCards.has(r.account.id) }" aria-hidden="true">›</span>
              </button>

              <!-- รายการที่รูดบัตรในรอบนี้ (ดูอย่างเดียว) -->
              <Transition name="expand">
              <div v-if="openCards.has(r.account.id)" class="mt-3 divide-y divide-line rounded-xl bg-card-2 px-3">
                <div v-for="t in cardItems(r.account.id)" :key="t.id" class="flex items-center gap-3 py-2 text-sm">
                  <span class="w-14 flex-none text-[13px] text-muted">{{ formatDay(t.date) }}</span>
                  <span class="flex-none text-lg">{{ categoryById(t.type as TxType, t.category).icon }}</span>
                  <div class="min-w-0 flex-1">
                    <div class="truncate">{{ t.note || categoryById(t.type as TxType, t.category).name }}</div>
                    <div v-if="t.note" class="truncate text-xs text-muted">{{ categoryById(t.type as TxType, t.category).name }}</div>
                    <CashbackBadge v-if="t.cashback" :amount="t.amount" :cashback="t.cashback" />
                    <FundInfo :tx="t" />
                    <div v-if="t.type === 'expense' && t.shared" class="mt-0.5 inline-block rounded-full bg-share-soft px-2 py-0.5 text-xs font-semibold text-share">🤝 ช่วยออก <CountUp :value="t.amount - ownAmount(t)" /> · จ่ายเอง <CountUp :value="ownAmount(t)" /></div>
                  </div>
                  <!-- CashBack เป็นเงินเข้า -->
                  <span class="flex-none tabular-nums" :class="{ 'text-income': t.type === 'income' }">{{ t.type === 'income' ? '+' : '' }}<CountUp :value="t.amount" /></span>
                </div>
                <p v-if="!cardItems(r.account.id).length" class="py-3 text-center text-sm text-muted">ยังไม่มีรายการในรอบนี้</p>
              </div>
              </Transition>

              <!-- กำลังผ่อน: งวดที่จ่ายแล้วและยอดที่ยังเหลือ -->
              <template v-if="openCards.has(r.account.id) && plansOf(r.account.id).length">
                <div class="mt-3 mb-1.5 text-[13px] font-semibold text-muted">กำลังผ่อน</div>
                <div class="divide-y divide-line rounded-xl bg-card-2 px-3">
                  <div v-for="p in plansOf(r.account.id)" :key="p.planId" class="flex items-center gap-3 py-2 text-sm">
                    <span class="flex-none text-lg">{{ categoryById('expense', p.category).icon }}</span>
                    <div class="min-w-0 flex-1">
                      <div class="truncate">{{ p.name || categoryById('expense', p.category).name }}</div>
                      <div class="text-xs text-muted">จ่ายแล้ว {{ p.paid }}/{{ p.of }} งวด · เหลือ {{ p.of - p.paid }} งวด</div>
                    </div>
                    <div class="text-right">
                      <div class="text-[11px] text-muted">ยังเหลือ</div>
                      <div class="tabular-nums"><CountUp :value="p.remaining" /></div>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </template>
      </div>

      <div class="lg:col-start-1 lg:row-start-2">
        <div class="section-title"><span>🏦 รายรับแยกตามหมวด <span class="tabular-nums">(<CountUp :value="sumOf(bankByCategory, 'income')" />)</span></span></div>
        <CategoryBreakdown :summary="bankByCategory" type="income" :items-for="incomeItems" :ids="bankIds" :cover="cover" :amount-for="incomeAmount" :extra-for="incomeExtra" />
        <div class="section-title"><span>💸 รายจ่ายแยกตามหมวด <span class="tabular-nums">(<CountUp :value="spendShown" />)</span></span></div>
        <div v-if="creditAccounts.length" class="mb-2 flex flex-wrap gap-1.5" role="radiogroup" aria-label="รายจ่ายแยกตามหมวดของ">
          <button
            v-for="v in SPEND_VIEWS"
            :key="v.id"
            type="button"
            role="radio"
            :aria-checked="spendView === v.id"
            class="chip rounded-full border-2 px-3 py-1 text-sm"
            :class="spendView === v.id ? 'border-accent bg-card font-semibold text-accent' : 'border-transparent bg-card-2'"
            @click="spendView = v.id"
          >
            {{ v.name }}
          </button>
        </div>
        <CategoryBreakdown :key="spendView" :summary="spendSummary" type="expense" :items-for="spendItems" :ids="bankIds" :cover="cover" />
        <div v-if="spendView !== 'bank' && credit.total.income" class="mx-1 mt-1.5 flex justify-between text-[13px] text-income">
          <span>💸 หักจาก CashBack</span><span class="tabular-nums">−<CountUp :value="credit.total.income" /></span>
        </div>
      </div>
    </div>
  </main>
</template>
