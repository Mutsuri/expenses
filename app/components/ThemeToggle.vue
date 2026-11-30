<script setup lang="ts">
// ปุ่มสลับโหมดสว่าง/มืด ไอคอนบอกโหมดที่จะเปลี่ยนไป
const { theme, toggle } = useTheme()
const label = computed(() => (theme.value === 'dark' ? 'เปลี่ยนเป็นโหมดสว่าง' : 'เปลี่ยนเป็นโหมดมืด'))
</script>

<template>
  <button
    class="tap grid size-10 place-items-center rounded-full bg-card text-muted shadow-card"
    type="button"
    :aria-label="label"
    :title="label"
    @click="toggle"
  >
    <svg :key="theme" viewBox="0 0 24 24" class="pop size-[22px] fill-none stroke-current stroke-[1.7]" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <template v-if="theme === 'dark'">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
      </template>
      <path v-else d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </svg>
  </button>
</template>
