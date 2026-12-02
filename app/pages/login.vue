<script setup lang="ts">
import { SHEET_URL } from '#shared/utils/sync'

const { login } = useAuth()
const { configure } = useSync()
const { state } = useStore()
const router = useRouter()
const base = useRuntimeConfig().app.baseURL
const name = ref('')
const secret = ref('')
const showSecret = ref(false)
const busy = ref(false)
const error = ref('')

// ชื่อผู้ใช้ + รหัสลับของชีต (ลิงก์ฝังไว้ในแอป) เครื่องที่เคยเชื่อมแล้วไม่ต้องใส่รหัสลับอีก
async function submit() {
  if (busy.value) return
  busy.value = true
  if (!(await login(name.value))) {
    error.value = 'ไม่พบชื่อผู้ใช้นี้'
    busy.value = false
    return
  }
  // เชื่อมไม่สำเร็จ: หน้าเชื่อมต่อแจ้งสาเหตุและให้ใส่รหัสลับใหม่
  if (!isSheetLinked(state.syncConfig) && secret.value.trim()) await configure(SHEET_URL, secret.value)
  router.replace('/')
}
</script>

<template>
  <main class="page flex min-h-dvh flex-col justify-center pb-[20vh]">
    <div class="mb-6 text-center">
      <!-- รูปเดียวกับไอคอนบนหน้าจอโฮม -->
      <img class="mx-auto mb-3 block size-[72px] rounded-[22px]" :src="`${base}icon-192.png`" alt="" width="72" height="72">
      <h1 class="text-[28px] font-bold">จดจ่าย</h1>
      <p class="mt-1 text-muted">จดรายรับ – รายจ่ายแยกตามบัญชี</p>
    </div>

    <form class="card" @submit.prevent="submit">
      <label class="field">
        <span>ชื่อผู้ใช้</span>
        <input
          v-model="name"
          class="input"
          autocomplete="username"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          autofocus
          @input="error = ''"
        >
      </label>
      <label class="field">
        <span>รหัสลับ</span>
        <div class="relative">
          <input
            v-model="secret"
            class="input pr-16"
            :type="showSecret ? 'text' : 'password'"
            autocomplete="current-password"
            autocapitalize="off"
            spellcheck="false"
            placeholder="SECRET ใน Apps Script"
          >
          <button
            type="button"
            class="absolute inset-y-0 right-0 px-3.5 text-[13px] font-semibold text-accent"
            :aria-label="showSecret ? 'ซ่อนรหัสลับ' : 'แสดงรหัสลับ'"
            @click.prevent="showSecret = !showSecret"
          >
            {{ showSecret ? 'ซ่อน' : 'แสดง' }}
          </button>
        </div>
      </label>
      <p v-if="error" class="mx-1 -mt-1 mb-3 text-sm text-expense">{{ error }}</p>
      <button class="btn btn-primary btn-block" type="submit" :disabled="!name.trim() || busy">{{ busy ? 'กำลังเข้าสู่ระบบ…' : 'เข้าสู่ระบบ' }}</button>
    </form>
  </main>
</template>
