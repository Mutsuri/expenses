<script setup lang="ts">
import { formatMoney } from '#shared/utils/format'

const props = withDefaults(defineProps<{ value: number; sign?: boolean; short?: boolean; duration?: number }>(), { duration: 900 })

const shown = ref(0)
let frame = 0

const ease = (t: number) => 1 - Math.pow(1 - t, 4)

function run(to: number) {
  cancelAnimationFrame(frame)
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const from = shown.value
  if (reduce || from === to) {
    shown.value = to
    return
  }
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / props.duration)
    shown.value = t >= 1 ? to : Math.round(from + (to - from) * ease(t))
    if (t < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

onMounted(() => run(props.value))
watch(() => props.value, run)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <span class="tabular-nums" :aria-label="formatMoney(value, { sign, short })">{{ formatMoney(shown, { sign, short }) }}</span>
</template>
