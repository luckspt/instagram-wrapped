<script setup lang="ts">
import {
  formatDuration,
  formatHour,
  formatNumber,
  formatShortDate,
  STORY_CATALOG,
  WEEKDAY_NAMES
} from '~/utils/igParser'
import type { WrappedReport } from '~/types/wrapped'

const props = defineProps<{
  storyId: string
  report: WrappedReport
  paused: boolean
  phase: number
}>()

const emit = defineEmits<{
  export: []
  replay: []
  overview: []
  advancePhase: []
}>()

const creatorTab = ref<'liked' | 'viewed'>('liked')
const emojiTab = ref<'all' | 'sent' | 'received'>('all')
watch(() => props.storyId, () => {
  creatorTab.value = 'liked'
  emojiTab.value = 'all'
})

const activeReactions = computed(() => {
  if (emojiTab.value === 'sent') return props.report.topReactionsSent.slice(0, 6)
  if (emojiTab.value === 'received') return props.report.topReactionsReceived.slice(0, 6)
  return props.report.topReactions.slice(0, 6)
})

const meta = computed(() => STORY_CATALOG[props.storyId] || STORY_CATALOG.intro!)
const ink = computed(() => meta.value.exportTheme.ink)
const isLightInk = computed(() => ink.value.toUpperCase() === '#FFFFFF' || ink.value.toUpperCase() === '#F6F2E8')

const lotrCount = computed(() => Math.max(1, Math.round(props.report.counts.estimatedWatchMinutes / 680)))
const topBinges = computed(() => {
  const list = props.report.rhythm.topSessions
  if (list && list.length > 0) return list.slice(0, 5)
  return props.report.rhythm.longestSession ? [props.report.rhythm.longestSession] : []
})
const maxBingeMinutes = computed(() => Math.max(...topBinges.value.map(s => s.durationMinutes), 1))
const isUsRegion = computed(() => {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    if (tz === 'Pacific/Honolulu' || tz.startsWith('US/')) return true
    if (
      /^America\/(New_York|Detroit|Kentucky|Indiana|Chicago|Menominee|North_Dakota|Denver|Boise|Phoenix|Los_Angeles|Anchorage|Juneau|Sitka|Metlakatla|Yakutat|Nome|Adak)/.test(tz)
    ) {
      return true
    }
    if (tz) return false
  } catch {
    // ignore
  }
  return typeof navigator !== 'undefined' && navigator.language === 'en-US'
})

const bingeComparisons = computed(() => {
  const mins = props.report.rhythm.longestSession?.durationMinutes ?? 0
  if (mins <= 0) return []
  const items: string[] = []

  // 1. Movies
  if (mins >= 60) {
    const movies = mins / 95
    items.push(movies >= 1.9 ? `${movies.toFixed(1)}× full movies` : `${movies.toFixed(1)}× a movie`)
  } else {
    items.push(`${Math.max(1, Math.round(mins / 22))} sitcom episodes`)
  }

  // 2. Travel / commute (US routes if US timezone, otherwise EU routes)
  if (mins < 45) {
    items.push('a cross-town commute')
  } else if (isUsRegion.value) {
    if (mins < 75) items.push('a NYC → Boston flight')
    else if (mins < 115) items.push('a LA → San Francisco flight')
    else if (mins < 165) items.push('a NYC → Chicago flight')
    else if (mins < 225) items.push('a NYC → Miami flight')
    else if (mins < 300) items.push('a NYC → Denver flight')
    else if (mins < 420) items.push('a NYC → LA flight')
    else items.push('a NYC → London flight')
  } else {
    if (mins < 75) items.push('a Lisbon → Porto flight')
    else if (mins < 115) items.push('a Lisbon → Madrid flight')
    else if (mins < 165) items.push('a London → Rome flight')
    else if (mins < 225) items.push('a Lisbon → London flight')
    else if (mins < 300) items.push('a Madrid → Berlin flight')
    else if (mins < 420) items.push('a Lisbon → Helsinki flight')
    else items.push('a Lisbon → NYC flight')
  }

  // 3. Reading (~40 pages/hour)
  const pages = Math.max(5, Math.round(mins * (40 / 60)))
  items.push(`~${pages} book pages`)

  return items
})
const commentsPerReel = computed(() => {
  if (props.report.counts.reelsLiked === 0) return '0'
  return (props.report.counts.reelCommentsLiked / props.report.counts.reelsLiked).toFixed(1)
})

const maxHourCount = computed(() => Math.max(...props.report.rhythm.hourly.map(h => h.count), 1))
const maxMonthCount = computed(() => Math.max(...props.report.rhythm.monthly.map(m => m.likedReels + m.sharedReels), 1))
const maxWeekdayCount = computed(() => Math.max(...props.report.rhythm.weekday, 1))
const maxTagCount = computed(() => Math.max(...props.report.topHashtags.map(t => t.count), 1))
const activeCreators = computed(() => creatorTab.value === 'liked' ? props.report.topLikedCreators.slice(0, 5) : props.report.topViewedCreators.slice(0, 5))
const maxCreatorCount = computed(() => Math.max(...activeCreators.value.map(c => c.count), 1))

// Activity heatmap — organise daily activity into ISO week columns (Mon–Sun)
const heatmapData = computed(() => {
  const days = props.report.dailyActivity
  if (!days.length) return { weeks: [] as Array<Array<{ date: string, total: number, level: number } | null>>, maxTotal: 1 }
  const maxTotal = Math.max(...days.map(d => d.total), 1)
  const byDate = new Map(days.map(d => [d.date, d.total]))
  // Find range: first Monday on or before first day, last Sunday on or after last day
  const firstDate = new Date(days[0]!.date + 'T00:00:00')
  const lastDate = new Date(days[days.length - 1]!.date + 'T00:00:00')
  // Start from Monday of first week
  const startOffset = (firstDate.getDay() + 6) % 7 // 0=Mon..6=Sun
  const start = new Date(firstDate.getTime() - startOffset * 86400000)
  // End at Sunday of last week
  const endOffset = (7 - lastDate.getDay()) % 7
  const end = new Date(lastDate.getTime() + endOffset * 86400000)
  const weeks: Array<Array<{ date: string, total: number, level: number } | null>> = []
  let cur = new Date(start)
  while (cur <= end) {
    const week: Array<{ date: string, total: number, level: number } | null> = []
    for (let d = 0; d < 7; d++) {
      const y = cur.getFullYear(), m = String(cur.getMonth()+1).padStart(2,'0'), day = String(cur.getDate()).padStart(2,'0')
      const dateKey = `${y}-${m}-${day}`
      const total = byDate.get(dateKey) ?? 0
      const level = total === 0 ? 0 : total < maxTotal * 0.25 ? 1 : total < maxTotal * 0.5 ? 2 : total < maxTotal * 0.75 ? 3 : 4
      week.push({ date: dateKey, total, level })
      cur = new Date(cur.getTime() + 86400000)
    }
    weeks.push(week)
  }
  return { weeks, maxTotal }
})

const dmSentPct = computed(() => {
  const total = props.report.counts.reelsSharedTotal || 1
  return Math.round((props.report.counts.reelsSharedSent / total) * 100)
})

const dmRoleVerdict = computed(() => {
  if (dmSentPct.value >= 60) return 'CERTIFIED REEL DEALER'
  if (dmSentPct.value >= 46) return 'CO-CONSPIRATOR'
  return 'PASSIVE RECEIVER'
})

const peakMonth = computed(() => {
  const list = props.report.rhythm.monthly
  if (list.length === 0) return null
  return [...list].sort((a, b) => (b.likedReels + b.sharedReels) - (a.likedReels + a.sharedReels))[0] || null
})

const dnaDiagnosis = computed(() => {
  const t = props.report.topHashtags
  return `3× #${t[0]?.tag || 'memes'} + 2× #${t[1]?.tag || 'chaos'} + 1× #${t[2]?.tag || 'sleep_debt'}`
})

// Sticker badge color helper
const kickerStyle = computed(() => ({
  background: '#0b0b0b',
  color: '#f6f2e8',
  border: isLightInk.value ? '2px solid #f6f2e8' : '2px solid #0b0b0b'
}))

// Intro hype milestone ticker (Spotify Wrapped style)
const MILESTONE_LADDER = [50, 100, 250, 500, 1000, 2000, 3500, 5000, 7500, 10000, 15000, 25000, 50000, 100000]
const MILESTONE_WORDS = [
  'WARMING UP...',
  'WAIT A SEC...',
  'SERIOUSLY?!',
  'NO WAY.'
]

const introMilestones = computed(() => {
  const actual = props.report.counts.reelsLiked
  if (actual <= 0) return [{ value: 0, label: 'UNREAL.', isFinal: true, bg: '#ff3b1f', color: '#f6f2e8' }]

  let candidates = MILESTONE_LADDER.filter(n => n < actual * 0.92)
  if (candidates.length < 4) {
    // Fallback to 4 evenly spaced clean numbers below actual
    const raw = [0.1, 0.3, 0.55, 0.8].map(f => Math.max(1, Math.round((actual * f) / 5) * 5 || Math.max(1, Math.floor(actual * f))))
    candidates = [...new Set(raw.filter(n => n > 0 && n < actual))]
  } else if (candidates.length > 4) {
    const picked: number[] = []
    for (let i = 0; i < 4; i++) {
      const idx = Math.round((i * (candidates.length - 1)) / 3)
      picked.push(candidates[idx]!)
    }
    candidates = [...new Set(picked)]
  }

  const accents: Array<{ bg: string, color: string }> = [
    { bg: '#f6f2e8', color: '#0b0b0b' },
    { bg: '#ffe600', color: '#0b0b0b' },
    { bg: '#00d4ff', color: '#0b0b0b' },
    { bg: '#ff1f7a', color: '#f6f2e8' }
  ]

  const steps = candidates.map((value, i) => {
    const palette = accents[i % accents.length]!
    return {
      value,
      label: MILESTONE_WORDS[i % MILESTONE_WORDS.length]!,
      isFinal: false,
      bg: palette.bg,
      color: palette.color
    }
  })

  steps.push({
    value: actual,
    label: 'UNREAL.',
    isFinal: true,
    bg: '#c8f700',
    color: '#0b0b0b'
  })
  return steps
})

const introStep = ref(0)
const introDisplayNumber = ref(0)
let introStepTimer: ReturnType<typeof setTimeout> | null = null
let introRafId: number | null = null

