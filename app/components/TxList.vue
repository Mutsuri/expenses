<script setup lang="ts">
import { bankById } from '#shared/utils/banks'
import { categoryById } from '#shared/utils/categories'
import { formatMoney, formatWeekday } from '#shared/utils/format'
import { groupByDay, isCardFund, isCardPay, isCash, isFromSavings, isPocketMove, isSplitPocket, pocketAmount, pocketsOf, refundExtraFor, refundFor, resolvePocket, signedFor, sourceId, toPocketParts, type Account, type Transaction } from '#shared/utils/stats'

// accountId = บัญชีที่กำลังดู ใช้บอกว่าการโอนเป็นเข้าหรือออก, filtered = มีตัวกรองอยู่ (ข้อความตอนไม่มีรายการ)
const props = defineProps<{ items: Transaction[]; accountId: string; filtered?: boolean; pocket?: string }>()
const { state } = useStore()
const groups = computed(() => groupByDay(props.items, props.accountId))
const account = computed(() => state.accounts.find((a) => a.id === props.accountId))
const pockets = computed(() => pocketsOf(account.value))
const pocketName = (id?: string) => {
  const a = account.value
  if (!a || !pockets.value.length) return ''
  const p = resolvePocket(a, id)
  return pockets.value.find((x) => x.id === p)?.name ?? ''
}

function pocketTag(t: Transaction): string {
  if (!pockets.value.length || props.pocket || isPocketMove(t)) return ''
  if (t.accountId === props.accountId) return pocketName(t.pocket)
  if (t.type === 'transfer') return isSplitPocket(t.toPocket) ? '' : pocketName(t.toPocket)
  const names = [...new Set((t.refunds ?? []).filter((r) => r.accountId === props.accountId).map((r) => pocketName(r.pocket)))]
  return names.join(', ')
}

// โอนที่แบ่งเข้าหลายกระเป๋า: บอกทั้งฝั่งที่โอนและฝั่งที่รับ
function splitText(t: Transaction): string {
  const to = isSplitPocket(t.toPocket) ? state.accounts.find((a) => a.id === t.toAccountId) : undefined
  if (!to) return ''
  return toPocketParts(t, to as Account).map((p) => `${pocketsOf(to as Account).find((x) => x.id === p.pocket)?.name ?? ''} ${formatMoney(p.amount)}`).join(' · ')
}

function amountOf(t: Transaction): { value: number; sign: boolean } {
  if (props.pocket && account.value) return { value: pocketAmount(t, account.value, props.pocket), sign: true }
  if (isPocketMove(t)) return { value: t.amount, sign: false }
  return { value: signedFor(t, props.accountId), sign: true }
}

const accountName = (id?: string) => {
  const a = state.accounts.find((x) => x.id === id)
  return a ? a.name || bankById(a.bankId).name : 'บัญชีที่ลบไปแล้ว'
}

