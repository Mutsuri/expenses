// sync กับ Google Sheet ผ่าน Apps Script
// ลิงก์เว็บแอปฝังไว้ในแอป (ลิงก์อย่างเดียวเปิดอะไรไม่ได้) รหัสลับใส่เองในแต่ละเครื่อง เก็บแบบเข้ารหัสไปพร้อมข้อมูล
// เปลี่ยนไปใช้ชีตอื่นได้จากหน้าตั้งค่า
import { buildRequest, SHEET_URL, type SyncResponse } from '#shared/utils/sync'

interface SyncState {
  url: string
  secret: string
  lastSyncAt: number | null
  status: 'off' | 'idle' | 'syncing' | 'error'
  error: string
  /** มีข้อมูลที่แก้ในเครื่องแต่ยังไม่ได้ส่งขึ้นชีต */
  pending: boolean
  /** เวลาที่ sync การแก้ไข (หรือที่กดเอง) เสร็จล่าสุด ใช้แสดงข้อความแจ้ง */
  doneAt: number
}

const sync = reactive<SyncState>({ url: '', secret: '', lastSyncAt: null, status: 'off', error: '', pending: false, doneAt: 0 })

let started = false
let timer: ReturnType<typeof setTimeout> | undefined
let running: Promise<void> | null = null
let again = false
let manual = false

const configured = () => Boolean(sync.url && sync.secret)

/** เชื่อมชีตแล้ว = มีลิงก์ รหัสลับ และเคย sync สำเร็จอย่างน้อยครั้งหนึ่ง */
export function isSheetLinked(c: { url: string; secret: string; lastSyncAt: number | null }) {
  return Boolean(c.url && c.secret && c.lastSyncAt)
}

function saveConfig() {
  useStore().setSyncConfig({ url: sync.url, secret: sync.secret, lastSyncAt: sync.lastSyncAt })
}

async function run() {
  const store = useStore()
  const { state } = store
  const tombstones = state.tombstones.map((t) => ({ ...t }))
  const body = buildRequest(
    sync.secret,
    useAuth().username.value!,
    state.accounts.map((a) => ({ ...a })),
    state.transactions.map((t) => ({ ...t })),
    { ...state.settings, holidays: [...state.settings.holidays] },
    tombstones,
  )
  const carried = sync.pending || manual
  sync.pending = false
  manual = false
  sync.status = 'syncing'
  try {
    // text/plain เพื่อไม่ให้เบราว์เซอร์ส่ง preflight ซึ่ง Apps Script ไม่รองรับ
    const res = await fetch(sync.url, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' } })
    const data = (await res.json()) as SyncResponse
    if (!data.ok) throw new Error(data.error)
    store.applyRemote(data, tombstones)
    sync.lastSyncAt = Date.now()
    sync.status = 'idle'
    sync.error = ''
    if (carried) sync.doneAt = Date.now()
    saveConfig()
  } catch (err) {
    if (carried) sync.pending = true
    sync.status = 'error'
    sync.error = !navigator.onLine ? 'ไม่มีอินเทอร์เน็ต' : err instanceof Error ? err.message : String(err)
  }
}

/** sync ทันที ถ้ากำลัง sync อยู่จะต่อคิวอีกรอบ */
async function syncNow() {
  if (!configured()) return
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      await run()
    } while (again)
  })()
  try {
    await running
  } finally {
    running = null
  }
}

function scheduleSync() {
  if (configured()) sync.pending = true
  clearTimeout(timer)
  timer = setTimeout(syncNow, 1500)
}

async function start() {
  if (started) return
  started = true
  const store = useStore()
  // ลิงก์และรหัสลับอยู่ในข้อมูลที่เข้ารหัส อ่านได้หลังเปิดข้อมูลในเครื่องเสร็จ
  await store.whenReady()
  Object.assign(sync, store.state.syncConfig)
  sync.status = configured() ? 'idle' : 'off'
  setLocalChangeListener(scheduleSync)
  window.addEventListener('online', () => syncNow())
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && syncNow())
  syncNow()
}

export function useSync() {
  if (import.meta.client) start()

  return {
    sync: readonly(sync),
    syncNow,
    /** กดเองจากปุ่ม: แจ้งเมื่อเสร็จแม้ไม่มีอะไรเปลี่ยน */
    syncByUser() {
      manual = true
      return syncNow()
    },
    async configure(url: string, secret: string) {
      sync.url = url.trim() || SHEET_URL
      sync.secret = secret.trim()
      sync.status = configured() ? 'idle' : 'off'
      sync.error = ''
      saveConfig()
      manual = true
      await syncNow()
    },
    /**
     * เลิกเชื่อมต่อแล้วลบข้อมูลในเครื่องนี้ (ข้อมูลยังอยู่ในชีต)
     * sync ให้สำเร็จก่อน ถ้าไม่สำเร็จจะไม่ลบ เพื่อไม่ให้รายการที่ยังไม่ขึ้นชีตหาย
     */
    async disconnect() {
      manual = true
      await syncNow()
      if (sync.status !== 'idle' || sync.pending) throw new Error(sync.error || 'sync ไม่สำเร็จ')
      await useStore().wipe()
      window.location.replace(`${useRuntimeConfig().app.baseURL}connect`)
    },
  }
}
