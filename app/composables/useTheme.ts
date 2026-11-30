// โหมดสว่าง/มืด จำไว้ในเครื่องนี้ (ยังไม่เคยเลือก = ตามระบบ)
// สคริปต์ใน nuxt.config.ts ใส่ data-theme ให้ก่อนวาดหน้า กันจอกะพริบ
export type Theme = 'light' | 'dark'

const KEY = 'expenses.theme'

function readSaved(): Theme | null {
  try {
    const t = localStorage.getItem(KEY)
    return t === 'light' || t === 'dark' ? t : null
  } catch {
    return null
  }
}

const saved = ref<Theme | null>(null)
const systemDark = ref(false)

if (import.meta.client) {
  saved.value = readSaved()
  const query = window.matchMedia('(prefers-color-scheme: dark)')
  systemDark.value = query.matches
  query.addEventListener('change', (e) => (systemDark.value = e.matches))
}

const theme = computed<Theme>(() => saved.value ?? (systemDark.value ? 'dark' : 'light'))

export function useTheme() {
  return {
    theme,
    toggle() {
      saved.value = theme.value === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(KEY, saved.value)
      } catch {}
    },
  }
}
