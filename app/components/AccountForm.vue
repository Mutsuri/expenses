<script setup lang="ts">
import { BANKS, bankById } from '#shared/utils/banks'
import { todayISO } from '#shared/utils/cycle'
import { formatMoney, parseMoney } from '#shared/utils/format'
import { isCardPayer, isCash, isCredit, pocketsOf, withCardPayer, type Account, type Pocket } from '#shared/utils/stats'

const props = defineProps<{ initial?: Account }>()
const emit = defineEmits<{ save: [value: Omit<Account, 'id' | 'createdAt' | 'updatedAt'>] }>()

const bankId = ref(props.initial?.bankId ?? '')
const name = ref(props.initial?.name ?? '')
const last4 = ref(props.initial?.last4 ?? '')
const opening = ref(props.initial ? formatMoney(props.initial.openingBalance).replace(/,/g, '') : '')
const { state, hasSalary } = useStore()
// บัญชีแรกตั้งเป็นบัญชีรับเงินเดือนไว้ก่อน (เฉพาะผู้ใช้ที่มีเงินเดือน)
const salary = ref(props.initial?.salary ?? (hasSalary.value && !state.accounts.some((a) => a.salary)))
const currentSalary = computed(() => state.accounts.find((a) => a.salary && a.id !== props.initial?.id))
const error = ref('')
// บัตรเครดิตไม่มียอดเงินตั้งต้น และเป็นบัญชีรับเงินเดือนไม่ได้
const credit = computed(() => isCredit({ bankId: bankId.value }))

// บัญชีจ่ายบัตร: บัญชีธนาคารที่ไม่ใช่บัญชีรับเงินเดือน
const cardPayer = ref(!!props.initial && isCardPayer(props.initial))
const canCardPayer = computed(() => !!bankId.value && !credit.value && !isCash({ bankId: bankId.value }) && !salary.value)
const currentPayer = computed(() => (state.accounts as Account[]).find((a) => isCardPayer(a) && a.id !== props.initial?.id))

const pocketId = () => crypto.randomUUID().slice(0, 8)
const pockets = ref<Pocket[]>(
  pocketsOf(props.initial).map((p, i, all) => ({ ...p, main: p.main || (i === 0 && !all.some((x) => x.main)) || undefined })),
)
function movePocket(i: number, by: number) {
  const list = [...pockets.value]
  const [p] = list.splice(i, 1)
  list.splice(i + by, 0, p!)
  pockets.value = list
}
const usePockets = ref(pockets.value.length >= 2)
watch(usePockets, (on) => {
  if (on && pockets.value.length < 2) {
    while (pockets.value.length < 2) pockets.value.push({ id: pocketId(), name: '' })
  }
})
function removePocket(id: string) {
  const wasMain = pockets.value.find((p) => p.id === id)?.main
  pockets.value = pockets.value.filter((p) => p.id !== id)
  if (wasMain && pockets.value[0]) pockets.value[0].main = true
  error.value = ''
}