function clearIntroTimer() {
  if (introStepTimer) {
    clearTimeout(introStepTimer)
    introStepTimer = null
  }
  if (introRafId !== null) {
    cancelAnimationFrame(introRafId)
    introRafId = null
  }
}

function animateIntroNumber(from: number, to: number, durationMs = 360) {
  if (introRafId !== null) {
    cancelAnimationFrame(introRafId)
    introRafId = null
  }
  const start = performance.now()
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / durationMs)
    const eased = 1 - Math.pow(1 - t, 3)
    introDisplayNumber.value = Math.round(from + (to - from) * eased)
    if (t < 1) {
      introRafId = requestAnimationFrame(tick)
    } else {
      introDisplayNumber.value = to
      introRafId = null
    }
  }
  introRafId = requestAnimationFrame(tick)
}

function scheduleNextIntroStep() {
  if (introStepTimer) {
    clearTimeout(introStepTimer)
    introStepTimer = null
  }
  if (props.storyId !== 'intro' || props.phase >= 2 || props.paused) return
  const steps = introMilestones.value
  if (introStep.value >= steps.length - 1) return
  // Roll quickly (~360ms), then hold long enough to read the word
  const remaining = steps.length - 1 - introStep.value
  const holdDelay = remaining === 1 ? 1500 : 1450
  introStepTimer = setTimeout(() => {
    const prevVal = steps[introStep.value]?.value ?? 0
    introStep.value += 1
    const nextVal = steps[introStep.value]?.value ?? prevVal
    animateIntroNumber(prevVal, nextVal, 380)
    scheduleNextIntroStep()
  }, holdDelay)
}

const currentIntroMilestone = computed(() => {
  const steps = introMilestones.value
  return steps[Math.min(introStep.value, steps.length - 1)]!
})

watch(() => [props.storyId, props.paused, props.phase] as const, ([id, paused, phase], prev) => {
  const prevId = prev?.[0]
  if (id !== 'intro') {
    clearIntroTimer()
    return
  }
  if (id !== prevId) {
    introStep.value = 0
    const firstVal = introMilestones.value[0]?.value ?? 0
    introDisplayNumber.value = 0
    animateIntroNumber(0, firstVal, 380)
  }
  if (paused || phase >= 2) {
    clearIntroTimer()
    return
  }
  scheduleNextIntroStep()
}, { immediate: true })

onBeforeUnmount(() => clearIntroTimer())

// Twin card helpers
const twin = computed(() => props.report.topReelBuddies.find(b => !b.isGroup && b.longestStreakDays) || props.report.topReelBuddies[0])
const twinReelDealerIsMe = computed(() => {
  const t = twin.value
  if (!t) return true
  return t.sentReels >= t.receivedReels
})
// Interactive "who sends more" question on twin card
const twinGuess = ref<boolean | null>(null)
const twinGuessCorrect = computed(() => {
  if (twinGuess.value === null) return null
  return twinGuess.value === twinReelDealerIsMe.value
})

// DMs card — "who is your #1 accomplice?" interactive question
const buddies = computed(() => props.report.topReelBuddies.slice(0, 5))
const maxBuddyReels = computed(() => Math.max(...buddies.value.map(b => b.totalReels), 1))
// Shuffled order shown during the question phase (stable per story load)
const dmsShuffledOrder = ref<number[]>([])
const dmsGuessIdx = ref<number | null>(null)  // index into buddies[] the user guessed
const dmsGuessCorrect = computed(() => dmsGuessIdx.value === 0)  // buddy[0] is always the real #1

watch(() => props.storyId, () => {
  twinGuess.value = null
  dmsGuessIdx.value = null
  // Shuffle indices 0..4 for the question phase
  const idxs = buddies.value.map((_, i) => i)
  for (let i = idxs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [idxs[i], idxs[j]] = [idxs[j]!, idxs[i]!]
  }
  dmsShuffledOrder.value = idxs
}, { immediate: true })
</script>

