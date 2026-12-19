<script setup lang="ts">
import { STORY_CATALOG } from '~/utils/igParser'
import { shareOrDownloadStory } from '~/utils/storyExporter'
import type { WrappedReport } from '~/types/wrapped'

const props = defineProps<{
  report: WrappedReport
}>()

const emit = defineEmits<{
  reset: []
  switchYear: [year: number]
}>()

// Default and per-story durations. Each story has a hook phase that fires
// partway through, so the total must be long enough to read both phases.
const STORY_DURATION_MS = 9500
const STORY_DURATION_OVERRIDES: Record<string, number> = {
  intro:      20000,  // 3-phase: needs room for 4-step counter + pause after reveal
  tally:      10500,
  rhythm:     10500,
  calendar:   10500,
  session:    9500,
  dna:        10000,
  ratio:      9500,
  creators:   10500,
  replay:     9000,
  comments:   9500,
  dms:        10500,
  emojis:     9000,
  ads:        9500,
  persona:    0,
  twin:       0,      // also stays — it's the real last card when present
}

const currentIndex = ref(0)
const direction = ref<'next' | 'prev'>('next')
const paused = ref(false)
const elapsedMs = ref(0)
const overviewOpen = ref(false)
const muted = ref(false)
const exporting = ref(false)
const exportFeedback = ref<string | null>(null)
const screenshotPromptOpen = ref(false)

let rafId: number | null = null
let lastTick = 0
let screenshotTimer: ReturnType<typeof setTimeout> | null = null
let lastBlurAt = 0
let pointerStartX = 0
let pointerStartY = 0
let pointerDownAt = 0
let holdPaused = false

const totalStories = computed(() => props.report.storyIds.length)
const activeStoryId = computed(() => props.report.storyIds[currentIndex.value] || 'intro')
const activeMeta = computed(() => STORY_CATALOG[activeStoryId.value] || STORY_CATALOG.intro!)
const activeStoryDurationMs = computed(() => {
  const override = STORY_DURATION_OVERRIDES[activeStoryId.value]
  if (override === 0) return Infinity   // persona card stays until tapped
  return override ?? STORY_DURATION_MS
})
const isLastStory = computed(() => currentIndex.value >= totalStories.value - 1)
const isLightSlide = computed(() => {
  const ink = activeMeta.value.exportTheme.ink.toUpperCase()
  return ink === '#0B0B0B'
})

// --- Per-story phase sequencing (lifted from StorySlide so player can intercept nav) ---
const HOOK_DELAY: Record<string, number[]> = {
  intro:      [9200, 11800],
  tally:      [3200],
  rhythm:     [3400],
  calendar:   [3200],
  session:    [2800],
  dna:        [3000],
  ratio:      [2800],
  creators:   [3200],
  replay:     [2600],
  comments:   [3000],
  dms:        [], // goes straight to the interactive #1 accomplice quiz
  emojis:     [2800],
  ads:        [3000],
  sidequests: [3200],
  persona:    [3400],
  twin:       [5500], // single phase: hook (5.5s) → quiz & stats
}

const phase = ref(0)
let phaseTimers: ReturnType<typeof setTimeout>[] = []
let phaseRemaining: number[] = []
let phaseStartedAt = 0

function phaseMaxFor(storyId: string): number {
  return HOOK_DELAY[storyId]?.length ?? 1
}

function startPhaseTimers(delays: number[]) {
  phaseTimers.forEach(clearTimeout)
  phaseTimers = []
  phaseRemaining = [...delays]
  phaseStartedAt = Date.now()
  delays.forEach((ms, i) => {
    phaseTimers.push(setTimeout(() => {
      phase.value = i + 1
      phaseRemaining[i] = 0
    }, ms))
  })
}

function pausePhaseTimers() {
  const elapsed = Date.now() - phaseStartedAt
  phaseTimers.forEach((id, i) => {
    clearTimeout(id)
    if (phaseRemaining[i] !== undefined && phaseRemaining[i]! > 0) {
      phaseRemaining[i] = Math.max(0, phaseRemaining[i]! - elapsed)
    }
  })
  phaseTimers = []
}

