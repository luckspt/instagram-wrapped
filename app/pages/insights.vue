<script setup lang="ts">
import {
  Chart as ChartJS,
  CategoryScale, LinearScale, RadialLinearScale,
  PointElement, LineElement, BarElement, ArcElement,
  Filler, Tooltip, Legend,
  type ChartOptions, type ChartData,
} from 'chart.js'
import { Line, Bar, Radar, Bubble } from 'vue-chartjs'
import type { AllDataProgress, AllDataReport, ConversationStat } from '~/types/alldata'

ChartJS.register(
  CategoryScale, LinearScale, RadialLinearScale,
  PointElement, LineElement, BarElement, ArcElement,
  Filler, Tooltip, Legend
)
ChartJS.defaults.color = '#9d9890'
ChartJS.defaults.borderColor = 'rgba(255,255,255,0.07)'
ChartJS.defaults.font.family = "'IBM Plex Mono', monospace"
ChartJS.defaults.font.size = 11

// ── File handling ─────────────────────────────────────────────────────────
const report = ref<AllDataReport | null>(null)
const loading = ref(false)
const errorMsg = ref<string | null>(null)
const progress = ref<AllDataProgress>({ stage: 'Ready', progress: 0 })
const folderInputRef = ref<HTMLInputElement | null>(null)
const isDragging = ref(false)
let activeWorker: Worker | null = null

async function traverseEntry(entry: FileSystemEntry, prefix = ''): Promise<Array<{ path: string, file: File }>> {
  if (entry.isFile) {
    const fe = entry as FileSystemFileEntry
    return new Promise(resolve => fe.file(f => resolve([{ path: `${prefix}${f.name}`, file: f }]), () => resolve([])))
  }
  if (entry.isDirectory) {
    const de = entry as FileSystemDirectoryEntry
    const reader = de.createReader()
    const collected: Array<{ path: string, file: File }> = []
    const readAll = async (): Promise<void> => {
      const batch = await new Promise<FileSystemEntry[]>(resolve => reader.readEntries(e => resolve(e), () => resolve([])))
      if (!batch.length) return
      for (const child of batch) collected.push(...await traverseEntry(child, `${prefix}${entry.name}/`))
      await readAll()
    }
    await readAll()
    return collected
  }
  return []
}

function runWorker(entries: Array<{ path: string, file: File }>) {
  activeWorker?.terminate()
  errorMsg.value = null
  loading.value = true
  progress.value = { stage: 'Starting…', progress: 2 }
  const worker = new Worker(new URL('../workers/alldata.worker.ts', import.meta.url), { type: 'module' })
  activeWorker = worker
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data
    if (msg.type === 'progress') progress.value = msg.payload
    else if (msg.type === 'done') { report.value = msg.payload; loading.value = false; worker.terminate() }
    else if (msg.type === 'error') { errorMsg.value = msg.message; loading.value = false; worker.terminate() }
  }
  worker.onerror = err => { errorMsg.value = err.message; loading.value = false }
  worker.postMessage({ type: 'files', entries })
}

function handleFolderSelect(e: Event) {
  const files = (e.target as HTMLInputElement).files
  if (!files?.length) return
  const entries = Array.from(files).map(f => ({
    path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, file: f
  }))
  runWorker(entries)
}

async function handleDrop(e: DragEvent) {
  e.preventDefault(); isDragging.value = false
  const items = Array.from(e.dataTransfer?.items || [])
  const fsEntries = items.map(i => i.webkitGetAsEntry?.()).filter(Boolean) as FileSystemEntry[]
  if (!fsEntries.length) return
  loading.value = true; progress.value = { stage: 'Scanning…', progress: 2 }
  const collected: Array<{ path: string, file: File }> = []
  for (const entry of fsEntries) collected.push(...await traverseEntry(entry, ''))
  runWorker(collected)
}

onBeforeUnmount(() => activeWorker?.terminate())

// ── Helpers ───────────────────────────────────────────────────────────────
const N = (n: number) => Math.round(n).toLocaleString('en-US')
const pct = (a: number, b: number) => b ? Math.round((a / b) * 100) : 0