// sub = ข้อความบรรทัดล่าง, peer = ชื่อบัญชีอีกฝั่งของการโอน (ต่อท้าย sub)
function view(t: Transaction): { icon: string; title: string; sub: string; peer?: string; color: string } {
  if (isPocketMove(t)) {
    const from = pocketName(t.pocket)
    const to = pocketName(t.toPocket)
    const dir = props.pocket ? (amountOf(t).value < 0 ? 'text-expense' : 'text-income') : ''
    return { icon: '👛', title: t.note || `ย้ายเงิน ${from} → ${to}`, sub: `ย้ายระหว่างกระเป๋า · ${from} → ${to}`, color: dir }
  }
  if (t.type === 'transfer') {
    const out = t.accountId === props.accountId
    const peer = accountName(out ? t.toAccountId : t.accountId)
    // ชำระบัตรเครดิต: รายจ่ายของบัญชีที่จ่าย, ฝั่งบัตรไม่ใช่รายรับ (สีกลาง)
    if (isCardPay(t)) {
      return { icon: '💳', title: t.note || (out ? `ชำระบัตร ${peer}` : `รับชำระจาก ${peer}`), sub: out ? 'ชำระบัตร ·' : 'รับชำระ · จาก', peer, color: out ? 'text-expense' : '' }
    }
    // โอนจากบัญชีเงินเดือนไปซื้อของ หักจากเงินเดิม
    if (isFromSavings(t) && state.accounts.find((a) => a.id === t.accountId)?.salary) {
      return { icon: '🏷️', title: t.note || 'ซื้อของ', sub: out ? 'ซื้อของ (หักเงินเดิม) · ไป' : 'เงินเดิมไว้ซื้อของ · จาก', peer, color: out ? 'text-accent' : 'text-income' }
    }
    // รับโอนจากบัญชีรับเงินเดือน = เงินเดือน
    if (!out && state.accounts.find((a) => a.id === t.accountId)?.salary) {
      return { icon: '💼', title: t.note || 'เงินเดือน', sub: isCardFund(t) ? 'เงินเดือน (ไว้จ่ายบัตร) · จาก' : 'เงินเดือน · จาก', peer, color: 'text-income' }
    }
    // โอนไว้จ่ายบัตร: ระบุไว้ในบรรทัดล่าง
    if (isCardFund(t)) {
      return {
        icon: '🔁',
        title: t.note || (out ? `โอนไป ${peer}` : `รับโอนจาก ${peer}`),
        sub: out ? 'โอนไว้จ่ายบัตร · ไป' : 'รับโอนไว้จ่ายบัตร · จาก',
        peer,
        color: out ? 'text-expense' : 'text-income',
      }
    }
    // รับโอน = รายรับ, โอนออก = รายจ่าย
    return {
      icon: '🔁',
      title: t.note || (out ? `โอนไป ${peer}` : `รับโอนจาก ${peer}`),
      sub: out ? 'โอนออก · ไป' : 'รับโอน · จาก',
      peer,
      color: out ? 'text-expense' : 'text-income',
    }
  }
  const c = categoryById(t.type, t.category)
  if (t.accountId !== props.accountId && refundFor(t, props.accountId) > 0) {
    // เงินสดเป็นเงินได้คืนทั้งก้อน ไม่แยกส่วนเกินเป็นรายรับ
    const extra = account.value && isCash(account.value) ? 0 : refundExtraFor(t, props.accountId)
    const sub = extra ? `เงินคืน ${formatMoney(refundFor(t, props.accountId) - extra)} + รายรับ ${formatMoney(extra)} · จาก` : 'เงินคืน / ช่วยออก · จาก'
    return { icon: '🤝', title: t.note ? `เงินคืน · ${t.note}` : 'เงินคืน', sub, peer: accountName(t.accountId), color: 'text-income' }
  }
  if (t.type === 'expense' && t.shared) {
    const sub = `${c.name} · ช่วยออก ${formatMoney(t.shared)} จ่ายเอง ${formatMoney(t.amount - t.shared)}`
    const to = (t.refunds ?? []).map((r) => accountName(r.accountId)).join(', ')
    return { icon: c.icon, title: t.note || c.name, sub: to ? `${sub} · คืนเข้า` : sub, peer: to || undefined, color: 'text-expense' }
  }
  return { icon: c.icon, title: t.note || c.name, sub: c.name, color: t.type === 'income' ? 'text-income' : 'text-expense' }
}
</script>

<template>
  <div v-if="groups.length">
    <div v-for="(g, gi) in groups" :key="g.date" class="rise" :style="{ '--i': gi }">
      <div class="mx-1 mt-4 mb-1.5 text-[13px] text-muted">{{ formatWeekday(g.date) }}</div>
      <div class="card divide-y divide-line overflow-hidden p-0">
        <NuxtLink v-for="t in g.items" :key="t.id" :to="`/tx/${sourceId(t)}`" class="group flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-card-2">
          <span class="grid size-9 flex-none place-items-center rounded-full bg-card-2 text-[22px] transition-colors group-hover:bg-card">{{ view(t).icon }}</span>
          <div class="min-w-0 flex-1">
            <div class="truncate">{{ view(t).title }}</div>
            <div class="text-[13px] leading-5 text-muted">{{ [view(t).sub, view(t).peer].filter(Boolean).join(' ') }}</div>
            <div v-if="splitText(t)" class="text-xs leading-5 tabular-nums text-accent">👛 {{ splitText(t) }}</div>
            <div v-if="pocketTag(t)" class="text-xs leading-5 text-accent">👛 {{ pocketTag(t) }}</div>
            <div v-if="t.partOf" class="text-xs leading-5 tabular-nums text-accent">ส่วนของรอบนี้ จากยอดเต็ม {{ formatMoney(t.partOf.amount) }}</div>
            <CashbackBadge v-if="t.cashback" :amount="t.amount" :cashback="t.cashback" />
            <FundInfo :tx="t" :account-id="accountId" />
          </div>
          <b class="tabular-nums" :class="view(t).color">{{ formatMoney(amountOf(t).value, { sign: amountOf(t).sign }) }}</b>
        </NuxtLink>
      </div>
    </div>
  </div>
  <div v-else-if="filtered" class="card px-4 py-7 text-center text-muted">ไม่มีรายการที่ตรงกับตัวกรอง</div>
  <div v-else class="card px-4 py-7 text-center text-muted">ยังไม่มีรายการในรอบนี้<br>กดปุ่ม + เพื่อจด</div>
</template>