function resumePhaseTimers() {
  phaseTimers.forEach(clearTimeout)
  phaseTimers = []
  phaseStartedAt = Date.now()
  phaseRemaining.forEach((remaining, i) => {
    if (remaining > 0) {
      phaseTimers[i] = setTimeout(() => {
        phase.value = i + 1
        phaseRemaining[i] = 0
      }, remaining)
    }
  })
}

function resetPhase(startPaused = false) {
  phaseTimers.forEach(clearTimeout)
  phaseTimers = []
  phaseRemaining = []
  phase.value = 0
  const delays = HOOK_DELAY[activeStoryId.value] ?? [3200]
  if (!startPaused) {
    startPhaseTimers(delays)
  } else {
    phaseRemaining = [...delays]
  }
}

let pendingStartAtLastPhase = false

// Advance to the next phase immediately
function advancePhase() {
  const maxPhase = phaseMaxFor(activeStoryId.value)
  if (phase.value < maxPhase) {
    phaseTimers.forEach(clearTimeout)
    phaseTimers = []
    phase.value = phase.value + 1
    // Mark phases up to current as fired and reset remaining timers if playing
    const delays = HOOK_DELAY[activeStoryId.value] ?? [3200]
    phaseRemaining = delays.map((d, i) => i < phase.value ? 0 : d)
    if (!paused.value) {
      startPhaseTimersFromCurrent()
    }
  }
}

function startPhaseTimersFromCurrent() {
  phaseTimers.forEach(clearTimeout)
  phaseTimers = []
  const delays = HOOK_DELAY[activeStoryId.value] ?? [3200]
  const baseDelay = phase.value > 0 ? (delays[phase.value - 1] ?? 0) : 0
  phaseStartedAt = Date.now()
  phaseRemaining = delays.map((d, i) => i < phase.value ? 0 : Math.max(0, d - baseDelay))
  phaseRemaining.forEach((remaining, i) => {
    if (remaining > 0) {
      phaseTimers[i] = setTimeout(() => {
        phase.value = i + 1
        phaseRemaining[i] = 0
      }, remaining)
    }
  })
}

watch(activeStoryId, () => {
  if (pendingStartAtLastPhase) {
    pendingStartAtLastPhase = false
    phaseTimers.forEach(clearTimeout)
    phaseTimers = []
    const delays = HOOK_DELAY[activeStoryId.value] ?? [3200]
    phase.value = phaseMaxFor(activeStoryId.value)
    phaseRemaining = delays.map(() => 0)
    return
  }
  resetPhase(paused.value)
})

function progressFor(idx: number): number {
  if (idx <= currentIndex.value) return 100
  return 0
}

const SCROLL_HINT_DELAY_MS = 6500
const showScrollHint = computed(() => {
  if (overviewOpen.value || paused.value) return false
  const atEnd = isLastStory.value && phase.value >= phaseMaxFor(activeStoryId.value)
  if (atEnd) return false
  return elapsedMs.value >= SCROLL_HINT_DELAY_MS
})

function goNextStory() {
  if (currentIndex.value < totalStories.value - 1) {
    direction.value = 'next'
    currentIndex.value++
    elapsedMs.value = 0
  } else {
    paused.value = true
    elapsedMs.value = isFinite(activeStoryDurationMs.value) ? activeStoryDurationMs.value : 0
  }
}

function goNext() {
  elapsedMs.value = 0
  // Always advance to the next step/phase before moving to the next story
  if (phase.value < phaseMaxFor(activeStoryId.value)) {
    advancePhase()
    return
  }
  goNextStory()
}