function signupDate(ts: number) {
  return new Date(ts * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}
function accountAge(ts: number) {
  return ((Date.now() / 1000 - ts) / (365.25 * 86400)).toFixed(1) + ' years'
}
function shortName(name: string) {
  return name.split(' ')[0] || name
}
function formatHour(h: number) {
  if (h === 0) return '12 AM'
  if (h === 12) return '12 PM'
  return h < 12 ? `${h} AM` : `${h - 12} PM`
}

// ── Section tabs ──────────────────────────────────────────────────────────
const activeSection = ref<'overview' | 'messages' | 'contacts' | 'likes'>('overview')

// ── Top conversations ─────────────────────────────────────────────────────
const top1on1 = computed(() => report.value?.conversations.filter(c => !c.isGroup).slice(0, 8) ?? [])
const topGroups = computed(() => report.value?.conversations.filter(c => c.isGroup).slice(0, 5) ?? [])
const topReel = computed(() =>
  [...(report.value?.conversations ?? [])].filter(c => !c.isGroup).sort((a, b) => b.reelsExchanged - a.reelsExchanged).slice(0, 8)
)

// ── CHART: Cumulative reel likes ──────────────────────────────────────────
const cumulativeChartData = computed<ChartData<'line'>>(() => ({
  labels: report.value?.cumulativeReelLikes.map(p => p.month) ?? [],
  datasets: [{
    label: 'Cumulative reel likes',
    data: report.value?.cumulativeReelLikes.map(p => p.value) ?? [],
    borderColor: '#ff1f7a', backgroundColor: 'rgba(255,31,122,0.1)',
    borderWidth: 2, pointRadius: 0, tension: 0.3, fill: true,
  }],
}))
const cumulativeOptions: ChartOptions<'line'> = {
  responsive: true, maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y.toLocaleString()} reels` } },
  },
  scales: {
    x: { ticks: { maxTicksLimit: 10, color: '#9d9890', callback: (_v, i, arr) => { const m = (arr[i] as {label?:string}).label ?? ''; return m.endsWith('-01') ? m.slice(0, 4) : '' } }, grid: { color: 'rgba(255,255,255,0.04)' } },
    y: { ticks: { color: '#9d9890', callback: v => Number(v).toLocaleString() }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Monthly messages ───────────────────────────────────────────────
const monthlyMsgData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.monthly.map(m => m.month) ?? [],
  datasets: [
    { label: 'Sent', data: report.value?.monthly.map(m => m.messagesSent) ?? [], backgroundColor: '#ff1f7a', stack: 'msgs' },
    { label: 'Received', data: report.value?.monthly.map(m => m.messagesReceived) ?? [], backgroundColor: '#1b45f5', stack: 'msgs' },
  ],
}))
const monthlyMsgOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    x: { stacked: true, ticks: { maxTicksLimit: 14, color: '#9d9890', callback: (_v, i, arr) => { const m = (arr[i] as {label?:string}).label ?? ''; return m.endsWith('-01') ? m.slice(0, 4) : '' } }, grid: { display: false } },
    y: { stacked: true, ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Hourly heatmap (bar) ───────────────────────────────────────────
const hourlyData = computed<ChartData<'bar'>>(() => ({
  labels: Array.from({ length: 24 }, (_, i) => formatHour(i)),
  datasets: [{
    label: 'Messages',
    data: report.value?.hourlyMessages ?? [],
    backgroundColor: (ctx) => {
      const h = ctx.dataIndex
      if (h >= 0 && h <= 4) return '#ff3b1f'
      if (h >= 22 || h === 23) return '#ff1f7a'
      if (h >= 9 && h <= 17) return '#1b45f5'
      return '#c8f700'
    },
    borderRadius: 2,
  }],
}))
const hourlyOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y.toLocaleString()} messages` } } },
  scales: {
    x: { ticks: { color: '#9d9890', maxRotation: 45 }, grid: { display: false } },
    y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Day of week ────────────────────────────────────────────────────
const dowData = computed<ChartData<'bar'>>(() => ({
  labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  datasets: [{
    label: 'Messages',
    data: report.value?.weekdayMessages ?? [],
    backgroundColor: ['#1b45f5','#1b45f5','#1b45f5','#1b45f5','#1b45f5','#c8f700','#c8f700'],
    borderRadius: 2,
  }],
}))
const dowOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    x: { ticks: { color: '#f6f2e8' }, grid: { display: false } },
    y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Yearly reel vs post ────────────────────────────────────────────
const yearlyData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.yearly.map(y => String(y.year)) ?? [],
  datasets: [
    { label: 'Reels liked', data: report.value?.yearly.map(y => y.reelLikes) ?? [], backgroundColor: '#ff1f7a' },
    { label: 'Posts liked', data: report.value?.yearly.map(y => y.postLikes) ?? [], backgroundColor: '#1b45f5' },
  ],
}))
const yearlyOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    x: { ticks: { color: '#f6f2e8' }, grid: { display: false } },
    y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Account growth ─────────────────────────────────────────────────
