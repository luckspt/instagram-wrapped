<script setup lang="ts">
import type { ParseProgress } from '~/types/wrapped'

const props = defineProps<{
  progress: ParseProgress
}>()

const EXTRA_QUIPS = [
  'COUNTING EVERY "ONE MORE REEL"…',
  'DECODING META’S CURSED EMOJIS…',
  'AUDITING 2:30 AM DECISIONS…',
  'CHECKING WHO CARRIES THE DM CHAT…',
  'COUNTING COMMENTS YOU ONLY READ…',
  'MEASURING YOUR AD RESISTANCE…'
]

const quipIndex = ref(0)
let timer: ReturnType<typeof setInterval> | null = null

onMounted(() => {
  timer = setInterval(() => {
    quipIndex.value = (quipIndex.value + 1) % EXTRA_QUIPS.length
  }, 1600)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const displayQuip = computed(() => props.progress.message || EXTRA_QUIPS[quipIndex.value])
</script>

<template>
  <div
    class="fixed inset-0 z-50 flex flex-col items-center justify-center px-6 text-center overflow-hidden"
    style="background: #0b0b0b;"
  >
    <MotionStage scene="loading" />

    <div
      class="relative z-10 w-full max-w-md flex flex-col items-center px-7 py-9"
      style="background: #0b0b0b; border: 3px solid #f6f2e8; box-shadow: 10px 10px 0 #c8f700;"
    >
      <div
        class="inline-flex items-center gap-2 px-3 py-1 mb-5 font-mono text-[11px] font-bold uppercase tracking-[0.16em]"
        style="background: #ff3b1f; color: #f6f2e8;"
      >
        <span class="w-2 h-2 bg-white inline-block" />
        {{ progress.stage || 'PROCESSING' }}
      </div>

      <h2 class="font-display text-4xl sm:text-5xl font-black uppercase leading-[0.92] text-white">
        UNPACKING<br>
        <span style="color: #c8f700;">YOUR YEAR</span>
      </h2>

      <Transition
        name="wipe-next"
        mode="out-in"
      >
        <p
          :key="displayQuip"
          class="font-mono text-xs sm:text-sm min-h-[2.6rem] mt-5 mb-7 uppercase tracking-wide"
          style="color: #f6f2e8;"
        >
          {{ displayQuip }}
        </p>
      </Transition>

      <!-- Chunky flat segmented progress bar -->
      <div
        class="w-full h-6 p-1 mb-3"
        style="background: #1b1b1b; border: 2px solid #f6f2e8;"
      >
        <div
          class="h-full transition-all duration-200 ease-out"
          :style="{
            width: `${Math.max(4, progress.progress)}%`,
            background: '#c8f700'
          }"
        />
      </div>

      <div
        class="w-full flex items-center justify-between font-mono text-xs font-bold"
        style="color: #f6f2e8;"
      >
        <span>{{ progress.progress }}%</span>
        <span v-if="progress.totalFiles > 0">
          {{ progress.processedFiles }}/{{ progress.totalFiles }} FILES
        </span>
      </div>
    </div>
  </div>
</template>