function goPrev() {
  // Always step back to the previous phase before moving to the previous story
  if (phase.value > 0) {
    phase.value = phase.value - 1
    elapsedMs.value = 0
    if (!paused.value) {
      startPhaseTimersFromCurrent()
    } else {
      const delays = HOOK_DELAY[activeStoryId.value] ?? [3200]
      const baseDelay = phase.value > 0 ? (delays[phase.value - 1] ?? 0) : 0
      phaseRemaining = delays.map((d, i) => i < phase.value ? 0 : Math.max(0, d - baseDelay))
    }
    return
  }
  if (currentIndex.value > 0) {
    direction.value = 'prev'
    pendingStartAtLastPhase = true
    currentIndex.value--
    elapsedMs.value = 0
  } else {
    elapsedMs.value = 0
  }
}

function jumpTo(idx: number) {
  if (idx === currentIndex.value) return
  direction.value = idx > currentIndex.value ? 'next' : 'prev'
  currentIndex.value = Math.max(0, Math.min(totalStories.value - 1, idx))
  elapsedMs.value = 0
  paused.value = false
  // resetPhase is called via the activeStoryId watcher
}

function replay() {
  direction.value = 'prev'
  currentIndex.value = 0
  elapsedMs.value = 0
  paused.value = false
  // resetPhase is called via the activeStoryId watcher
}

function togglePause() {
  paused.value = !paused.value
  if (paused.value) {
    pausePhaseTimers()
  } else {
    resumePhaseTimers()
  }
}

function tick(now: number) {
  if (!lastTick) lastTick = now
  const dt = now - lastTick
  lastTick = now

  // Only count idle time for the scroll hint — never auto-advance stories
  const shouldRun = !paused.value && !holdPaused && !overviewOpen.value && !isLastStory.value
  if (shouldRun) {
    elapsedMs.value += dt
  } else if (paused.value || overviewOpen.value) {
    lastTick = 0
  }
  rafId = requestAnimationFrame(tick)
}

function showScreenshotPrompt() {
  screenshotPromptOpen.value = true
  if (screenshotTimer) clearTimeout(screenshotTimer)
  screenshotTimer = setTimeout(() => {
    screenshotPromptOpen.value = false
  }, 7500)
}

async function handleExport() {
  if (exporting.value) return
  const wasPaused = paused.value
  paused.value = true
  exporting.value = true
  exportFeedback.value = null
  try {
    const result = await shareOrDownloadStory(activeStoryId.value, props.report)
    exportFeedback.value = result === 'shared' ? 'SHARED!' : 'SAVED PNG!'
    screenshotPromptOpen.value = false
    setTimeout(() => {
      exportFeedback.value = null
    }, 2600)
  } catch (err) {
    exportFeedback.value = err instanceof Error ? err.message : 'EXPORT FAILED'
    setTimeout(() => {
      exportFeedback.value = null
    }, 3200)
  } finally {
    exporting.value = false
    paused.value = wasPaused
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (overviewOpen.value) return

  const isPrintScreen = e.key === 'PrintScreen'
  const isMacShot = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(e.key)
  const isWinShot = (e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 's'
  if (isPrintScreen || isMacShot || isWinShot) {
    showScreenshotPrompt()
    return
  }

  if (e.key === 'ArrowDown' || e.key === 'j' || e.key === 'ArrowRight' || e.key === 'l') {
    e.preventDefault()
    goNext()
  } else if (e.key === 'ArrowUp' || e.key === 'k' || e.key === 'ArrowLeft' || e.key === 'h') {
    e.preventDefault()
    goPrev()
  } else if (e.key === ' ') {
    e.preventDefault()
    togglePause()
  } else if (e.key.toLowerCase() === 's') {
    e.preventDefault()
    handleExport()
  } else if (e.key === 'Escape') {
    emit('reset')
  }
}

function onWindowBlur() {
  lastBlurAt = Date.now()
}

function onWindowFocus() {
  if (lastBlurAt > 0) {
    const awayMs = Date.now() - lastBlurAt
    if (awayMs > 120 && awayMs < 1800) {
      showScreenshotPrompt()
    }
    lastBlurAt = 0
  }
}

function onPointerDown(e: PointerEvent) {
  const target = e.target as HTMLElement | null
  if (target?.closest('button, a, select')) return
  pointerStartX = e.clientX
  pointerStartY = e.clientY
  pointerDownAt = Date.now()
  holdPaused = true
}

function onPointerUp(e: PointerEvent) {
  const target = e.target as HTMLElement | null
  holdPaused = false
  if (target?.closest('button, a, select')) return
  if (!pointerDownAt) return

  const dx = e.clientX - pointerStartX
  const dy = e.clientY - pointerStartY
  const elapsed = Date.now() - pointerDownAt
  pointerDownAt = 0

  // Vertical Reels swipe (up = next, down = prev)
  if (Math.abs(dy) > 48 && Math.abs(dy) > Math.abs(dx)) {
    if (dy < 0) goNext()
    else goPrev()
    return
  }

  // Also support horizontal swipe as a secondary gesture
  if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
    if (dx < 0) goNext()
    else goPrev()
    return
  }

  if (elapsed < 280 && Math.abs(dx) < 16 && Math.abs(dy) < 16) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const relY = (e.clientY - rect.top) / rect.height
    if (relY < 0.28) goPrev()
    else goNext()
  }
}