const growthData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.yearly.map(y => String(y.year)) ?? [],
  datasets: [
    { label: 'New followers', data: report.value?.yearly.map(y => y.newFollowers) ?? [], backgroundColor: '#c8f700' },
    { label: 'New following', data: report.value?.yearly.map(y => y.newFollowing) ?? [], backgroundColor: '#ffe600' },
  ],
}))
const growthOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    x: { ticks: { color: '#f6f2e8' }, grid: { display: false } },
    y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Conversation radar (top 6 contacts, normalised) ────────────────
const radarConvs = computed(() => top1on1.value.slice(0, 6))
const radarData = computed<ChartData<'radar'>>(() => {
  const convs = radarConvs.value
  if (!convs.length) return { labels: [], datasets: [] }
  const maxMsgs = Math.max(...convs.map(c => c.totalMessages), 1)
  const maxReels = Math.max(...convs.map(c => c.reelsExchanged), 1)
  const maxPhotos = Math.max(...convs.map(c => c.photosExchanged), 1)
  const maxAudio = Math.max(...convs.map(c => c.audioMessages), 1)
  const maxReact = Math.max(...convs.map(c => c.reactions), 1)
  const colors = ['#ff1f7a','#c8f700','#1b45f5','#ff6b00','#00d4ff','#ffe600']
  return {
    labels: ['Messages', 'Reels', 'Photos', 'Audio', 'Reactions', 'Activity'],
    datasets: convs.map((c, i) => ({
      label: shortName(c.name),
      data: [
        Math.round((c.totalMessages / maxMsgs) * 100),
        Math.round((c.reelsExchanged / maxReels) * 100),
        Math.round((c.photosExchanged / maxPhotos) * 100),
        Math.round((c.audioMessages / maxAudio) * 100),
        Math.round((c.reactions / maxReact) * 100),
        Math.round((c.activeDays / Math.max(...convs.map(x => x.activeDays), 1)) * 100),
      ],
      borderColor: colors[i]!,
      backgroundColor: colors[i]! + '22',
      borderWidth: 2,
      pointRadius: 3,
    })),
  }
})
const radarOptions: ChartOptions<'radar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, position: 'bottom', labels: { color: '#9d9890', boxWidth: 10, padding: 12 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    r: {
      ticks: { display: false, stepSize: 20 },
      pointLabels: { color: '#9d9890', font: { size: 10 } },
      grid: { color: 'rgba(255,255,255,0.08)' },
      angleLines: { color: 'rgba(255,255,255,0.08)' },
      min: 0, max: 100,
    },
  },
}

// ── CHART: Who initiates? ────────────────────────────────────────────────
const initiateData = computed<ChartData<'bar'>>(() => {
  const convs = top1on1.value.slice(0, 6)
  return {
    labels: convs.map(c => shortName(c.name)),
    datasets: [
      { label: 'You', data: convs.map(c => pct(c.initiationsMe, c.initiationsMe + c.initiationsThem)), backgroundColor: '#ff1f7a', stack: 'init' },
      { label: 'Them', data: convs.map(c => pct(c.initiationsThem, c.initiationsMe + c.initiationsThem)), backgroundColor: '#1b45f5', stack: 'init' },
    ],
  }
})
const initiateOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y' as const,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.x}%` } } },
  scales: {
    x: { stacked: true, max: 100, ticks: { color: '#9d9890', callback: v => v + '%' }, grid: { color: 'rgba(255,255,255,0.04)' } },
    y: { stacked: true, ticks: { color: '#f6f2e8' }, grid: { display: false } },
  },
}

// ── CHART: Reel exchange ranking ──────────────────────────────────────────
const reelExchangeData = computed<ChartData<'bar'>>(() => {
  const convs = topReel.value.slice(0, 8)
  const max = convs[0]?.reelsExchanged || 1
  return {
    labels: convs.map(c => shortName(c.name)),
    datasets: [
      { label: 'You sent', data: convs.map(c => c.reelsSent), backgroundColor: '#ff1f7a', stack: 'r' },
      { label: 'They sent', data: convs.map(c => c.reelsReceived), backgroundColor: '#c8f700', stack: 'r' },
    ],
  }
})
const reelExchangeOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y' as const,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: {
    x: { stacked: true, ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } },
    y: { stacked: true, ticks: { color: '#f6f2e8' }, grid: { display: false } },
  },
}