<template>
  <div
    class="relative z-10 flex flex-col justify-between h-full w-full px-5 sm:px-6 pt-14 pb-16 overflow-y-auto no-scrollbar"
    :style="{ color: ink }"
  >
    <div class="shrink-0">
      <!-- Editorial index stamp (hidden during intro phase 2 which renders its own) -->
      <div
        v-if="storyId !== 'intro' || phase < 2"
        class="k-left inline-flex items-center gap-2 px-2.5 py-1 mb-4 font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
        :style="kickerStyle"
      >
        <span
          class="w-2 h-2 inline-block"
          :style="{ background: meta.accent === '#0B0B0B' ? '#C8F700' : meta.accent }"
        />
        {{ meta.kicker }}
      </div>

      <!-- ═══════════════════════════════════════════════════
           00. FIRST LIKES — two-step reveal
           Phase 0: "WHERE IT ALL STARTED."
           Phase 1: first reel card + OPEN REEL button
      ═══════════════════════════════════════════════════ -->
      <template v-if="storyId === 'firstlikes' && report.firstReelLike">
        <Transition name="k-fade-up">
          <div v-if="phase === 0" class="flex flex-col justify-center mt-2">
            <div
              class="k-stamp inline-flex self-start items-center gap-2 px-3 py-1 mb-4 font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
              style="background: #ff3b1f; color: #f6f2e8; border: 2px solid #f6f2e8; transform: rotate(-2deg);"
            >
              <span>●</span>
              <span>REEL #0001 · {{ report.year }}</span>
            </div>
            <h2
              class="k-slam font-display uppercase text-5xl sm:text-6xl leading-[0.86]"
              style="color: #c8f700;"
            >
              WHERE<br>IT ALL<br>STARTED.
            </h2>
            <div
              class="k-right k-d2 mt-6 p-4 flex items-center justify-between gap-3"
              style="background: #141414; border: 3px solid #c8f700; box-shadow: 7px 7px 0 #ff3b1f; transform: rotate(1deg);"
            >
              <div>
                <p class="font-mono text-[9px] font-bold uppercase tracking-[0.16em]" style="color: #9d9890;">
                  FIRST DOUBLE-TAP
                </p>
                <p class="font-display uppercase text-2xl sm:text-3xl leading-none mt-1" style="color: #f6f2e8;">
                  {{ formatShortDate(new Date(report.firstReelLike.ts * 1000).toISOString().slice(0, 10)) }}
                </p>
              </div>
              <span class="font-display text-3xl" style="color: #c8f700;">▶</span>
            </div>
            <p class="k-left k-d3 font-mono text-xs font-bold uppercase mt-5" style="color: #ffe600;">
              Your first liked reel of the year. Tap to reveal →
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #c8f700;"
            >
              WHERE IT<br>ALL STARTED.
            </h2>
            <div
              class="k-stamp k-d2 mt-6 p-5"
              style="background: #141414; color: #f6f2e8; border: 3px solid #c8f700; box-shadow: 8px 8px 0 #ff3b1f;"
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]" style="color: #c8f700;">
                {{ formatShortDate(new Date(report.firstReelLike.ts * 1000).toISOString().slice(0, 10)) }}
              </p>
              <p class="font-display uppercase text-2xl sm:text-3xl leading-none mt-2" style="color: #f6f2e8;">
                {{ report.firstReelLike.owner ? `@${report.firstReelLike.owner}` : 'FIRST REEL' }}
              </p>
              <p
                v-if="report.firstReelLike.caption"
                class="text-xs mt-3 line-clamp-4 leading-relaxed"
                style="color: #c8c5bc;"
              >
                "{{ report.firstReelLike.caption }}"
              </p>
              <a
                v-if="report.firstReelLike.url && !report.isSample"
                :href="report.firstReelLike.url"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center justify-center gap-1.5 w-full mt-5 px-4 py-3 font-mono text-xs font-bold uppercase poster-btn"
                style="background: #c8f700; color: #0b0b0b;"
                @click.stop
              >
                OPEN REEL ↗
              </a>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           01. INTRO — three-phase cinematic reveal
           Phase 0: identity + raw counts teaser
           Phase 1: "Let's break it all down." fade-up
           Phase 2: full lime reveal wipes in from bottom
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'intro'">
        <div>
          <h2
            class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88]"
            style="color: #0b0b0b;"
          >
            @{{ report.username }}.
          </h2>
          <p
            class="k-left k-d2 font-mono text-xs font-bold uppercase mt-3"
            style="color: #0b0b0b;"
          >
            {{ report.accountAgeYears ? `${report.accountAgeYears} YRS ON IG` : `${report.rhythm.activeDays} ACTIVE DAYS` }}
          </p>

          <div
            class="k-stamp k-d2 mt-6 px-5 py-8 text-center"
            style="background: #0b0b0b; color: #f6f2e8; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #ff3b1f;"
          >
            <p
              class="font-mono text-[10px] font-bold uppercase tracking-[0.18em]"
              style="color: #9d9890;"
            >
              {{ report.year }} // REELS LIKED
            </p>

            <p
              class="mt-4 font-display font-black leading-[0.86] tabular-nums"
              :class="currentIntroMilestone.isFinal ? 'text-6xl sm:text-7xl' : 'text-5xl sm:text-6xl'"
              :style="{ color: currentIntroMilestone.isFinal ? '#c8f700' : currentIntroMilestone.bg }"
            >
              {{ formatNumber(introDisplayNumber) }}
            </p>

            <div class="mt-4 min-h-[2.25rem] flex items-center justify-center">
              <span
                :key="`badge-${introStep}`"
                class="k-stamp inline-block px-3 py-1 font-display text-sm uppercase tracking-[0.06em]"
                :style="{
                  background: currentIntroMilestone.bg,
                  color: currentIntroMilestone.color,
                  border: '2px solid #0b0b0b',
                  transform: introStep % 2 === 0 ? 'rotate(-1.5deg)' : 'rotate(1.5deg)'
                }"
              >
                {{ currentIntroMilestone.label }}
              </span>
            </div>

            <p
              v-if="currentIntroMilestone.isFinal"
              class="k-fade-up font-mono text-[11px] font-bold uppercase mt-4 leading-snug"
              style="color: #9d9890;"
            >
              Shared {{ formatNumber(report.counts.reelsSharedTotal) }} in DMs.
              Binged ~{{ Math.round(report.counts.estimatedWatchMinutes / 60) }}h of video.
            </p>
          </div>

          <Transition name="k-fade-up">
            <p
              v-if="phase >= 1"
              class="font-display uppercase text-xl sm:text-2xl mt-5 leading-tight"
              style="color: #0b0b0b;"
            >
              Let's break it<br>all down.
            </p>
          </Transition>
        </div>

        <Transition name="k-reveal">
          <div
            v-if="phase >= 2"
            class="absolute inset-0 flex flex-col justify-between px-5 sm:px-6 pt-14 pb-16"
            style="background: #c8f700; z-index: 20;"
          >
            <div>
              <div
                class="k-left inline-flex items-center gap-2 px-2.5 py-1 mb-4 font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
                style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #0b0b0b;"
              >
                <span class="w-2 h-2 inline-block" style="background: #ff3b1f;" />
                FIG. 01 // RECAP
              </div>
              <h2
                class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88]"
                style="color: #0b0b0b;"
              >
                YOUR {{ report.year }}<br>REELS<br>WRAPPED.
              </h2>
              <p
                class="k-left k-d2 font-mono text-xs font-bold uppercase mt-3"
                style="color: #0b0b0b;"
              >
                @{{ report.username }} // {{ report.accountAgeYears ? `${report.accountAgeYears} YRS ON IG` : `${report.rhythm.activeDays} ACTIVE DAYS` }}
              </p>
              <div
                class="k-stamp k-d3 mt-6 p-5"
                style="background: #0b0b0b; color: #f6f2e8; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #ff3b1f;"
              >
                <p
                  class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
                  style="color: #c8f700;"
                >
                  WHAT YOU DO ON INSTAGRAM
                </p>
                <p
                  class="font-display text-7xl sm:text-8xl font-black leading-[0.88] mt-1"
                  style="color: #c8f700;"
                >
                  <CountUp :to="Math.round(report.counts.reelLikeSharePct)" suffix="%" />
                </p>
                <p class="font-display uppercase text-lg mt-2 leading-tight">
                  REELS VS {{ 100 - Math.round(report.counts.reelLikeSharePct) }}% POSTS.
                </p>
                <div class="mt-4 h-4 flex overflow-hidden p-0.5 gap-0.5" style="background: #242424;">
                  <div
                    class="h-full k-bar-x"
                    :style="{ width: `${report.counts.reelLikeSharePct}%`, background: '#c8f700' }"
                  />
                  <div
                    class="h-full k-bar-x"
                    :style="{ width: `${Math.max(0, 100 - report.counts.reelLikeSharePct)}%`, background: '#ff3b1f' }"
                  />
                </div>
                <div
                  class="flex justify-between font-mono text-[10px] font-bold mt-2 uppercase"
                  style="color: #c8c4b8;"
                >
                  <span style="color: #c8f700;">{{ formatNumber(report.counts.reelsLiked) }} REELS ({{ Math.round(report.counts.reelLikeSharePct) }}%)</span>
                  <span style="color: #ff6b4a;">{{ formatNumber(report.counts.postsLiked) }} POSTS ({{ 100 - Math.round(report.counts.reelLikeSharePct) }}%)</span>
                </div>
              </div>
              <div
                class="k-right k-d4 mt-4 inline-flex items-center gap-2 px-3 py-2 font-mono text-[11px] font-bold uppercase"
                style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 4px 4px 0 #0b0b0b;"
              >
                <span>{{ Math.round(report.counts.reelCommentSharePct) }}%</span>
                <span>OF COMMENT LIKES ON REELS</span>
              </div>
            </div>
            <div
              class="shrink-0 pt-3 flex items-center justify-between font-mono text-[10px] font-bold uppercase opacity-75"
              style="color: #0b0b0b;"
            >
              <span>@{{ report.username }}</span>
              <span>REELS WRAPPED '{{ String(report.year).slice(-2) }}</span>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           02. TALLY — hook: headline only. reveal: receipt.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'tally'">
        <h2 class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88] text-white">
          YOU WERE<br><span style="color: #ffe600;">BUSY.</span>
        </h2>

        <Transition name="k-fade-up">
          <div v-if="phase === 0" class="mt-5">
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase" style="color: #dde4ff;">
              How busy exactly?
            </p>
            <p class="k-stamp k-d3 font-display text-6xl sm:text-7xl font-black leading-none mt-4 text-white">
              <CountUp :to="report.counts.reelsLiked + report.counts.commentsLikedTotal + report.counts.reelsSharedTotal" />
            </p>
            <p class="k-left k-d4 font-mono text-xs font-bold uppercase mt-2" style="color: #ffe600;">
              TOTAL ACTIONS THIS YEAR
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <div
              class="k-slam mt-5 p-4 receipt-edge"
              style="background: #f6f2e8; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #0b0b0b;"
            >
              <div class="pt-2 space-y-2.5">
                <div
                  class="k-left k-d1 flex items-baseline justify-between pb-2"
                  style="border-bottom: 2px solid #0b0b0b;"
                >
                  <span class="font-mono text-xs font-bold uppercase">TOTAL ACTIONS</span>
                  <span class="font-display text-3xl leading-none" style="background: #ffe600; padding: 0 6px; color: #0b0b0b;">
                    <CountUp :to="report.counts.reelsLiked + report.counts.commentsLikedTotal + report.counts.reelsSharedTotal" />
                  </span>
                </div>
                <div
                  class="k-left k-d2 flex items-baseline justify-between pb-2"
                  style="border-bottom: 2px dashed #0b0b0b;"
                >
                  <span class="font-mono text-xs font-bold uppercase">REELS LIKED</span>
                  <span class="font-display text-3xl leading-none" style="color: #1b45f5;">
                    <CountUp :to="report.counts.reelsLiked" />
                  </span>
                </div>
                <div
                  class="k-right k-d3 flex items-baseline justify-between pb-2"
                  style="border-bottom: 2px dashed #0b0b0b;"
                >
                  <span class="font-mono text-xs font-bold uppercase">COMMENTS LIKED</span>
                  <span class="font-display text-3xl leading-none">
                    <CountUp :to="report.counts.commentsLikedTotal" />
                  </span>
                </div>
                <div
                  class="k-left k-d4 pb-2"
                  style="border-bottom: 2px dashed #0b0b0b;"
                >
                  <div class="flex items-baseline justify-between">
                    <span class="font-mono text-xs font-bold uppercase">REELS IN DMS</span>
                    <span class="font-display text-3xl leading-none" style="color: #ff1f7a;">
                      <CountUp :to="report.counts.reelsSharedTotal" />
                    </span>
                  </div>
                  <div class="flex justify-end gap-2 font-mono text-[9px] font-bold uppercase mt-1">
                    <span style="color: #1b45f5;">↑ {{ formatNumber(report.counts.reelsSharedSent) }} SENT</span>
                    <span style="color: #6b665d;">·</span>
                    <span style="color: #ff1f7a;">{{ formatNumber(report.counts.reelsSharedReceived) }} RECV ↓</span>
                  </div>
                </div>
                <div
                  class="k-right k-d5 flex items-baseline justify-between pb-2"
                  style="border-bottom: 2px dashed #0b0b0b;"
                >
                  <span class="font-mono text-xs font-bold uppercase">VIEWED (30D)</span>
                  <span class="font-display text-2xl leading-none">
                    <CountUp :to="report.counts.reelsViewed" />
                  </span>
                </div>
                <div class="k-left k-d6 flex items-baseline justify-between">
                  <span class="font-mono text-xs font-bold uppercase">EST. WATCH TIME</span>
                  <span
                    class="font-display text-3xl leading-none"
                    style="background: #ffe600; padding: 0 6px;"
                  >
                    <CountUp :to="Math.round(report.counts.estimatedWatchMinutes / 60)" suffix="H" />
                  </span>
                </div>
              </div>
            </div>
            <div
              class="k-stamp k-d7 mt-4 p-3 font-mono text-xs font-bold uppercase leading-snug"
              style="background: #0b0b0b; color: #ffe600; border: 2px solid #ffe600;"
            >
              = LORD OF THE RINGS EXTENDED TRILOGY {{ lotrCount }}×
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           03. RHYTHM — hook: the question. reveal: peak hour + chart.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'rhythm'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.9] text-white">
              WHEN DO YOU<br>ACTUALLY<br>PUT IT DOWN?
            </h2>
            <p class="k-left k-d3 font-mono text-sm font-bold uppercase mt-4" style="color: #ff3b1f;">
              We checked.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.9] text-white">
              PEAK<br>DOOMSCROLL:<br>
              <span style="color: #c8f700;">{{ formatHour(report.rhythm.peakHour) }}</span>
            </h2>
            <div
              class="k-stamp k-d2 mt-4 p-3.5 flex items-center gap-3"
              style="background: #ff3b1f; color: #f6f2e8; border: 3px solid #f6f2e8; box-shadow: 6px 6px 0 #c8f700;"
            >
              <span class="text-3xl shrink-0">{{ report.rhythm.chronotypeEmoji }}</span>
              <div>
                <p class="font-display uppercase text-base sm:text-lg leading-none">
                  {{ report.rhythm.chronotype }}
                </p>
                <p class="text-[11px] font-medium mt-1 leading-tight">
                  {{ report.rhythm.chronotypeBlurb }}
                </p>
              </div>
            </div>
            <div
              class="k-slam k-d3 mt-4 p-3.5"
              style="background: #141414; border: 2px solid #f6f2e8;"
            >
              <div class="flex items-end gap-[2px] h-28">
                <div
                  v-for="(h, i) in report.rhythm.hourly"
                  :key="h.hour"
                  class="flex-1 k-bar-y"
                  :style="{
                    height: `${Math.max(8, (h.count / maxHourCount) * 100)}%`,
                    background: h.hour === report.rhythm.peakHour ? '#c8f700' : (h.hour < 5 ? '#ff3b1f' : '#f6f2e8'),
                    animationDelay: `${i * 20}ms`
                  }"
                />
              </div>
              <div
                class="flex justify-between font-mono text-[9px] font-bold mt-2"
                style="color: #a9a499;"
              >
                <span>00H</span><span>06H</span><span>12H</span><span>18H</span><span>23H</span>
              </div>
            </div>
            <div class="k-left k-d4 grid grid-cols-2 gap-3 mt-3">
              <div class="p-3" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-2xl leading-none">
                  <CountUp :to="Math.round(report.rhythm.lateNightPct)" suffix="%" />
                </p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">12 AM – 5 AM</p>
              </div>
              <div class="p-3" style="background: #f6f2e8; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-2xl leading-none uppercase">{{ WEEKDAY_NAMES[report.rhythm.peakWeekday] }}</p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">HEAVIEST DAY</p>
              </div>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           04. CALENDAR — hook: unlabelled chart shape. reveal: peak month + busiest day.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'calendar'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.9] text-white">
              ONE MONTH<br>WENT<br>HARDER.
            </h2>
            <!-- Months roll in one by one, peak goes last in accent color -->
            <div class="mt-5 flex flex-wrap gap-x-3 gap-y-1.5">
              <span
                v-for="(m, i) in report.rhythm.monthly"
                :key="m.month"
                class="font-display uppercase text-xl sm:text-2xl leading-none k-slam"
                :style="{
                  color: peakMonth?.month === m.month ? '#ffe600' : 'rgba(255,255,255,0.35)',
                  animationDelay: `${i * 110}ms`,
                  fontWeight: peakMonth?.month === m.month ? '900' : '400'
                }"
              >
                {{ m.month }}
              </span>
            </div>
            <p class="k-left k-d7 font-mono text-xs font-bold uppercase mt-4" style="color: #ffe600; animation-delay: 1400ms;">
              One stands out.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.9] text-white">
              PEAK<br>MONTH:<br>
              <span style="color: #ffe600;">{{ peakMonth?.month?.toUpperCase() || 'MID-YEAR' }}.</span>
            </h2>
            <div
              class="k-slam k-d2 mt-4 p-3.5"
              style="background: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 6px 6px 0 #ffe600;"
            >
              <div class="flex items-end gap-1.5 h-28">
                <div
                  v-for="(m, i) in report.rhythm.monthly"
                  :key="m.month"
                  class="flex-1 flex flex-col items-center gap-1 h-full justify-end"
                >
                  <div
                    class="w-full k-bar-y"
                    :style="{
                      height: `${Math.max(10, ((m.likedReels + m.sharedReels) / maxMonthCount) * 100)}%`,
                      background: peakMonth?.month === m.month ? '#ffe600' : '#f6f2e8',
                      animationDelay: `${i * 30}ms`
                    }"
                  />
                  <span class="font-mono text-[9px] font-bold text-white">{{ m.month.slice(0, 1) }}</span>
                </div>
              </div>
            </div>
            <div
              v-if="report.rhythm.busiestDay"
              class="k-right k-d3 mt-4 p-4"
              style="background: #ffe600; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 6px 6px 0 #0b0b0b;"
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.14em]">SINGLE BIGGEST DAY</p>
              <p class="font-display uppercase text-2xl sm:text-3xl leading-none mt-1">
                {{ formatShortDate(report.rhythm.busiestDay.date) }}
              </p>
              <p class="font-mono text-[11px] font-bold mt-2 uppercase">
                {{ formatNumber(report.rhythm.busiestDay.likedReels) }} LIKED · {{ formatNumber(report.rhythm.busiestDay.sharedReels) }} DM'D
              </p>
            </div>
            <div class="k-left k-d4 flex items-center justify-between mt-3 gap-2">
              <div class="flex-1 px-3 py-2.5" style="background: #0b0b0b; color: #ffe600;">
                <p class="font-display text-2xl leading-none">{{ report.rhythm.longestStreakDays }}D</p>
                <p class="font-mono text-[9px] uppercase mt-0.5 text-white">MAX STREAK</p>
              </div>
              <div class="flex-1 px-3 py-2.5" style="background: #f6f2e8; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-2xl leading-none">{{ report.rhythm.activeDays }}</p>
                <p class="font-mono text-[9px] uppercase mt-0.5">ACTIVE DAYS</p>
              </div>
            </div>
            <div class="k-slam k-d5 flex gap-1 mt-3">
              <div
                v-for="(val, i) in report.rhythm.weekday"
                :key="i"
                class="flex-1 py-1.5 text-center font-mono text-[9px] font-bold uppercase"
                :style="{
                  background: (val / maxWeekdayCount) > 0.85 ? '#0b0b0b' : ((val / maxWeekdayCount) > 0.65 ? '#ffe600' : 'rgba(255,255,255,0.85)'),
                  color: (val / maxWeekdayCount) > 0.85 ? '#ffe600' : '#0b0b0b',
                  border: '1.5px solid #0b0b0b'
                }"
              >
                {{ WEEKDAY_NAMES[i]?.slice(0, 2) }}
              </div>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           05. SESSION — hook: "just one more" + session count. reveal: the duration.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'session' && report.rhythm.longestSession">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              "JUST <span style="color: #ff1f7a;">ONE</span><br>MORE REEL."
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #3b3732;">
              You said that {{ report.rhythm.sessionsCount }} times this year.
            </p>
            <p class="k-left k-d3 font-mono text-xs font-bold uppercase mt-2" style="color: #ff1f7a;">
              Your longest session though...
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              "JUST <span style="color: #ff1f7a;">ONE</span><br>MORE REEL."
            </h2>
            <div
              class="k-stamp k-d2 mt-4 p-4 text-center"
              style="background: #0b0b0b; color: #f6f2e8; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #ff1f7a;"
            >
              <p
                class="font-mono text-[10px] font-bold uppercase tracking-[0.18em]"
                style="color: #ff1f7a;"
              >
                LONGEST NONSTOP BINGE
              </p>
              <p
                class="font-display text-5xl sm:text-6xl font-black leading-none mt-1.5"
                style="color: #ffe600;"
              >
                {{ formatDuration(report.rhythm.longestSession.durationMinutes) }}
              </p>
              <p class="font-mono text-[10px] font-bold uppercase mt-2">
                {{ report.rhythm.longestSession.actions }} ACTIONS · GAP &lt; 25 MIN
              </p>
              <div v-if="bingeComparisons.length" class="flex flex-wrap justify-center gap-1.5 mt-3">
                <span
                  v-for="cmp in bingeComparisons"
                  :key="cmp"
                  class="px-2 py-0.5 font-mono text-[9px] font-bold uppercase"
                  style="background: #1f1f1f; color: #ffe600; border: 1px solid #ffe600;"
                >
                  ≈ {{ cmp }}
                </span>
              </div>
            </div>

            <!-- Top 5 binges -->
            <div v-if="topBinges.length" class="k-left k-d3 mt-3 space-y-1.5">
              <p class="font-mono text-[9px] font-bold uppercase tracking-[0.14em]" style="color: #3b3732;">
                TOP {{ topBinges.length }} BINGES
              </p>
              <div
                v-for="(s, i) in topBinges"
                :key="s.startTs"
                class="px-2.5 py-1.5"
                :style="{
                  background: i === 0 ? '#ffe600' : '#f6f2e8',
                  color: '#0b0b0b',
                  border: '2px solid #0b0b0b',
                  boxShadow: i === 0 ? '3px 3px 0 #0b0b0b' : '2px 2px 0 #0b0b0b'
                }"
              >
                <div class="flex items-center justify-between gap-2 font-mono text-[10px] font-bold uppercase">
                  <span class="truncate">{{ i + 1 }}. {{ formatShortDate(new Date(s.startTs * 1000).toISOString().slice(0, 10)) }}</span>
                  <span class="shrink-0">{{ formatDuration(s.durationMinutes) }} · {{ s.actions }}</span>
                </div>
                <div class="mt-1 h-1.5" style="background: rgba(0,0,0,0.12);">
                  <div
                    class="h-full k-bar-x"
                    :style="{
                      width: `${Math.max(12, (s.durationMinutes / maxBingeMinutes) * 100)}%`,
                      background: i === 0 ? '#ff1f7a' : '#0b0b0b'
                    }"
                  />
                </div>
              </div>
            </div>

            <div class="k-left k-d4 grid grid-cols-3 gap-2 mt-3">
              <div
                class="p-2.5 text-center"
                style="background: #1b45f5; color: #ffffff; border: 2px solid #0b0b0b; box-shadow: 4px 4px 0 #0b0b0b;"
              >
                <p class="font-display text-xl leading-none">{{ report.rhythm.sessionsCount }}</p>
                <p class="font-mono text-[9px] uppercase mt-0.5">SESSIONS</p>
              </div>
              <div
                class="p-2.5 text-center"
                style="background: #ff1f7a; color: #ffffff; border: 2px solid #0b0b0b; box-shadow: 4px 4px 0 #0b0b0b;"
              >
                <p class="font-display text-xl leading-none">{{ report.rhythm.sessionsOver60m }}</p>
                <p class="font-mono text-[9px] uppercase mt-0.5">OVER 1H</p>
              </div>
              <div
                class="p-2.5 text-center"
                style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 4px 4px 0 #0b0b0b;"
              >
                <p class="font-display text-xl leading-none">{{ report.rhythm.avgSessionMinutes }}M</p>
                <p class="font-mono text-[9px] uppercase mt-0.5">AVG</p>
              </div>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           06. DNA — hook: "Instagram knows you." reveal: tag bars.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'dna'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88] text-white">
              INSTAGRAM<br>KNOWS YOU<br><span style="color: #ffe600;">BETTER THAN<br>YOU THINK.</span>
            </h2>
            <p class="k-left k-d3 font-mono text-sm font-bold uppercase mt-4" style="color: #ffd6e8;">
              Here's the formula it built.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88] text-white">
              ALGORITHM<br><span style="color: #ffe600;">DNA.</span>
            </h2>
            <p
              class="k-left k-d2 font-mono text-[11px] font-bold uppercase mt-2"
              style="color: #0b0b0b; background: #ffe600; display: inline-block; padding: 3px 8px;"
            >
              {{ dnaDiagnosis }}
            </p>
            <div class="mt-5 space-y-2">
              <div
                v-for="(tag, i) in report.topHashtags.slice(0, 7)"
                :key="tag.tag"
                class="flex items-center justify-between px-3 py-2 font-mono text-xs font-bold uppercase"
                :class="i % 2 === 0 ? 'k-left' : 'k-right'"
                :style="{
                  width: `${Math.max(54, (tag.count / maxTagCount) * 100)}%`,
                  background: i === 0 ? '#ffe600' : (i === 1 ? '#00d4ff' : (i % 2 === 0 ? '#0b0b0b' : '#f6f2e8')),
                  color: i === 0 || i === 1 || i % 2 === 1 ? '#0b0b0b' : '#f6f2e8',
                  border: '2px solid #0b0b0b',
                  boxShadow: '4px 4px 0 #0b0b0b',
                  animationDelay: `${140 + i * 60}ms`
                }"
              >
                <span class="truncate">#{{ tag.tag }}</span>
                <span class="ml-2 shrink-0">{{ tag.count }}</span>
              </div>
            </div>
            <p class="k-slam k-d7 font-mono text-[10px] font-bold uppercase mt-4 text-white/90">
              FILTERED OUT: #FYP #VIRAL #REELS #EXPLORE
            </p>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           07. RATIO — hook: verdict label + question. reveal: the percentage.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'ratio'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              HOW PICKY<br>ARE YOU<br>REALLY?
            </h2>
            <p
              class="k-left k-d2 text-sm font-medium mt-4"
              style="color: #0b0b0b;"
            >
              You watched <strong class="font-black">{{ formatNumber(report.likeBehavior.viewedCount) }}</strong> reels in a <strong class="font-black">30-day</strong> window.<br>
              How many got the double-tap?
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              {{ report.likeBehavior.verdict }}
            </h2>
            <p class="k-left k-d2 text-xs sm:text-sm font-bold mt-2" style="color: #0b0b0b;">
              {{ report.likeBehavior.verdictSub }}
            </p>
            <div
              class="k-stamp k-d3 mt-6 p-6 text-center"
              style="background: #1b45f5; color: #ffffff; border: 3px solid #0b0b0b; box-shadow: 10px 10px 0 #0b0b0b;"
            >
              <p
                class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
                style="color: #ffe600;"
              >
                DOUBLE-TAP RATE
              </p>
              <p class="font-display text-7xl sm:text-8xl font-black leading-[0.9] mt-1">
                <CountUp :to="report.likeBehavior.likeRatePct" :decimals="1" suffix="%" />
              </p>
              <div class="mt-4 h-5 p-1" style="background: #0b0b0b;">
                <div
                  class="h-full k-bar-x"
                  :style="{ width: `${Math.min(100, Math.max(8, report.likeBehavior.likeRatePct))}%`, background: '#ffe600' }"
                />
              </div>
              <p class="font-mono text-[11px] font-bold uppercase mt-3">
                {{ formatNumber(report.likeBehavior.likedFromViewedCount) }} LIKED / {{ formatNumber(report.likeBehavior.viewedCount) }} VIEWED
              </p>
            </div>
            <p
              class="k-left k-d4 font-mono text-[10px] font-bold uppercase mt-4"
              style="color: #0b0b0b;"
            >
              WINDOW: {{ report.likeBehavior.windowLabel }} (META 30D LOG)
            </p>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           08. CREATORS — hook: #1 name teased as ???. reveal: full leaderboard.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'creators'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              LIVING<br>RENT-FREE.
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #0b0b0b;">
              Your #1 most-liked creator this year:
            </p>
            <div
              class="k-stamp k-d3 mt-3 p-5"
              style="background: #0b0b0b; color: #ffe600; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #ffe600;"
            >
              <p class="font-display text-4xl sm:text-5xl uppercase leading-none tracking-widest">???</p>
              <p class="font-mono text-xs font-bold uppercase mt-2" style="color: #9d9890;">
                {{ report.topLikedCreators[0]?.count || 0 }} reels liked from them.
              </p>
            </div>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              LIVING<br>RENT-FREE.
            </h2>
            <div
              v-if="report.topViewedCreators.length >= 3"
              class="k-left k-d2 inline-flex mt-3"
              style="border: 2px solid #0b0b0b;"
              @click.stop
            >
              <button
                type="button"
                class="px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                :style="creatorTab === 'liked' ? { background: '#0b0b0b', color: '#ffe600' } : { background: '#f6f2e8', color: '#0b0b0b' }"
                @click="creatorTab = 'liked'"
              >
                LIKED ({{ report.year }})
              </button>
              <button
                type="button"
                class="px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                :style="creatorTab === 'viewed' ? { background: '#0b0b0b', color: '#ffe600' } : { background: '#f6f2e8', color: '#0b0b0b' }"
                @click="creatorTab = 'viewed'"
              >
                VIEWED (30D)
              </button>
            </div>
            <div class="mt-4 space-y-2">
              <div
                v-for="(c, i) in activeCreators"
                :key="`${creatorTab}-${c.username}`"
                class="p-2.5 k-left"
                :style="{
                  background: i === 0 ? '#ffe600' : '#f6f2e8',
                  color: '#0b0b0b',
                  border: '2px solid #0b0b0b',
                  boxShadow: '4px 4px 0 #0b0b0b',
                  animationDelay: `${120 + i * 55}ms`
                }"
              >
                <div class="flex items-center justify-between gap-2">
                  <span class="font-display text-sm uppercase truncate">
                    {{ i + 1 }}. @{{ c.username }}
                  </span>
                  <span class="font-mono text-xs font-bold shrink-0">{{ c.count }}</span>
                </div>
                <div class="mt-1.5 h-2" style="background: rgba(0,0,0,0.14);">
                  <div
                    class="h-full k-bar-x"
                    :style="{ width: `${Math.max(10, (c.count / maxCreatorCount) * 100)}%`, background: i === 0 ? '#ff1f7a' : '#0b0b0b' }"
                  />
                </div>
              </div>
            </div>
            <div
              v-if="report.topNoLikeCreator"
              class="k-right k-d6 mt-3 p-3 font-mono text-[11px] font-bold uppercase"
              style="background: #0b0b0b; color: #f6f2e8; border: 2px solid #0b0b0b;"
            >
              <span style="color: #ff1f7a;">0 LIKES GIVEN:</span> @{{ report.topNoLikeCreator.username }} ({{ report.topNoLikeCreator.count }}× WATCHED)
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           09. REPLAY — hook: "one reel broke you." reveal: the count + details.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'replay' && report.topRepeatVideo">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88] text-white">
              ONE REEL<br><span style="color: #c8f700;">BROKE YOU.</span>
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #e6daff;">
              {{ report.topRepeatVideo.owner ? `@${report.topRepeatVideo.owner}` : 'Someone' }} got you good.
            </p>
            <p class="k-left k-d3 font-mono text-xs font-bold uppercase mt-2" style="color: #c8f700;">
              You played it back...
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88] text-white">
              INFINITE<br><span style="color: #c8f700;">LOOP.</span>
            </h2>
            <div
              class="k-stamp k-d2 mt-6 p-6 text-center"
              style="background: #0b0b0b; color: #f6f2e8; border: 3px solid #c8f700; box-shadow: 10px 10px 0 #c8f700;"
            >
              <p
                class="font-mono text-[10px] font-bold uppercase tracking-[0.18em]"
                style="color: #c8f700;"
              >
                MOST REPEATED VIDEO
              </p>
              <p
                class="font-display text-8xl font-black leading-none mt-2"
                style="color: #c8f700;"
              >
                <CountUp :to="report.topRepeatVideo.count" suffix="×" />
              </p>
              <p class="font-display uppercase text-lg mt-2 text-white">
                {{ report.topRepeatVideo.owner ? `@${report.topRepeatVideo.owner}` : 'IG REEL' }}
              </p>
              <p
                v-if="report.topRepeatVideo.caption"
                class="text-xs mt-2 line-clamp-3"
                style="color: #d1ccc0;"
              >
                "{{ report.topRepeatVideo.caption }}"
              </p>
              <a
                v-if="report.topRepeatVideo.url && !report.isSample"
                :href="report.topRepeatVideo.url"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center gap-1.5 mt-4 px-4 py-2 font-mono text-xs font-bold uppercase poster-btn"
                style="background: #c8f700; color: #0b0b0b;"
                @click.stop
              >
                OPEN REEL ↗
              </a>
            </div>
            <div class="k-left k-d4 mt-4 flex gap-3 font-mono text-xs font-bold uppercase">
              <div class="flex-1 p-3" style="background: #f6f2e8; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <div class="font-display text-xl">{{ formatNumber(report.counts.videosWatchedTotal) }}</div>
                <div class="text-[9px]">IMPRESSIONS</div>
              </div>
              <div class="flex-1 p-3" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <div class="font-display text-xl">{{ formatNumber(report.counts.videosWatchedUnique) }}</div>
                <div class="text-[9px]">UNIQUE</div>
              </div>
            </div>
            <p
              class="k-left k-d5 font-mono text-[10px] font-bold uppercase mt-3"
              style="color: #e6daff;"
            >
              WINDOW: {{ report.likeBehavior.windowLabel }} (META 30D LOG)
            </p>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           10. COMMENTS — hook: "you didn't just watch." reveal: total + drama award.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'comments'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              YOU DIDN'T<br>JUST WATCH.
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #2b1504;">
              You went full comment section.<br>Every. Single. Thread.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              YOU READ<br><span style="color: #f6f2e8;">EVERY</span> REPLY.
            </h2>
            <div
              class="k-left k-d2 mt-5 p-4"
              style="background: #f6f2e8; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #0b0b0b;"
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.14em]">
                COMMENTS LIKED ({{ report.year }})
              </p>
              <p class="font-display text-5xl sm:text-6xl font-black leading-none mt-1">
                <CountUp :to="report.counts.commentsLikedTotal" />
              </p>
              <p
                class="font-mono text-[11px] font-bold uppercase mt-2"
                style="color: #ff6b00;"
              >
                {{ commentsPerReel }} PER LIKED REEL
                <span v-if="report.counts.commentsWritten > 0"> · {{ report.counts.commentsWritten }} WRITTEN</span>
              </p>
            </div>
            <div
              v-if="report.topCommentDramaReel"
              class="k-stamp k-d3 mt-4 p-4"
              style="background: #0b0b0b; color: #f6f2e8; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #f6f2e8;"
            >
              <p
                class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
                style="color: #ffe600;"
              >
                ★ DRAMA THREAD AWARD
              </p>
              <p
                class="font-display uppercase text-3xl sm:text-4xl leading-none mt-1.5"
                style="color: #ffe600;"
              >
                {{ report.topCommentDramaReel.count }} COMMENTS
              </p>
              <p class="text-xs font-medium mt-1.5" style="color: #f6f2e8;">
                liked on ONE single reel{{ report.topCommentDramaReel.owner ? ` by @${report.topCommentDramaReel.owner}` : '' }}.
              </p>
              <a
                v-if="report.topCommentDramaReel.url && !report.isSample"
                :href="report.topCommentDramaReel.url"
                target="_blank"
                rel="noopener"
                class="inline-flex items-center gap-1 mt-3 px-3 py-1.5 font-mono text-[10px] font-bold uppercase"
                style="background: #ff6b00; color: #0b0b0b;"
                @click.stop
              >
                REVISIT DRAMA ↗
              </a>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           11. DMS — hook: role verdict. reveal: buddy breakdown.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'dms'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #c8f700;"
            >
              {{ dmRoleVerdict }}
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #cac6be;">
              {{ formatNumber(report.counts.reelsSharedTotal) }} reels exchanged in DMs.
            </p>
            <div
              class="k-stamp k-d3 mt-4 p-3.5"
              style="background: #1b45f5; color: #ffffff; border: 2px solid #f6f2e8;"
            >
              <div class="flex justify-between font-mono text-[11px] font-bold uppercase mb-2">
                <span style="color: #c8f700;">SENT {{ dmSentPct }}%</span>
                <span>{{ formatNumber(report.counts.reelsSharedTotal) }} TOTAL</span>
                <span>RECV {{ 100 - dmSentPct }}%</span>
              </div>
              <div class="h-4 flex" style="background: #0b0b0b; border: 2px solid #0b0b0b;">
                <div
                  class="h-full k-bar-x"
                  :style="{ width: `${dmSentPct}%`, background: '#c8f700' }"
                />
              </div>
            </div>
            <p class="k-left k-d4 font-mono text-xs font-bold uppercase mt-3" style="color: #c8f700;">
              Who were your biggest accomplices?
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #c8f700;"
            >
              {{ dmRoleVerdict }}
            </h2>
            <div
              class="k-slam k-d2 mt-4 p-3.5"
              style="background: #1b45f5; color: #ffffff; border: 2px solid #f6f2e8;"
            >
              <div class="flex justify-between font-mono text-[11px] font-bold uppercase mb-2">
                <span style="color: #c8f700;">SENT {{ dmSentPct }}%</span>
                <span>{{ formatNumber(report.counts.reelsSharedTotal) }} TOTAL</span>
                <span>RECV {{ 100 - dmSentPct }}%</span>
              </div>
              <div class="h-4 flex" style="background: #0b0b0b; border: 2px solid #0b0b0b;">
                <div
                  class="h-full k-bar-x"
                  :style="{ width: `${dmSentPct}%`, background: '#c8f700' }"
                />
              </div>
            </div>
            <!-- Interactive #1 accomplice quiz when not yet guessed -->
            <div v-if="dmsGuessIdx === null" class="mt-3 space-y-2" @click.stop>
              <p class="font-mono text-[10px] font-bold uppercase mb-1" style="color: #ffe600;">
                TAP WHO IS YOUR #1 ACCOMPLICE:
              </p>
              <button
                v-for="(origIdx, pos) in dmsShuffledOrder"
                :key="buddies[origIdx]?.name ?? origIdx"
                type="button"
                class="w-full px-3 py-2.5 text-left font-display uppercase text-sm cursor-pointer k-left"
                :style="{
                  background: '#1a1a1a',
                  color: '#f6f2e8',
                  border: '2px solid #f6f2e8',
                  boxShadow: '3px 3px 0 #c8f700',
                  animationDelay: `${100 + pos * 55}ms`
                }"
                @click="dmsGuessIdx = origIdx"
              >
                {{ buddies[origIdx]?.name }}{{ buddies[origIdx]?.isGroup ? ' (GC)' : '' }}
              </button>
            </div>

            <!-- Revealed sorted leaderboard with proportional bars -->
            <div v-else class="mt-3 space-y-2">
              <div
                class="px-3 py-2 flex items-center justify-between"
                :style="{
                  background: dmsGuessCorrect ? '#c8f700' : '#ff3b1f',
                  color: '#0b0b0b',
                  border: '2px solid #0b0b0b'
                }"
              >
                <span class="font-display uppercase text-base leading-none">
                  {{ dmsGuessCorrect ? '✓ CORRECT.' : '✗ WRONG.' }}
                </span>
                <span class="font-mono text-[10px] font-bold uppercase">
                  #1: {{ buddies[0]?.name }}
                </span>
              </div>
              <div
                v-for="(b, i) in buddies"
                :key="b.name"
                class="px-3 py-2"
                :class="i % 2 === 0 ? 'k-left' : 'k-right'"
                :style="{
                  background: i === 0 ? '#c8f700' : '#f6f2e8',
                  color: '#0b0b0b',
                  border: '2px solid #0b0b0b',
                  animationDelay: `${130 + i * 55}ms`
                }"
              >
                <div class="flex items-center justify-between gap-2">
                  <div class="font-display uppercase text-sm truncate">
                    {{ i + 1 }}. {{ b.name }}{{ b.isGroup ? ' (GC)' : '' }}
                  </div>
                  <span class="font-mono text-xs font-bold shrink-0">{{ formatNumber(b.totalReels) }}</span>
                </div>
                <!-- Proportional bar container (100% for #1, proportional for the rest) -->
                <div class="mt-1.5 h-2" style="background: rgba(0,0,0,0.08);">
                  <div
                    class="h-full flex overflow-hidden"
                    :style="{ width: `${Math.max(8, (b.totalReels / maxBuddyReels) * 100)}%` }"
                  >
                    <div
                      class="h-full k-bar-x"
                      :style="{
                        width: `${Math.max(4, (b.sentReels / (b.totalReels || 1)) * 100)}%`,
                        background: '#1b45f5'
                      }"
                    />
                    <div
                      class="h-full k-bar-x"
                      :style="{
                        width: `${Math.max(4, (b.receivedReels / (b.totalReels || 1)) * 100)}%`,
                        background: '#ff1f7a'
                      }"
                    />
                  </div>
                </div>
                <div class="flex justify-between font-mono text-[9px] font-bold uppercase mt-1" style="color: rgba(0,0,0,0.55);">
                  <span style="color: #1b45f5;">↑ {{ formatNumber(b.sentReels) }} SENT</span>
                  <span style="color: #ff1f7a;">{{ formatNumber(b.receivedReels) }} RECV ↓</span>
                </div>
              </div>
            </div>
            <p
              v-if="report.biggestDmDumpDay"
              class="k-slam k-d6 mt-3 font-mono text-[10px] font-bold uppercase leading-snug"
              style="color: #ffe600;"
            >
              DUMP RECORD: {{ report.biggestDmDumpDay.count }} REELS {{ report.biggestDmDumpDay.direction === 'sent' ? '→' : '←' }} {{ report.biggestDmDumpDay.friendName }} ({{ formatShortDate(report.biggestDmDumpDay.date) }})
            </p>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           12. EMOJIS — hook: #1 emoji shown huge. reveal: full grid.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'emojis'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              YOUR DEFAULT<br>REACTION:
            </h2>
            <div class="k-stamp k-d2 mt-6 text-center" style="font-size: 7rem; line-height: 1;">
              {{ report.topReactions[0]?.emoji || '❤️' }}
            </div>
            <p class="k-left k-d3 font-mono text-sm font-bold uppercase mt-4 text-center" style="color: #3a3730;">
              <CountUp :to="report.topReactions[0]?.count || 0" /> times.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              REACTION<br><span style="color: #1b45f5;">FORENSICS.</span>
            </h2>
            <p
              class="k-left k-d2 font-mono text-[11px] font-bold uppercase mt-2"
              style="color: #3a3730;"
            >
              <span style="color: #1b45f5;">↑ {{ formatNumber(report.counts.dmReactionsDropped) }} SENT</span>
              ·
              <span style="color: #ff6b00;">{{ formatNumber(report.counts.dmReactionsReceived) }} RECEIVED ↓</span>
            </p>
            <div
              class="k-left k-d2 inline-flex mt-3"
              style="border: 2px solid #0b0b0b;"
              @click.stop
            >
              <button
                type="button"
                class="px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                :style="emojiTab === 'all' ? { background: '#0b0b0b', color: '#f6f2e8' } : { background: '#f6f2e8', color: '#0b0b0b' }"
                @click="emojiTab = 'all'"
              >
                ALL
              </button>
              <button
                type="button"
                class="px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                :style="emojiTab === 'sent' ? { background: '#1b45f5', color: '#ffffff' } : { background: '#f6f2e8', color: '#0b0b0b' }"
                @click="emojiTab = 'sent'"
              >
                ↑ SENT
              </button>
              <button
                type="button"
                class="px-3 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                :style="emojiTab === 'received' ? { background: '#ff6b00', color: '#0b0b0b' } : { background: '#f6f2e8', color: '#0b0b0b' }"
                @click="emojiTab = 'received'"
              >
                ↓ RECV
              </button>
            </div>
            <div class="grid grid-cols-2 gap-3 mt-4">
              <div
                v-for="(r, i) in activeReactions"
                :key="`${emojiTab}-${r.emoji}`"
                class="k-stamp p-3.5 flex items-center gap-3"
                :style="{
                  background: emojiTab === 'sent'
                    ? (i === 0 ? '#1b45f5' : '#0b0b0b')
                    : emojiTab === 'received'
                      ? (i === 0 ? '#ff6b00' : '#0b0b0b')
                      : (i === 0 ? '#ff6b00' : (i === 1 ? '#1b45f5' : '#0b0b0b')),
                  color: (emojiTab === 'received' && i === 0) || (emojiTab === 'all' && i === 0) ? '#0b0b0b' : '#f6f2e8',
                  border: '3px solid #0b0b0b',
                  boxShadow: '5px 5px 0 #0b0b0b',
                  transform: i % 2 === 0 ? 'rotate(-1.5deg)' : 'rotate(1.5deg)',
                  animationDelay: `${110 + i * 70}ms`
                }"
              >
                <span class="text-4xl leading-none">{{ r.emoji }}</span>
                <div class="min-w-0">
                  <p class="font-display text-xl sm:text-2xl leading-none">
                    <CountUp :to="r.count" />
                  </p>
                  <p class="font-mono text-[9px] font-bold uppercase mt-1 opacity-80">
                    {{ emojiTab === 'sent' ? `SENT #${i + 1}` : emojiTab === 'received' ? `RECV #${i + 1}` : `RANK #${i + 1}` }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           13. ADS — hook: "they tried really hard." reveal: resistance %.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'ads'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              THEY TRIED<br>REALLY<br>HARD.
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #0b0b0b;">
              {{ formatNumber(report.counts.adsViewed) }} ads served to you this year.
            </p>
            <p class="k-left k-d3 font-mono text-xs font-bold uppercase mt-2" style="color: #063744;">
              How many got a click?
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #0b0b0b;"
            >
              <template v-if="report.adResistancePct >= 97">
                BUILT<br>DIFFERENT.
              </template>
              <template v-else>
                THEY GOT<br>YOU.
              </template>
            </h2>
            <div
              class="k-stamp k-d2 mt-5 p-5 text-center"
              style="background: #0b0b0b; color: #c8f700; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #ff3b1f;"
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-white">AD RESISTANCE</p>
              <p class="font-display text-6xl sm:text-7xl font-black leading-none mt-1">
                <CountUp :to="report.adResistancePct" :decimals="1" suffix="%" />
              </p>
              <p class="font-mono text-[11px] font-bold uppercase mt-2 text-white">
                {{ formatNumber(report.counts.adsViewed) }} SEEN · {{ report.counts.adsClicked }} CLICKED
              </p>
            </div>
            <div
              v-if="report.topAdvertisers.length > 0"
              class="k-left k-d3 mt-4 p-3.5"
              style="background: #f6f2e8; color: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 5px 5px 0 #0b0b0b;"
            >
              <p class="font-mono text-[10px] font-bold uppercase mb-2" style="color: #ff3b1f;">TRYING HARDEST</p>
              <div class="space-y-1">
                <div
                  v-for="a in report.topAdvertisers.slice(0, 4)"
                  :key="a.username"
                  class="flex justify-between font-mono text-xs font-bold"
                >
                  <span class="truncate">@{{ a.username }}</span>
                  <span>{{ a.count }}×</span>
                </div>
              </div>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           14. SIDEQUESTS — hook: "oh, and we found some other stuff." reveal: grid.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'sidequests'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #ffe600;"
            >
              OH, AND<br>WE FOUND<br>SOME OTHER<br>STUFF.
            </h2>
            <p class="k-left k-d3 font-mono text-sm font-bold uppercase mt-4" style="color: #cac6be;">
              The side missions.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <h2
              class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]"
              style="color: #ffe600;"
            >
              PLOTS WE<br>FOUND.
            </h2>
            <div class="grid grid-cols-2 gap-3 mt-5">
              <div class="k-left k-d1 p-3.5" style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-3xl leading-none">{{ report.counts.savedCollectionsCount }}</p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">COLLECTIONS</p>
              </div>
              <div class="k-right k-d2 p-3.5" style="background: #ff1f7a; color: #ffffff; border: 2px solid #0b0b0b;">
                <p class="font-display text-3xl leading-none">{{ report.counts.recentlyUnfollowed }}</p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">UNFOLLOWED</p>
              </div>
              <div class="k-left k-d3 p-3.5" style="background: #00d4ff; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-3xl leading-none">{{ formatNumber(report.counts.noteAndRepostInteractions) }}</p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">NOTES/REPOSTS</p>
              </div>
              <div class="k-right k-d4 p-3.5" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
                <p class="font-display text-3xl leading-none">{{ formatNumber(report.counts.storyLikes) }}</p>
                <p class="font-mono text-[10px] font-bold uppercase mt-1">STORY LIKES</p>
              </div>
            </div>
            <div
              v-if="report.emojiPongHighScore"
              class="k-stamp k-d5 mt-3 p-3.5 flex items-center justify-between"
              style="background: #f6f2e8; color: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 5px 5px 0 #c8f700;"
            >
              <div>
                <p class="font-mono text-[9px] font-bold uppercase" style="color: #ff1f7a;">SECRET STAT</p>
                <p class="font-display uppercase text-sm">EMOJI PONG HIGH SCORE</p>
              </div>
              <span class="font-display text-3xl leading-none">{{ report.emojiPongHighScore }}</span>
            </div>
            <div v-if="report.savedCollections.length > 0" class="k-slam k-d6 mt-3 flex flex-wrap gap-1.5">
              <span
                v-for="col in report.savedCollections.slice(0, 7)"
                :key="col.name"
                class="px-2.5 py-1 font-mono text-[10px] font-bold uppercase"
                style="background: #252525; color: #f6f2e8; border: 1.5px solid #555;"
              >
                {{ col.name }}
              </span>
            </div>
          </div>
        </Transition>
      </template>

      <!-- ═══════════════════════════════════════════════════
           15. PERSONA — hook: emoji + archetype title only. reveal: full card.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'persona'">
        <Transition name="k-fade-up">
          <div v-if="phase === 0" class="text-center mt-8">
            <p class="k-left font-mono text-xs font-bold uppercase tracking-[0.16em]" style="color: #ffe4dc;">
              Based on {{ formatNumber(report.counts.reelsLiked + report.counts.commentsLikedTotal + report.counts.reelsSharedTotal) }} actions...
            </p>
            <div
              class="k-stamp k-d2 inline-block mt-5 px-8 py-5"
              style="background: #0b0b0b; color: #c8f700; border: 3px solid #f6f2e8; box-shadow: 8px 8px 0 #f6f2e8;"
            >
              <span class="font-display text-6xl sm:text-7xl leading-none tracking-widest">???</span>
            </div>
            <h2 class="k-slam k-d3 font-display uppercase text-3xl sm:text-4xl leading-[0.9] mt-6 text-white">
              YOUR {{ report.year }}<br>ARCHETYPE.
            </h2>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <div
              class="k-stamp k-d1 p-5"
              style="background: #f6f2e8; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 10px 10px 0 #0b0b0b;"
            >
              <div
                class="flex items-start justify-between gap-2 pb-3"
                style="border-bottom: 2px solid #0b0b0b;"
              >
                <div class="min-w-0">
                  <p
                    class="font-mono text-[10px] font-bold uppercase tracking-[0.14em] truncate"
                    style="color: #ff3b1f;"
                  >
                    @{{ report.username }} · {{ report.year }} VERDICT
                  </p>
                  <h2 class="font-display uppercase text-2xl sm:text-3xl leading-[0.94] mt-1">
                    {{ report.archetype.title }}
                  </h2>
                </div>
                <span class="text-4xl shrink-0">{{ report.archetype.emoji }}</span>
              </div>
              <p class="text-xs font-semibold mt-3 leading-snug" style="color: #26231e;">
                {{ report.archetype.subtitle }}
              </p>
              <div class="grid grid-cols-2 gap-2 mt-4">
                <div class="p-2.5" style="background: #0b0b0b; color: #c8f700;">
                  <p class="font-display text-xl leading-none">{{ formatNumber(report.counts.reelsLiked) }}</p>
                  <p class="font-mono text-[9px] uppercase mt-0.5 text-white">
                    REELS · {{ Math.round(report.counts.reelLikeSharePct) }}% LIKES
                  </p>
                </div>
                <div class="p-2.5" style="background: #1b45f5; color: #ffffff;">
                  <p class="font-display text-xl leading-none">{{ formatNumber(report.counts.commentsLikedTotal) }}</p>
                  <p class="font-mono text-[9px] uppercase mt-0.5">CMTS LIKED</p>
                </div>
                <div class="p-2.5" style="background: #ff3b1f; color: #ffffff;">
                  <p class="font-display text-xl leading-none">{{ formatNumber(report.counts.reelsSharedTotal) }}</p>
                  <p class="font-mono text-[8px] uppercase mt-0.5">
                    ↑ {{ formatNumber(report.counts.reelsSharedSent) }} · {{ formatNumber(report.counts.reelsSharedReceived) }} ↓
                  </p>
                </div>
                <div class="p-2.5" style="background: #ffe600; color: #0b0b0b;">
                  <p class="font-display text-xl leading-none">
                    {{ report.rhythm.longestSession ? formatDuration(report.rhythm.longestSession.durationMinutes) : formatHour(report.rhythm.peakHour) }}
                  </p>
                  <p class="font-mono text-[9px] uppercase mt-0.5">
                    {{ report.rhythm.longestSession ? 'LONGEST BINGE' : 'PEAK HOUR' }}
                  </p>
                </div>
              </div>
              <div
                class="mt-3 pt-2.5 font-mono text-[10px] font-bold uppercase space-y-0.5"
                style="border-top: 2px dashed #0b0b0b;"
              >
                <p v-if="report.topLikedCreators[0]" class="truncate">
                  #1 CREATOR: @{{ report.topLikedCreators[0].username }}
                </p>
                <p v-if="report.topReelBuddies[0]" class="truncate">
                  #1 {{ report.topReelBuddies[0].longestStreakDays ? 'TWIN' : 'BUDDY' }}: {{ report.topReelBuddies[0].name }}
                  <span v-if="report.topReelBuddies[0].longestStreakDays"> ({{ report.topReelBuddies[0].longestStreakDays }}D)</span>
                </p>
                <p v-if="peakMonth || report.topReactions[0]" class="truncate">
                  <span v-if="peakMonth">PEAK: {{ peakMonth.month }}</span>
                  <span v-if="peakMonth && report.topReactions[0]"> · </span>
                  <span v-if="report.topReactions[0]">TOP: {{ report.topReactions[0].emoji }}</span>
                </p>
                <p v-if="report.topHashtags.length > 0 || report.topTopics.length > 0" class="truncate">
                  VIBE: {{ (report.topHashtags.length > 0 ? report.topHashtags.slice(0, 3).map(t => t.tag) : report.topTopics.slice(0, 3)).map(t => `#${t}`).join(' ') }}
                </p>
              </div>
            </div>
            <div class="k-slam k-d3 flex flex-col gap-2 mt-4" @click.stop>
              <button
                type="button"
                class="w-full py-3 font-display uppercase text-sm flex items-center justify-center gap-2 poster-btn cursor-pointer"
                style="background: #c8f700; color: #0b0b0b;"
                @click="emit('export')"
              >
                <UIcon name="i-lucide-download" class="w-4 h-4" />
                Export 9:16 Poster PNG
              </button>
              <div class="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  class="py-2 font-mono text-xs font-bold uppercase poster-btn cursor-pointer"
                  style="background: #0b0b0b; color: #f6f2e8;"
                  @click="emit('replay')"
                >
                  ↺ REPLAY
                </button>
                <button
                  type="button"
                  class="py-2 font-mono text-xs font-bold uppercase poster-btn cursor-pointer"
                  style="background: #f6f2e8; color: #0b0b0b;"
                  @click="emit('overview')"
                >
                  ⊞ ALL CARDS
                </button>
              </div>
            </div>
          </div>
        </Transition>
      </template>
      <!-- ═══════════════════════════════════════════════════
           16. TWIN — hook: name + total. reveal: full deep-dive stats.
      ═══════════════════════════════════════════════════ -->
      <template v-else-if="storyId === 'twin' && twin">
        <Transition name="k-fade-up">
          <div v-if="phase === 0">
            <h2 class="k-slam font-display uppercase text-3xl sm:text-4xl leading-[0.88]" style="color: #ff1f7a;">
              YOUR REELS<br>TWIN.
            </h2>
            <p class="k-left k-d2 font-mono text-sm font-bold uppercase mt-4" style="color: #cac6be;">
              {{ twin.name }}
            </p>
            <div
              class="k-stamp k-d3 mt-4 p-5"
              style="background: #ff1f7a; color: #0b0b0b; border: 3px solid #f6f2e8; box-shadow: 8px 8px 0 #c8f700;"
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]" style="color: #0b0b0b;">
                REELS EXCHANGED
              </p>
              <p class="font-display text-6xl sm:text-7xl font-black leading-none mt-1">
                <CountUp :to="twin.totalReels" />
              </p>
              <p class="font-mono text-xs font-bold uppercase mt-2" style="color: #0b0b0b;">
                {{ twin.longestStreakDays ?? 0 }}D STREAK · {{ twin.activeDaysTogether ?? 0 }} ACTIVE DAYS
              </p>
            </div>
            <p class="k-left k-d4 font-mono text-xs font-bold uppercase mt-3" style="color: #c8f700;">
              Now let's really dig in.
            </p>
          </div>
        </Transition>

        <Transition name="k-reveal">
          <div v-if="phase >= 1">
            <!-- Full-screen interactive question before stats are revealed -->
            <div
              v-if="twinGuess === null"
              class="flex flex-col justify-center min-h-[340px]"
              @click.stop
            >
              <p class="font-mono text-[10px] font-bold uppercase tracking-[0.18em]" style="color: #c8f700;">
                QUICK GUESS
              </p>
              <h2 class="k-slam font-display uppercase text-4xl sm:text-5xl leading-[0.88] mt-2" style="color: #ff1f7a;">
                WHO SENDS<br>MORE<br>REELS?
              </h2>
              <p class="font-mono text-xs font-bold uppercase mt-3" style="color: #c8c5bc;">
                You vs {{ twin.name }}
              </p>
              <div class="flex flex-col gap-3 mt-6">
                <button
                  type="button"
                  class="w-full py-4 font-display uppercase text-2xl cursor-pointer poster-btn"
                  style="background: #ff1f7a; color: #0b0b0b; border: 3px solid #f6f2e8; box-shadow: 6px 6px 0 #c8f700;"
                  @click="twinGuess = true"
                >
                  ME
                </button>
                <button
                  type="button"
                  class="w-full py-4 font-display uppercase text-2xl cursor-pointer poster-btn"
                  style="background: #1a1a1a; color: #c8f700; border: 3px solid #c8f700; box-shadow: 6px 6px 0 #ff1f7a;"
                  @click="twinGuess = false"
                >
                  {{ (twin.name.split(' ')[0] || twin.name).toUpperCase() }}
                </button>
              </div>
            </div>

            <!-- Revealed verdict + full twin stats -->
            <div v-else>
              <h2 class="k-slam font-display uppercase text-2xl sm:text-3xl leading-[0.9]" style="color: #ff1f7a;">
                YOU & {{ (twin.name.split(' ')[0] || twin.name).toUpperCase() }}.
              </h2>

              <!-- Verdict banner -->
              <div
                class="k-left k-d1 mt-3 p-3 flex items-center justify-between gap-3"
                :style="{
                  background: twinGuessCorrect ? '#c8f700' : '#ff3b1f',
                  color: '#0b0b0b',
                  border: '2px solid #0b0b0b'
                }"
              >
                <p class="font-display uppercase text-lg leading-none">
                  {{ twinGuessCorrect ? '✓ CORRECT.' : '✗ WRONG.' }}
                </p>
                <p class="font-mono text-[10px] font-bold uppercase">
                  {{ twinReelDealerIsMe ? 'YOU SEND MORE.' : (twin.name.split(' ')[0] || twin.name).toUpperCase() + ' SENDS MORE.' }}
                </p>
              </div>

              <!-- Reels sent split bar with actual counts -->
              <div
                class="k-slam k-d2 mt-3 p-3.5"
                style="background: #1a1a1a; border: 2px solid #f6f2e8;"
              >
                <p class="font-mono text-[9px] font-bold uppercase mb-2" style="color: #9d9890;">REELS SENT</p>
                <div class="flex justify-between font-mono text-[11px] font-bold uppercase mb-1.5">
                  <span style="color: #ff1f7a;">
                    YOU · {{ formatNumber(twin.sentReels) }}
                  </span>
                  <span style="color: #c8f700;">
                    {{ formatNumber(twin.receivedReels) }} · {{ (twin.name.split(' ')[0] || twin.name).toUpperCase() }}
                  </span>
                </div>
                <div class="h-3 flex overflow-hidden" style="background: #333;">
                  <div
                    class="h-full k-bar-x"
                    :style="{
                      width: `${Math.round((twin.sentReels / (twin.totalReels || 1)) * 100)}%`,
                      background: '#ff1f7a'
                    }"
                  />
                  <div
                    class="h-full"
                    :style="{
                      width: `${Math.round((twin.receivedReels / (twin.totalReels || 1)) * 100)}%`,
                      background: '#c8f700'
                    }"
                  />
                </div>
              </div>

              <!-- Stat grid -->
              <div class="k-left k-d3 grid grid-cols-2 gap-2 mt-3">
                <!-- Streak -->
                <div class="p-3" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
                  <p class="font-display text-2xl leading-none">{{ twin.longestStreakDays ?? 0 }}D</p>
                  <p class="font-mono text-[9px] uppercase mt-1">LONGEST STREAK</p>
                </div>
                <!-- Peak hours -->
                <div class="p-3 flex items-center justify-between gap-2" style="background: #1a1a1a; border: 2px solid #333;">
                  <div>
                    <p class="font-mono text-[8px] uppercase" style="color: #9d9890;">YOU</p>
                    <p class="font-display text-base leading-none mt-0.5" style="color: #ff1f7a;">{{ formatHour(twin.myPeakHour ?? report.rhythm.peakHour) }}</p>
                  </div>
                  <div class="text-right">
                    <p class="font-mono text-[8px] uppercase" style="color: #9d9890;">{{ (twin.name.split(' ')[0] || twin.name).toUpperCase() }}</p>
                    <p class="font-display text-base leading-none mt-0.5" style="color: #c8f700;">{{ twin.theirPeakHour !== undefined ? formatHour(twin.theirPeakHour) : '—' }}</p>
                  </div>
                </div>

                <!-- Full-width card: Work hours & Night owl -->
                <div
                  class="p-3 col-span-2 grid grid-cols-2 gap-3"
                  style="background: #1a1a1a; border: 2px solid #f6f2e8;"
                >
                  <div>
                    <p class="font-mono text-[9px] uppercase" style="color: #9d9890;">AT WORK (9–5)</p>
                    <p class="font-display text-lg leading-tight uppercase truncate mt-0.5" style="color: #c8f700;">
                      {{ (twin.myWorkHoursPct ?? 0) >= (twin.theirWorkHoursPct ?? 0) ? 'YOU' : (twin.name.split(' ')[0] || twin.name).toUpperCase() }}
                    </p>
                    <p class="font-mono text-[9px] uppercase mt-0.5" style="color: #c8c5bc;">
                      {{ twin.myWorkHoursPct ?? 0 }}% YOU · {{ twin.theirWorkHoursPct ?? 0 }}% THEM
                    </p>
                  </div>
                  <div style="border-left: 1px solid #333; padding-left: 12px;">
                    <p class="font-mono text-[9px] uppercase" style="color: #9d9890;">NIGHT OWL</p>
                    <p class="font-display text-lg leading-tight uppercase truncate mt-0.5" style="color: #ff1f7a;">
                      {{ (twin.myLateNightPct ?? 0) >= (twin.theirLateNightPct ?? 0) ? 'YOU' : (twin.name.split(' ')[0] || twin.name).toUpperCase() }}
                    </p>
                    <p class="font-mono text-[9px] uppercase mt-0.5" style="color: #c8c5bc;">
                      {{ twin.myLateNightPct ?? 0 }}% YOU · {{ twin.theirLateNightPct ?? 0 }}% THEM
                    </p>
                  </div>
                </div>
              </div>

              <!-- Activity heatmap (moved from session) + busiest day legend -->
              <div
                v-if="heatmapData.weeks.length"
                class="k-slam k-d4 mt-3 p-2.5"
                style="background: #0b0b0b; border: 2px solid #333;"
              >
                <p class="font-mono text-[9px] font-bold uppercase mb-2" style="color: #9d9890;">
                  ACTIVITY · {{ report.year }}
                </p>
                <div class="flex gap-[2px] overflow-hidden">
                  <div
                    v-for="(week, wi) in heatmapData.weeks"
                    :key="wi"
                    class="flex flex-col gap-[2px]"
                  >
                    <div
                      v-for="(day, di) in week"
                      :key="di"
                      class="w-[5px] h-[5px] flex-shrink-0"
                      :style="{
                        background: !day || day.level === 0 ? '#1f1f1f'
                          : day.level === 1 ? '#3b1050'
                          : day.level === 2 ? '#7b2090'
                          : day.level === 3 ? '#c040e0'
                          : '#ff1f7a'
                      }"
                    />
                  </div>
                </div>
                <div class="flex justify-between font-mono text-[8px] mt-1.5" style="color: #555;">
                  <span>Jan</span><span>Apr</span><span>Jul</span><span>Oct</span><span>Dec</span>
                </div>
                <p
                  v-if="twin.busiestDay"
                  class="font-mono text-[9px] font-bold uppercase mt-2 pt-1.5"
                  style="color: #ff1f7a; border-top: 1px solid #262626;"
                >
                  BUSIEST DAY TOGETHER: <span style="color: #f6f2e8;">{{ formatShortDate(twin.busiestDay) }}</span> · {{ twin.busiestDayCount ?? 0 }} REELS
                </p>
              </div>
            </div>
          </div>
        </Transition>
      </template>

    </div>

    <!-- Clean bottom handle mark (hidden when intro phase 2 overlay is covering it) -->
    <div
      v-if="storyId !== 'intro' || phase < 2"
      class="shrink-0 pt-3 flex items-center justify-between font-mono text-[10px] font-bold uppercase opacity-75"
    >
      <span>@{{ report.username }}</span>
      <span>REELS WRAPPED '{{ String(report.year).slice(-2) }}</span>
    </div>
  </div>
</template>