let lastWheelAt = 0
function onWheel(e: WheelEvent) {
  if (overviewOpen.value) return
  if (Math.abs(e.deltaY) < 28) return
  const now = Date.now()
  if (now - lastWheelAt < 520) return
  lastWheelAt = now
  if (e.deltaY > 0) goNext()
  else goPrev()
}

const ACT_TRACKS: Record<1 | 2 | 3, string> = {
  1: '/audio/act1.mp3',
  2: '/audio/act2.mp3',
  3: '/audio/act3.mp3'
}
const TARGET_VOLUME = 0.65

function actForStory(storyId: string): 1 | 2 | 3 {
  if (storyId === 'persona') return 3
  if (['dna', 'ratio', 'creators', 'replay', 'comments', 'dms', 'twin', 'emojis', 'ads', 'sidequests'].includes(storyId)) {
    return 2
  }
  return 1
}

const activeAct = computed(() => actForStory(activeStoryId.value))
const audioEls: Partial<Record<1 | 2 | 3, HTMLAudioElement>> = {}
let fadeRafId: number | null = null
let audioUnlocked = false
let lastPlayedAct: 1 | 2 | 3 | null = null

function getOrCreateAudio(act: 1 | 2 | 3): HTMLAudioElement {
  if (!audioEls[act]) {
    const el = new Audio(ACT_TRACKS[act])
    el.loop = true
    el.preload = 'auto'
    el.volume = 0
    el.muted = muted.value
    audioEls[act] = el
  }
  return audioEls[act]!
}

function stopFade() {
  if (fadeRafId !== null) {
    cancelAnimationFrame(fadeRafId)
    fadeRafId = null
  }
}

function crossfadeToAct(nextAct: 1 | 2 | 3, durationMs = 700) {
  if (typeof window === 'undefined') return
  stopFade()
  const incoming = getOrCreateAudio(nextAct)
  incoming.muted = muted.value
  const outgoing = lastPlayedAct && lastPlayedAct !== nextAct ? audioEls[lastPlayedAct] : undefined
  lastPlayedAct = nextAct

  const shouldPlay = !paused.value && !overviewOpen.value && !muted.value
  if (shouldPlay && incoming.paused) {
    incoming.play().catch(() => {})
  }

  const fromIn = incoming.volume
  const fromOut = outgoing ? outgoing.volume : 0
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.max(0, Math.min(1, (now - start) / durationMs))
    incoming.volume = Math.max(0, Math.min(1, fromIn + (TARGET_VOLUME - fromIn) * t))
    if (outgoing) {
      outgoing.volume = Math.max(0, Math.min(1, fromOut * (1 - t)))
    }
    if (t < 1) {
      fadeRafId = requestAnimationFrame(step)
    } else {
      fadeRafId = null
      if (outgoing) {
        outgoing.pause()
        outgoing.volume = 0
      }
    }
  }
  fadeRafId = requestAnimationFrame(step)
}

