<script setup lang="ts">
const store = useStore()
const route = useRoute()
const router = useRouter()
const accountId = typeof route.query.account === 'string' ? route.query.account : undefined
const type = route.query.type === 'transfer' ? 'transfer' : undefined
const toAccountId = typeof route.query.to === 'string' ? route.query.to : undefined
// card=1: เติมเงินเข้าบัญชีจ่ายบัตร
const topUp = route.query.card === '1'

if (!store.state.accounts.length) router.replace('/accounts/new')

function save(v: Parameters<typeof store.addTransaction>[0], months?: number, cashback?: number) {
  const id = months ? store.addInstallments(v, months) : store.addTransaction(v)
  store.setCashback(id, cashback)
  router.back()
}
</script>

<template>
  <main class="page">
    <TopBar :title="topUp ? 'โอนเงินไว้จ่ายบัตร' : type === 'transfer' ? (toAccountId && toAccountId === accountId ? 'ย้ายเงินระหว่างกระเป๋า' : toAccountId ? 'ชำระบัตรเครดิต' : 'โอนเงิน') : 'จดรายการ'" back />
    <TxForm :account-id="accountId" :type="type" :to-account-id="toAccountId" :top-up="topUp" @save="save" />
  </main>
</template>