function submit() {
  if (!bankId.value) return (error.value = 'เลือกธนาคารก่อน')
  const amount = credit.value || opening.value.trim() === '' ? 0 : parseMoney(opening.value)
  if (amount === null) return (error.value = 'ยอดเงินไม่ถูกต้อง')
  let list: Pocket[] | undefined
  if (usePockets.value && !credit.value) {
    const mainId = (pockets.value.find((p) => p.main) ?? pockets.value[0])?.id
    list = pockets.value.map((p) => {
      const item: Pocket = { id: p.id, name: p.name.trim() }
      if (p.id === mainId) item.main = true
      // ปลายทางต้องยังอยู่ เปลี่ยนปลายทางแล้วเริ่มนับใหม่จากวันนี้
      if (p.sweepTo && p.sweepTo !== p.id && pockets.value.some((x) => x.id === p.sweepTo)) {
        const old = props.initial?.pockets?.find((x) => x.id === p.id)
        item.sweepTo = p.sweepTo
        item.sweepSince = old?.sweepTo === p.sweepTo && old.sweepSince ? old.sweepSince : todayISO()
      }
      return item
    })
    if (list.length < 2) return (error.value = 'กระเป๋าย่อยต้องมีอย่างน้อย 2 กระเป๋า')
    if (list.some((p) => !p.name)) return (error.value = 'ตั้งชื่อกระเป๋าให้ครบ')
    if (list.some((p) => p.name.length > 40)) return (error.value = 'ชื่อกระเป๋ายาวเกิน 40 ตัวอักษร')
    if (new Set(list.map((p) => p.name)).size !== list.length) return (error.value = 'ชื่อกระเป๋าซ้ำกัน')
  }
  emit('save', {
    bankId: bankId.value,
    name: name.value.trim() || bankById(bankId.value).name,
    last4: last4.value.replace(/\D/g, '').slice(-4),
    openingBalance: amount,
    salary: salary.value && !credit.value,
    pockets: withCardPayer(list, cardPayer.value && canCardPayer.value),
  })
}
</script>