function syncAudioState() {
  if (typeof window === 'undefined') return
  const el = getOrCreateAudio(activeAct.value)
  el.muted = muted.value
  if (paused.value || overviewOpen.value || muted.value) {
    el.pause()
    return
  }
  if (lastPlayedAct !== activeAct.value) {
    crossfadeToAct(activeAct.value)
    return
  }
  if (el.volume === 0) el.volume = TARGET_VOLUME
  if (el.paused) {
    el.play().then(() => { audioUnlocked = true }).catch(() => {})
  }
}

function toggleMute() {
  muted.value = !muted.value
  Object.values(audioEls).forEach((el) => {
    if (el) el.muted = muted.value
  })
  syncAudioState()
}

function unlockAudioOnGesture() {
  if (audioUnlocked) return
  const el = getOrCreateAudio(activeAct.value)
  el.muted = muted.value
  if (!paused.value && !overviewOpen.value && !muted.value) {
    el.volume = TARGET_VOLUME
    el.play().then(() => {
      audioUnlocked = true
      lastPlayedAct = activeAct.value
    }).catch(() => {})
  }
}

watch(activeAct, (act) => {
  crossfadeToAct(act)
})

watch([paused, overviewOpen], () => {
  syncAudioState()
})

watch(() => props.report.year, () => {
  currentIndex.value = 0
  elapsedMs.value = 0
  paused.value = false
})

onMounted(() => {
  rafId = requestAnimationFrame(tick)
  resetPhase(false)
  // Preload all 3 act tracks immediately so crossfades have zero buffering delay
  ;([1, 2, 3] as const).forEach((act) => {
    const el = getOrCreateAudio(act)
    el.load()
  })
  // Start Act 1 immediately (falls back to first user gesture if autoplay is blocked)
  crossfadeToAct(activeAct.value, 400)
  window.addEventListener('pointerdown', unlockAudioOnGesture, { passive: true })
  window.addEventListener('keydown', unlockAudioOnGesture, { passive: true })
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('blur', onWindowBlur)
  window.addEventListener('focus', onWindowFocus)
})

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
  if (screenshotTimer) clearTimeout(screenshotTimer)
  stopFade()
  Object.values(audioEls).forEach((el) => {
    if (!el) return
    el.pause()
    el.src = ''
  })
  phaseTimers.forEach(clearTimeout)
  window.removeEventListener('pointerdown', unlockAudioOnGesture)
  window.removeEventListener('keydown', unlockAudioOnGesture)
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('blur', onWindowBlur)
  window.removeEventListener('focus', onWindowFocus)
})
</script>