// ── CHART: Reply speed comparison ────────────────────────────────────────
const replyData = computed<ChartData<'bar'>>(() => {
  const convs = top1on1.value.slice(0, 6)
  return {
    labels: convs.map(c => shortName(c.name)),
    datasets: [
      { label: 'Your median reply (min)', data: convs.map(c => c.medianReplyMeMin), backgroundColor: '#ff1f7a', borderRadius: 2 },
      { label: 'Their median reply (min)', data: convs.map(c => c.medianReplyThemMin), backgroundColor: '#1b45f5', borderRadius: 2 },
    ],
  }
})
const replyOptions: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y} min` } } },
  scales: {
    x: { ticks: { color: '#f6f2e8' }, grid: { display: false } },
    y: { ticks: { color: '#9d9890', callback: v => v + 'min' }, grid: { color: 'rgba(255,255,255,0.04)' } },
  },
}

// ── CHART: Activity heatmap data ──────────────────────────────────────────
const heatmapWeeks = computed(() => {
  const days = report.value?.dailyMessages ?? []
  if (!days.length) return []
  const maxVal = Math.max(...days.map(d => d.total), 1)
  const byDate = new Map(days.map(d => [d.date, d.total]))
  const first = new Date(days[0]!.date + 'T00:00:00')
  const last = new Date(days[days.length - 1]!.date + 'T00:00:00')
  const startOffset = (first.getDay() + 6) % 7 // Mon=0
  const start = new Date(first.getTime() - startOffset * 86400000)
  const endOffset = (7 - ((last.getDay() + 6) % 7) - 1 + 7) % 7
  const end = new Date(last.getTime() + endOffset * 86400000)
  const weeks: Array<Array<{ date: string, total: number, level: number } | null>> = []
  const cur = new Date(start)
  while (cur <= end) {
    const week: Array<{ date: string, total: number, level: number } | null> = []
    for (let d = 0; d < 7; d++) {
      const y = cur.getFullYear(), m = String(cur.getMonth()+1).padStart(2,'0'), day = String(cur.getDate()).padStart(2,'0')
      const dk = `${y}-${m}-${day}`
      const total = byDate.get(dk) ?? 0
      const level = total === 0 ? 0 : total < maxVal * 0.2 ? 1 : total < maxVal * 0.45 ? 2 : total < maxVal * 0.7 ? 3 : 4
      week.push({ date: dk, total, level })
      cur.setDate(cur.getDate() + 1)
    }
    weeks.push(week)
  }
  return weeks
})

// ── CHART: Conversation volume over time (top 4 sparklines) ──────────────
const sparklineConvs = computed(() => top1on1.value.slice(0, 4))
function sparklineFor(conv: ConversationStat) {
  const months = Object.keys(conv.monthlyMessages).sort()
  const values = months.map(m => conv.monthlyMessages[m] ?? 0)
  const max = Math.max(...values, 1)
  // SVG polyline points (100×30 viewBox)
  if (values.length < 2) return ''
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * 100
    const y = 28 - (v / max) * 26
    return `${x},${y}`
  })
  return pts.join(' ')
}
function sparklineColor(i: number) {
  return ['#ff1f7a','#c8f700','#1b45f5','#ff6b00'][i] || '#f6f2e8'
}

// ── Insight callouts ──────────────────────────────────────────────────────
const takeoffYear = computed(() => report.value?.yearly.find(y => y.reelLikes > 500) ?? null)
const peakMsgMonth = computed(() => {
  if (!report.value) return null
  return [...report.value.monthly].sort((a, b) => (b.messagesSent + b.messagesReceived) - (a.messagesSent + a.messagesReceived))[0] ?? null
})
const peakHour = computed(() => {
  if (!report.value) return 0
  const h = report.value.hourlyMessages
  return h.indexOf(Math.max(...h))
})
const topConv = computed(() => top1on1.value[0] ?? null)
</script>

<template>
  <div class="min-h-screen w-full" style="background: #0b0b0b; color: #f6f2e8;">

    <!-- Header -->
    <header class="sticky top-0 z-30 w-full" style="background: rgba(11,11,11,0.95); border-bottom: 2px solid rgba(246,242,232,0.08); backdrop-filter: blur(8px);">
      <div class="max-w-7xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
        <div class="flex items-center gap-4">
          <NuxtLink to="/" class="flex items-center gap-2 font-mono text-xs font-bold uppercase opacity-50 hover:opacity-100 transition-opacity">
            <UIcon name="i-lucide-arrow-left" class="w-4 h-4" /> Back
          </NuxtLink>
          <div class="w-px h-4 bg-white/20" />
          <span class="font-display uppercase text-sm tracking-tight">All-Time Insights</span>
        </div>

        <!-- Section tabs (only when data loaded) -->
        <nav v-if="report" class="hidden sm:flex items-center gap-1">
          <button
            v-for="tab in [
              { id: 'overview', label: 'Overview' },
              { id: 'messages', label: 'Messaging' },
              { id: 'contacts', label: 'Contacts' },
              { id: 'likes', label: 'Likes' },
            ]"
            :key="tab.id"
            type="button"
            class="px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors"
            :style="activeSection === tab.id
              ? { background: '#c8f700', color: '#0b0b0b' }
              : { color: '#9d9890' }"
            @click="activeSection = (tab.id as typeof activeSection)"
          >
            {{ tab.label }}
          </button>
        </nav>

        <span class="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase" style="color: #c8f700; border: 1px solid rgba(200,247,0,0.3);">
          <UIcon name="i-lucide-shield-check" class="w-3 h-3" /> Local only
        </span>
      </div>
    </header>

    <main class="w-full max-w-7xl mx-auto px-5 sm:px-8 py-8">

      <!-- ── Upload ──────────────────────────────────────────────────────── -->
      <template v-if="!report && !loading">
        <div class="max-w-lg mx-auto pt-16">
          <h1 class="font-display uppercase text-5xl sm:text-6xl leading-[0.88] mb-6">
            ALL-TIME<br><span style="color: #c8f700;">INSIGHTS.</span>
          </h1>
          <p class="font-mono text-sm mb-10" style="color: #9d9890; line-height: 1.6;">
            Drop your full Instagram export — the "all" folder. We'll analyse <strong style="color: #f6f2e8;">all 6+ years</strong> of your messaging, likes, content, and growth.
          </p>

          <div
            class="p-7 transition-all duration-150 cursor-pointer"
            :style="isDragging
              ? { background: '#c8f700', color: '#0b0b0b', border: '3px solid #0b0b0b', transform: 'translate(-2px,-2px)', boxShadow: '12px 12px 0 #ff3b1f' }
              : { background: '#111', color: '#f6f2e8', border: '2px solid #333', boxShadow: '8px 8px 0 #c8f700' }"
            @dragenter.prevent="isDragging = true"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="isDragging = false"
            @drop="handleDrop"
          >
            <input ref="folderInputRef" type="file" webkitdirectory directory multiple class="hidden" @change="handleFolderSelect">
            <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-2" style="color: #c8f700;">Full Instagram Export</p>
            <p class="font-display uppercase text-xl">{{ isDragging ? 'Drop it!' : 'Drop the "all" folder or choose below' }}</p>
            <div class="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                class="inline-flex items-center gap-2 px-5 py-2.5 font-display uppercase text-sm poster-btn cursor-pointer"
                style="background: #c8f700; color: #0b0b0b;"
                @click="folderInputRef?.click()"
              >
                <UIcon name="i-lucide-folder-open" class="w-4 h-4" /> Choose Folder
              </button>
            </div>
            <p v-if="errorMsg" class="mt-5 px-3 py-2 font-mono text-xs font-bold" style="background: #ff3b1f; color: #fff;">{{ errorMsg }}</p>
          </div>
        </div>
      </template>

      <!-- ── Loading ─────────────────────────────────────────────────────── -->
      <template v-else-if="loading">
        <div class="max-w-md mx-auto pt-32 text-center">
          <div class="font-display uppercase text-4xl mb-2" style="color: #c8f700;">{{ progress.stage }}</div>
          <div class="h-1 w-full mt-6 mb-3" style="background: #1a1a1a;">
            <div class="h-full transition-all duration-300" style="background: #c8f700;" :style="{ width: `${progress.progress}%` }" />
          </div>
          <p class="font-mono text-xs" style="color: #9d9890;">{{ progress.progress }}%</p>
          <p class="font-mono text-[11px] mt-6" style="color: #555;">Processing messages takes a moment — 300k+ messages to crunch.</p>
        </div>
      </template>

      <!-- ── Report ──────────────────────────────────────────────────────── -->
      <template v-else-if="report">

        <!-- Mobile tab bar -->
        <div class="sm:hidden flex gap-1 mb-6 overflow-x-auto no-scrollbar pb-1">
          <button
            v-for="tab in [{ id: 'overview', label: 'Overview' }, { id: 'messages', label: 'Msgs' }, { id: 'contacts', label: 'Contacts' }, { id: 'likes', label: 'Likes' }]"
            :key="tab.id"
            type="button"
            class="px-3 py-1.5 font-mono text-[11px] font-bold uppercase whitespace-nowrap cursor-pointer flex-shrink-0"
            :style="activeSection === tab.id ? { background: '#c8f700', color: '#0b0b0b' } : { background: '#111', color: '#9d9890', border: '1px solid #333' }"
            @click="activeSection = (tab.id as typeof activeSection)"
          >
            {{ tab.label }}
          </button>
        </div>

        <!-- Identity -->
        <div class="mb-8 pb-6" style="border-bottom: 1px solid rgba(246,242,232,0.08);">
          <div class="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <h1 class="font-display uppercase text-3xl sm:text-4xl" style="color: #f6f2e8;">@{{ report.username }}</h1>
            <span class="font-mono text-sm" style="color: #9d9890;">Since {{ signupDate(report.signupTs) }} · {{ accountAge(report.signupTs) }}</span>
          </div>
        </div>

        <!-- ══ OVERVIEW ════════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'overview'">

          <!-- KPIs -->
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-10">
            <div v-for="tile in [
              { label: 'Total messages', value: N(report.totalMessages), accent: '#f6f2e8' },
              { label: 'Reel likes', value: N(report.totalReelLikes), accent: '#ff1f7a' },
              { label: 'Conversations', value: N(report.totalConversations), accent: '#c8f700' },
              { label: 'Messaging streak', value: report.longestMessagingStreakDays + 'd', accent: '#1b45f5' },
              { label: 'Stories posted', value: N(report.totalStoriesPosted), accent: '#00d4ff' },
              { label: 'Posts published', value: N(report.totalPostsPublished), accent: '#ff6b00' },
            ]" :key="tile.label"
              class="p-4" style="background: #111; border: 2px solid #1a1a1a;"
            >
              <p class="font-display text-2xl sm:text-3xl leading-none" :style="{ color: tile.accent }">{{ tile.value }}</p>
              <p class="font-mono text-[10px] font-bold uppercase mt-2" style="color: #555;">{{ tile.label }}</p>
            </div>
          </div>

          <!-- Insight callouts -->
          <div class="grid sm:grid-cols-3 gap-4 mb-10">
            <div v-if="topConv" class="p-5" style="background: #ff1f7a; color: #0b0b0b; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Most messages with</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ shortName(topConv.name) }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(topConv.totalMessages) }} messages · {{ N(topConv.reelsExchanged) }} reels</p>
            </div>
            <div class="p-5" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Peak messaging hour</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ formatHour(peakHour) }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(report.hourlyMessages[peakHour] ?? 0) }} messages at this hour</p>
            </div>
            <div v-if="takeoffYear" class="p-5" style="background: #1b45f5; color: #fff; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Reels took over in</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ takeoffYear.year }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(takeoffYear.reelLikes) }} reel likes that year</p>
            </div>
          </div>

          <!-- Heatmap -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #c8f700;">Daily messaging activity</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Every day since you joined · darker = more messages · <span style="color: #ff3b1f;">red = midnight–5am</span></p>
            <div class="overflow-x-auto pb-2">
              <div class="flex gap-[3px]" style="min-width: fit-content;">
                <div v-for="(week, wi) in heatmapWeeks" :key="wi" class="flex flex-col gap-[3px]">
                  <div
                    v-for="(day, di) in week" :key="di"
                    class="w-[8px] h-[8px] flex-shrink-0 rounded-[1px]"
                    :title="day ? `${day.date}: ${day.total} msgs` : ''"
                    :style="{
                      background: !day || day.level === 0 ? '#1a1a1a'
                        : day.level === 1 ? '#1b3a6b'
                        : day.level === 2 ? '#1b45f5'
                        : day.level === 3 ? '#6b9fff'
                        : '#c8f700'
                    }"
                  />
                </div>
              </div>
              <div class="flex justify-between font-mono text-[9px] mt-2" style="color: #444;">
                <span>{{ report.signupTs ? new Date(report.signupTs * 1000).getFullYear() : '' }}</span>
                <span>{{ new Date().getFullYear() }}</span>
              </div>
            </div>
          </section>

          <!-- Sparklines: conversation volume per person -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #c8f700;">Relationship arcs</h2>
            <p class="font-mono text-xs mb-5" style="color: #555;">Monthly message volume for your top 4 contacts — see when each relationship peaked</p>
            <div class="grid sm:grid-cols-2 gap-4">
              <div
                v-for="(conv, i) in sparklineConvs" :key="conv.name"
                class="p-4" style="background: #111; border: 2px solid #1a1a1a;"
              >
                <div class="flex items-baseline justify-between mb-2">
                  <span class="font-display uppercase text-sm" :style="{ color: sparklineColor(i) }">{{ shortName(conv.name) }}</span>
                  <span class="font-mono text-[10px]" style="color: #555;">{{ N(conv.totalMessages) }} msgs total</span>
                </div>
                <svg viewBox="0 0 100 30" class="w-full h-10" preserveAspectRatio="none">
                  <polyline
                    :points="sparklineFor(conv)"
                    fill="none"
                    :stroke="sparklineColor(i)"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
                <div class="flex justify-between font-mono text-[9px] mt-1" style="color: #444;">
                  <span>{{ new Date(conv.firstMessageTs * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }}</span>
                  <span>{{ new Date(conv.lastMessageTs * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }}</span>
                </div>
              </div>
            </div>
          </section>

        </div>

        <!-- ══ MESSAGING ═══════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'messages'">

          <div class="grid sm:grid-cols-2 gap-6 mb-8">
            <!-- Sent vs received tile -->
            <div class="p-5" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-mono text-[10px] font-bold uppercase mb-4" style="color: #555;">Sent vs Received (all time)</p>
              <div class="flex items-end gap-6">
                <div>
                  <p class="font-display text-4xl" style="color: #ff1f7a;">{{ N(report.totalMessagesSent) }}</p>
                  <p class="font-mono text-xs mt-1 font-bold uppercase" style="color: #9d9890;">Sent by you</p>
                </div>
                <div>
                  <p class="font-display text-4xl" style="color: #1b45f5;">{{ N(report.totalMessagesReceived) }}</p>
                  <p class="font-mono text-xs mt-1 font-bold uppercase" style="color: #9d9890;">Received</p>
                </div>
              </div>
              <div class="mt-4 h-2 flex overflow-hidden rounded-sm">
                <div class="h-full" style="background: #ff1f7a;" :style="{ width: `${pct(report.totalMessagesSent, report.totalMessages)}%` }" />
                <div class="h-full" style="background: #1b45f5;" :style="{ width: `${pct(report.totalMessagesReceived, report.totalMessages)}%` }" />
              </div>
            </div>
            <!-- Streak tile -->
            <div class="p-5" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-mono text-[10px] font-bold uppercase mb-4" style="color: #555;">Messaging consistency</p>
              <p class="font-display text-4xl" style="color: #c8f700;">{{ report.longestMessagingStreakDays }}d</p>
              <p class="font-mono text-xs mt-1 font-bold uppercase" style="color: #9d9890;">Longest daily streak</p>
              <p class="font-mono text-xs mt-3" style="color: #555;">Active on {{ N(report.totalActiveDaysMessaging) }} of {{ Math.round((Date.now()/1000 - report.signupTs) / 86400) }} days ({{ pct(report.totalActiveDaysMessaging, Math.round((Date.now()/1000 - report.signupTs) / 86400)) }}%)</p>
            </div>
          </div>

          <!-- Monthly messages chart -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Messages per month</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Sent and received across all 1:1 conversations</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
              <Bar :data="monthlyMsgData" :options="monthlyMsgOptions" />
            </div>
          </section>

          <!-- Hour + DOW side by side -->
          <div class="grid sm:grid-cols-2 gap-6 mb-8">
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: #c8f700;">When you text</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;">Messages by hour of day</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 220px;">
                <Bar :data="hourlyData" :options="hourlyOptions" />
              </div>
            </section>
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">By day of week</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;"><span style="color: #c8f700;">Yellow</span> = weekend</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 220px;">
                <Bar :data="dowData" :options="dowOptions" />
              </div>
            </section>
          </div>

          <!-- Reel sharing -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Reel exchange ranking</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Who you share the most reels with — split by sent vs received</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 300px;">
              <Bar :data="reelExchangeData" :options="reelExchangeOptions" />
            </div>
          </section>

        </div>

        <!-- ══ CONTACTS ════════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'contacts'">

          <!-- Radar: conversation profile per person -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Conversation fingerprints</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Normalised score across 6 dimensions for your top 6 contacts</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 360px;">
              <Radar :data="radarData" :options="radarOptions" />
            </div>
          </section>

          <div class="grid sm:grid-cols-2 gap-6 mb-8">
            <!-- Who initiates -->
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Who starts conversations?</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;">% of conversations initiated after a 2h silence</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
                <Bar :data="initiateData" :options="initiateOptions" />
              </div>
            </section>

            <!-- Reply speed -->
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Reply speed</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;">Median reply time in minutes (exchanges under 2h)</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
                <Bar :data="replyData" :options="replyOptions" />
              </div>
            </section>
          </div>

          <!-- Contact cards table -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-5" style="color: '#c8f700'">Top contacts — full breakdown</h2>
            <div class="space-y-2">
              <div
                v-for="(conv, i) in top1on1" :key="conv.name"
                class="p-4 grid grid-cols-[1fr_auto] gap-4 items-center"
                style="background: #111; border: 2px solid #1a1a1a;"
              >
                <div>
                  <div class="flex items-center gap-3 mb-2">
                    <span
                      class="font-display uppercase text-base"
                      :style="{ color: ['#ff1f7a','#c8f700','#1b45f5','#ff6b00','#00d4ff','#ffe600','#f6f2e8','#9d9890'][i] || '#f6f2e8' }"
                    >{{ i+1 }}. {{ conv.name }}</span>
                    <span class="font-mono text-[10px]" style="color: #555;">
                      {{ new Date(conv.firstMessageTs * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }}
                      →
                      {{ new Date(conv.lastMessageTs * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) }}
                    </span>
                  </div>
                  <div class="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px]" style="color: #9d9890;">
                    <span><span style="color: #f6f2e8;">{{ N(conv.totalMessages) }}</span> msgs</span>
                    <span><span style="color: #ff1f7a;">{{ N(conv.reelsExchanged) }}</span> reels</span>
                    <span><span style="color: '#c8f700'">{{ N(conv.photosExchanged) }}</span> photos</span>
                    <span>Initiated <span style="color: '#c8f700'">{{ pct(conv.initiationsMe, conv.initiationsMe + conv.initiationsThem) }}%</span></span>
                    <span>Reply: <span style="color: #ff1f7a;">{{ conv.medianReplyMeMin }}min</span> · <span style="color: '#c8f700'">{{ conv.medianReplyThemMin }}min</span></span>
                    <span v-if="conv.longestSilenceDays > 0">Longest silence: <span style="color: #ff3b1f;">{{ conv.longestSilenceDays }}d</span></span>
                  </div>
                </div>
                <div class="text-right">
                  <div class="font-mono text-[10px]" style="color: #555;">{{ conv.activeDays }} active days</div>
                </div>
              </div>
            </div>
          </section>

          <!-- Group chats -->
          <section v-if="topGroups.length" class="mb-8">
            <h2 class="font-display uppercase text-lg mb-5" style="color: '#c8f700'">Group chats</h2>
            <div class="space-y-2">
              <div
                v-for="(conv, i) in topGroups" :key="conv.name"
                class="p-4" style="background: #111; border: 2px solid #1a1a1a;"
              >
                <div class="flex items-center justify-between gap-4">
                  <span class="font-display uppercase text-sm" style="color: #ffe600;">{{ i+1 }}. {{ conv.name }}</span>
                  <span class="font-mono text-xs" style="color: #9d9890;">{{ N(conv.totalMessages) }} msgs · {{ N(conv.reelsExchanged) }} reels</span>
                </div>
              </div>
            </div>
          </section>

        </div>

        <!-- ══ LIKES ═══════════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'likes'">

          <!-- Cumulative -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Reel likes — all time cumulative</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Total reel likes since you joined Instagram</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 280px;">
              <Line :data="cumulativeChartData" :options="cumulativeOptions" />
            </div>
          </section>

          <!-- Year by year -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Year by year</h2>
            <div class="p-4 mb-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
              <Bar :data="yearlyData" :options="yearlyOptions" />
            </div>
            <!-- Table -->
            <div class="overflow-x-auto">
              <table class="w-full font-mono text-xs" style="border-collapse: collapse;">
                <thead>
                  <tr style="border-bottom: 2px solid #1a1a1a; color: #555;">
                    <th class="text-left py-2 pr-6 font-bold uppercase">Year</th>
                    <th class="text-right py-2 pr-6 font-bold uppercase">Reel likes</th>
                    <th class="text-right py-2 pr-6 font-bold uppercase">Post likes</th>
                    <th class="text-right py-2 pr-6 font-bold uppercase">Reel %</th>
                    <th class="text-right py-2 pr-6 font-bold uppercase">Stories</th>
                    <th class="text-right py-2 font-bold uppercase">Posts</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="yr in report.yearly" :key="yr.year" style="border-bottom: 1px solid #111;">
                    <td class="py-2 pr-6 font-bold" style="color: #f6f2e8;">{{ yr.year }}</td>
                    <td class="py-2 pr-6 text-right" style="color: #ff1f7a;">{{ N(yr.reelLikes) }}</td>
                    <td class="py-2 pr-6 text-right" style="color: #1b45f5;">{{ N(yr.postLikes) }}</td>
                    <td class="py-2 pr-6 text-right">
                      <span class="px-1.5 py-0.5 font-bold" :style="{ background: yr.reelPct > 70 ? '#ff1f7a' : yr.reelPct > 40 ? '#1b45f5' : '#222', color: '#fff' }">
                        {{ yr.reelPct }}%
                      </span>
                    </td>
                    <td class="py-2 pr-6 text-right" style="color: #00d4ff;">{{ N(yr.storiesPosted) }}</td>
                    <td class="py-2 text-right" style="color: #ff6b00;">{{ N(yr.postsPublished) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- Growth -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Account growth</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">New followers and following per year</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 240px;">
              <Bar :data="growthData" :options="growthOptions" />
            </div>
          </section>

        </div>

        <!-- Reset -->
        <div class="pb-20 pt-4">
          <button type="button" class="font-mono text-xs font-bold uppercase underline underline-offset-4 cursor-pointer" style="color: #555;" @click="report = null; errorMsg = null">
            ← Load different data
          </button>
        </div>

      </template>
    </main>
  </div>
</template>