<template>
  <form @submit.prevent="submit">
    <div class="section-title"><span>ธนาคาร</span></div>
    <div class="grid grid-cols-4 gap-2 min-[420px]:grid-cols-5">
      <button
        v-for="b in BANKS"
        :key="b.id"
        type="button"
        class="chip flex flex-col items-center gap-1.5 rounded-[14px] border-2 bg-card px-1 py-2.5 text-center text-[11px] leading-[1.3] shadow-card"
        :class="bankId === b.id ? 'border-accent' : 'border-transparent'"
        @click="bankId = b.id; error = ''"
      >
        <BankLogo :bank-id="b.id" :size="40" />
        <span>{{ b.name }}</span>
      </button>
    </div>

    <div class="section-title"><span>รายละเอียด</span></div>
    <div class="card">
      <label class="field">
        <span>ชื่อบัญชี</span>
        <input v-model="name" class="input" :placeholder="credit ? 'เช่น บัตร KTC' : hasSalary ? (bankId ? `เช่น ${bankById(bankId).name} เงินเดือน` : 'เช่น บัญชีเงินเดือน') : 'เช่น บัญชีออมทรัพย์'">
      </label>
      <label class="field">
        <span>เลขบัญชี 4 ตัวท้าย (ไม่บังคับ)</span>
        <input v-model="last4" class="input" inputmode="numeric" maxlength="4" placeholder="1234">
      </label>
      <p v-if="credit" class="mx-1 text-[13px] text-muted">💳 บัตรเครดิตจดได้แค่รายจ่าย และแสดงยอดใช้ไปของแต่ละรอบแทนยอดคงเหลือ</p>
      <label v-else class="field mb-0">
        <span>ยอดเงินในบัญชีตอนนี้ (บาท)</span>
        <input v-model="opening" class="input tabular-nums" inputmode="decimal" placeholder="0.00">
      </label>
    </div>

    <label v-if="hasSalary && !credit" class="card mt-2.5 flex cursor-pointer items-start gap-3">
      <input v-model="salary" type="checkbox" class="mt-0.5 size-[22px] flex-none accent-accent">
      <div>
        <b>💼 บัญชีรับเงินเดือน</b>
        <div class="mt-0.5 text-[13px] text-muted">
          ใช้รับเงินเดือน แล้วโอนไปบัญชีอื่นเพื่อใช้จ่าย
          <template v-if="salary && currentSalary"><br>จะเปลี่ยนจาก "{{ currentSalary.name }}" มาเป็นบัญชีนี้</template>
        </div>
      </div>
    </label>

    <label v-if="canCardPayer" class="card mt-2.5 flex cursor-pointer items-start gap-3">
      <input v-model="cardPayer" type="checkbox" class="mt-0.5 size-[22px] flex-none accent-accent">
      <div>
        <b>💳 บัญชีจ่ายบัตรเครดิต</b>
        <div class="mt-0.5 text-[13px] text-muted">
          พักเงินไว้จ่ายบัตร แอปจะบอกว่าต้องโอนเข้าอีกเท่าไร และเลือกบัญชีนี้ให้ตอนชำระบัตร
          <template v-if="cardPayer && currentPayer"><br>จะเปลี่ยนจาก "{{ currentPayer.name }}" มาเป็นบัญชีนี้</template>
        </div>
      </div>
    </label>

    <div v-if="!credit" class="card mt-2.5">
      <label class="flex cursor-pointer items-start gap-3">
        <input v-model="usePockets" type="checkbox" class="mt-0.5 size-[22px] flex-none accent-accent" @change="error = ''">
        <div>
          <b>👛 แยกกระเป๋าย่อย</b>
          <div class="mt-0.5 text-[13px] text-muted">บัญชีเดียวแต่แบ่งเงินเป็นหลายส่วน ยอดรวมยังตรงกับแอปธนาคาร</div>
        </div>
      </label>
      <template v-if="usePockets">
        <div class="mt-3 grid gap-2">
          <div v-for="(p, i) in pockets" :key="p.id">
          <div class="flex items-center gap-1.5">
            <div class="flex flex-none flex-col">
              <button type="button" class="px-1.5 text-xs leading-4 text-accent disabled:opacity-25" :disabled="i === 0" :aria-label="`เลื่อน ${p.name} ขึ้น`" @click="movePocket(i, -1)">▲</button>
              <button type="button" class="px-1.5 text-xs leading-4 text-accent disabled:opacity-25" :disabled="i === pockets.length - 1" :aria-label="`เลื่อน ${p.name} ลง`" @click="movePocket(i, 1)">▼</button>
            </div>
            <input v-model="p.name" class="input min-w-0 flex-1" maxlength="40" :placeholder="i === 0 ? 'เช่น ใช้จ่ายรายเดือน' : 'เช่น ไว้ซื้อของ'" @input="error = ''">
            <span v-if="p.main" class="flex-none rounded-full bg-card-2 px-2 py-0.5 text-[11px] font-semibold text-muted">หลัก</span>
            <button v-if="pockets.length > 2" type="button" class="flex-none px-1.5 text-sm text-expense" :aria-label="`ลบกระเป๋า ${p.name}`" @click="removePocket(p.id)">ลบ</button>
          </div>
          <label class="mt-1 flex items-center gap-2 pl-8 text-[13px]">
            <span class="flex-none text-muted">ขึ้นรอบใหม่ เงินเหลือย้ายไป</span>
            <select
              class="min-w-0 flex-1 rounded-lg bg-card-2 px-2 py-1 outline-none"
              :value="p.sweepTo ?? ''"
              @change="p.sweepTo = ($event.target as HTMLSelectElement).value || undefined"
            >
              <option value="">ไม่ย้าย</option>
              <option v-for="o in pockets.filter((x) => x.id !== p.id)" :key="o.id" :value="o.id">{{ o.name || 'กระเป๋าอื่น' }}</option>
            </select>
          </label>
          </div>
        </div>
        <button type="button" class="mt-2 text-sm font-semibold text-accent" @click="pockets.push({ id: pocketId(), name: '' })">+ เพิ่มกระเป๋า</button>
        <p class="mt-2 text-[13px] text-muted">กด ▲▼ เพื่อเรียงลำดับ · กระเป๋า "หลัก" เก็บยอดเงินตั้งต้นและรายการที่ไม่ได้เลือกกระเป๋า เรียงใหม่แล้วยอดไม่ย้าย ลบกระเป๋าแล้วรายการในกระเป๋านั้นย้ายไปกระเป๋าหลัก</p>
      </template>
    </div>

    <p v-if="error" class="mt-3 text-center text-expense">{{ error }}</p>
    <button class="btn btn-primary btn-block mt-[18px]" type="submit">บันทึก</button>
  </form>
</template>