<template>
  <div
    class="fixed inset-0 z-40 flex flex-col items-center justify-center overflow-hidden overscroll-none touch-none"
    style="background: #0b0b0b; overscroll-behavior: none; touch-action: none;"
  >
    <!-- Subtle bold outer stripe background matching active card -->
    <div
      class="absolute inset-0 pointer-events-none opacity-15"
      style="background-image: repeating-linear-gradient(-45deg, #f6f2e8 0, #f6f2e8 1px, transparent 1px, transparent 22px);"
    />

    <!-- Top Control Bar -->
    <header class="relative z-20 w-full max-w-[460px] flex items-center justify-between px-3 py-2.5 sm:py-3">
      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase poster-btn-white cursor-pointer"
        style="background: #0b0b0b; color: #f6f2e8;"
        @click="emit('reset')"
      >
        <UIcon
          name="i-lucide-arrow-left"
          class="w-3.5 h-3.5"
        />
        Exit
      </button>

      <div class="flex items-center gap-2">
        <span
          v-if="report.isSample"
          class="px-2 py-1 font-mono text-[10px] font-bold uppercase"
          style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b;"
        >
          DEMO
        </span>

        <select
          v-if="report.availableYears.length > 1 && !report.isSample"
          :value="report.year"
          class="px-2 py-1 font-mono text-[11px] font-bold uppercase cursor-pointer outline-none"
          style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #f6f2e8;"
          aria-label="Select year"
          @change="emit('switchYear', Number(($event.target as HTMLSelectElement).value))"
        >
          <option
            v-for="y in report.availableYears"
            :key="y"
            :value="y"
            style="background: #0b0b0b;"
          >
            {{ y }}
          </option>
        </select>

        <button
          type="button"
          class="w-8 h-8 flex items-center justify-center cursor-pointer"
          style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #f6f2e8;"
          aria-label="All stories grid"
          title="All stories"
          @click="overviewOpen = true"
        >
          <UIcon
            name="i-lucide-layout-grid"
            class="w-4 h-4"
          />
        </button>

        <button
          type="button"
          class="w-8 h-8 flex items-center justify-center cursor-pointer"
          style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #f6f2e8;"
          :aria-label="muted ? 'Unmute music' : 'Mute music'"
          :title="muted ? 'Unmute' : 'Mute'"
          @click="toggleMute"
        >
          <UIcon
            :name="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
            class="w-4 h-4"
          />
        </button>

        <button
          type="button"
          class="w-8 h-8 flex items-center justify-center cursor-pointer"
          style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #f6f2e8;"
          :aria-label="paused ? 'Resume auto-play' : 'Pause auto-play'"
          :title="paused ? 'Play (Space)' : 'Pause (Space)'"
          @click="togglePause"
        >
          <UIcon
            :name="paused ? 'i-lucide-play' : 'i-lucide-pause'"
            class="w-4 h-4"
          />
        </button>

        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3 h-8 font-display uppercase text-xs font-bold poster-btn cursor-pointer disabled:opacity-60"
          style="background: #c8f700; color: #0b0b0b;"
          :disabled="exporting"
          @click="handleExport"
        >
          <UIcon
            :name="exporting ? 'i-lucide-loader-circle' : 'i-lucide-share'"
            class="w-3.5 h-3.5"
            :class="{ 'animate-spin': exporting }"
          />
          {{ exportFeedback || 'SHARE' }}
        </button>
      </div>
    </header>

    <!-- Story Card Frame -->
    <div class="relative z-10 flex items-center justify-center w-full flex-1 min-h-0 px-2 sm:px-4 pb-4">

      <!-- Main Flat Color-Blocked Story Poster -->
      <div
        class="relative w-full max-w-[420px] h-full max-h-[780px] overflow-hidden select-none touch-none overscroll-none"
        :style="{
          background: activeMeta.gradient,
          border: '3px solid #f6f2e8',
          boxShadow: '12px 12px 0 #c8f700',
          touchAction: 'none',
          overscrollBehavior: 'none'
        }"
        @pointerdown="onPointerDown"
        @pointerup="onPointerUp"
        @pointercancel="holdPaused = false; pointerDownAt = 0"
        @pointerleave="holdPaused = false"
        @wheel.prevent="onWheel"
      >
        <!-- Procedural 60fps Flat Geometric Motion Stage -->
        <MotionStage :scene="activeStoryId" />

        <!-- Hard-edged Top Segmented Progress Bars -->
        <div class="absolute top-0 left-0 right-0 z-30 px-3 pt-3 flex gap-1">
          <button
            v-for="(id, idx) in report.storyIds"
            :key="id"
            type="button"
            class="h-1.5 flex-1 overflow-hidden cursor-pointer"
            :style="{ background: isLightSlide ? 'rgba(11,11,11,0.22)' : 'rgba(255,255,255,0.28)' }"
            :aria-label="`Jump to story ${idx + 1}`"
            @click.stop="jumpTo(idx)"
          >
            <div
              class="h-full"
              :style="{
                width: `${progressFor(idx)}%`,
                background: isLightSlide ? '#0b0b0b' : '#ffffff'
              }"
            />
          </button>
        </div>

        <!-- Index counter -->
        <div
          class="absolute top-6 left-4 right-4 z-30 flex items-center justify-between font-mono text-[10px] font-bold uppercase pointer-events-none"
          :style="{ color: isLightSlide ? '#0b0b0b' : '#f6f2e8' }"
        >
          <span>{{ String(currentIndex + 1).padStart(2, '0') }}/{{ String(totalStories).padStart(2, '0') }}</span>
          <span v-if="paused">❚❚ PAUSED</span>
        </div>

        <!-- Vertical Reels-style Slide Transition Between Stories -->
        <Transition
          :name="direction === 'next' ? 'reel-next' : 'reel-prev'"
          mode="out-in"
        >
          <StorySlide
            :key="`${report.year}-${activeStoryId}`"
            :story-id="activeStoryId"
            :report="report"
            :paused="paused"
            :phase="phase"
            @export="handleExport"
            @replay="replay"
            @overview="overviewOpen = true"
            @advance-phase="advancePhase"
          />
        </Transition>

        <!-- Idle scroll hint -->
        <Transition name="k-fade-up">
          <button
            v-if="showScrollHint"
            type="button"
            class="absolute bottom-8 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em] whitespace-nowrap cursor-pointer animate-bounce"
            style="background: #0b0b0b; color: #c8f700; border: 2px solid #c8f700; box-shadow: 4px 4px 0 #0b0b0b;"
            @click.stop="goNext"
          >
            <UIcon name="i-lucide-chevron-up" class="w-3.5 h-3.5" />
            {{ phase < phaseMaxFor(activeStoryId) ? 'SCROLL / TAP FOR NEXT' : 'SWIPE UP FOR NEXT REEL' }}
          </button>
        </Transition>

        <!-- Bottom micro guide -->
        <div
          class="absolute bottom-2.5 left-4 right-4 z-30 flex items-center justify-between font-mono text-[9px] font-bold uppercase tracking-wider pointer-events-none opacity-65"
          :style="{ color: isLightSlide ? '#0b0b0b' : '#f6f2e8' }"
        >
          <span>↑ SWIPE / SCROLL ↓</span>
          <span>S EXPORT</span>
        </div>
      </div>

      <!-- Desktop Vertical Up/Down Buttons -->
      <div class="hidden md:flex flex-col gap-3 ml-6">
        <button
          type="button"
          class="w-12 h-12 flex items-center justify-center poster-btn-white disabled:opacity-25 cursor-pointer"
          style="background: #0b0b0b; color: #f6f2e8;"
          :disabled="currentIndex === 0 && phase === 0"
          aria-label="Previous step or reel"
          @click="goPrev"
        >
          <UIcon
            name="i-lucide-chevron-up"
            class="w-6 h-6"
          />
        </button>
        <button
          type="button"
          class="w-12 h-12 flex items-center justify-center poster-btn-white disabled:opacity-25 cursor-pointer"
          style="background: #0b0b0b; color: #f6f2e8;"
          :disabled="isLastStory && phase >= phaseMaxFor(activeStoryId)"
          aria-label="Next step or reel"
          @click="goNext"
        >
          <UIcon
            name="i-lucide-chevron-down"
            class="w-6 h-6"
          />
        </button>
      </div>
    </div>

    <!-- Screenshot Detected "Share?" Toast -->
    <Transition name="share-toast">
      <div
        v-if="screenshotPromptOpen"
        class="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 pl-4 pr-2 py-2"
        style="background: #ffe600; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 6px 6px 0 #ff3b1f;"
      >
        <span class="font-display uppercase text-xs sm:text-sm whitespace-nowrap">
          SCREENSHOT? SHARE?
        </span>
        <button
          type="button"
          class="px-3 py-1.5 font-mono text-[11px] font-bold uppercase whitespace-nowrap cursor-pointer"
          style="background: #0b0b0b; color: #c8f700;"
          @click="handleExport"
        >
          EXPORT 9:16 PNG
        </button>
        <button
          type="button"
          class="w-7 h-7 flex items-center justify-center cursor-pointer"
          aria-label="Dismiss"
          @click="screenshotPromptOpen = false"
        >
          <UIcon
            name="i-lucide-x"
            class="w-4 h-4"
          />
        </button>
      </div>
    </Transition>

    <WrappedOverviewModal
      v-model:open="overviewOpen"
      :report="report"
      :current-index="currentIndex"
      @jump="jumpTo"
    />
  </div>
</template>
