<script setup lang="ts">
const props = withDefaults(defineProps<{
  to: number
  duration?: number
  decimals?: number
  suffix?: string
  prefix?: string
}>(), {
  duration: 950,
  decimals: 0,
  suffix: '',
  prefix: ''
})

const current = ref(0)
let rafId: number | null = null

function startAnimation(target: number) {
  if (typeof window === 'undefined') {
    current.value = target
    return
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    current.value = target
    return
  }
  if (rafId !== null) cancelAnimationFrame(rafId)
  const start = performance.now()
  const from = 0
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / props.duration)
    // Cubic ease-out for punchy Spotify-like deceleration
    const eased = 1 - Math.pow(1 - t, 3)
    current.value = from + (target - from) * eased
    if (t < 1) {
      rafId = requestAnimationFrame(tick)
    } else {
      current.value = target
      rafId = null
    }
  }
  rafId = requestAnimationFrame(tick)
}

onMounted(() => startAnimation(props.to))
watch(() => props.to, val => startAnimation(val))
onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
})

const formatted = computed(() => {
  if (props.decimals > 0) {
    return current.value.toFixed(props.decimals)
  }
  return Math.round(current.value).toLocaleString('en-US')
})
</script>

<template>
  <span class="tabular-nums">{{ prefix }}{{ formatted }}{{ suffix }}</span>
</template>
