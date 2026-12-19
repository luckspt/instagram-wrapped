<script setup lang="ts">
import {
  Chart as ChartJS,
  CategoryScale, LinearScale, RadialLinearScale,
  PointElement, LineElement, BarElement, ArcElement,
  Filler, Tooltip, Legend,
  type ChartOptions, type ChartData,
} from 'chart.js'
import { Line, Bar, Radar } from 'vue-chartjs'
import type { AllDataProgress, AllDataReport, ConversationStat, DayConvBreakdown } from '~/types/alldata'
import { fixMetaEncoding } from '~/utils/igParser'

ChartJS.register(CategoryScale, LinearScale, RadialLinearScale, PointElement, LineElement, BarElement, ArcElement, Filler, Tooltip, Legend)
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
// Keep entries in memory so we can read message files on demand
let loadedEntries: Array<{ path: string, file: File }> = []

// ── Day panel state ───────────────────────────────────────────────────────
interface DayMessage {
  ts: number
  sender: string
  fromMe: boolean
  content: string
  isReel: boolean
  reelLink: string
  reelOwner: string
  isPhoto: boolean
  isAudio: boolean
  isReaction: boolean
}

const selectedDay = ref<string | null>(null)
const selectedConvFolder = ref<string | null>(null)
const selectedConvName = ref<string | null>(null)
const convMessages = ref<DayMessage[]>([])
const loadingMessages = ref(false)

function openDay(date: string) {
  selectedDay.value = date
  selectedConvFolder.value = null
  selectedConvName.value = null
  convMessages.value = []
}
function closePanel() {
  selectedDay.value = null
  selectedConvFolder.value = null
  convMessages.value = []
}

const selectedDayBreakdown = computed(() =>
  selectedDay.value ? (report.value?.dailyConvBreakdown[selectedDay.value] ?? []) : []
)

const selectedDayFmt = computed(() => {
  if (!selectedDay.value) return ''
  return new Date(selectedDay.value + 'T00:00:00').toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  })
})

async function openConversation(convFolder: string, convName: string) {
  if (!selectedDay.value) return
  selectedConvFolder.value = convFolder
  selectedConvName.value = convName
  loadingMessages.value = true
  convMessages.value = []

  try {
    // Find all message files for this conversation
    const convFiles = loadedEntries.filter(e => {
      const p = e.path.replace(/\\/g, '/').toLowerCase()
      return p.includes(`/messages/inbox/${convFolder.toLowerCase()}/message_`) && p.endsWith('.json')
    })

    const targetDate = selectedDay.value
    const allMsgs: DayMessage[] = []

    for (const entry of convFiles) {
      const text = await entry.file.text()
      const data = JSON.parse(text) as {
        participants?: Array<{ name?: string }>
        messages?: Array<{
          sender_name?: string
          timestamp_ms?: number
          content?: string
          share?: { link?: string; original_content_owner?: string }
          photos?: unknown[]
          audio_files?: unknown[]
          reactions?: unknown[]
        }>
      }

      for (const m of data.messages ?? []) {
        if (!m.timestamp_ms) continue
        const ts = m.timestamp_ms / 1000
        const msgDate = new Date(ts * 1000)
        const msgDateKey = `${msgDate.getFullYear()}-${String(msgDate.getMonth()+1).padStart(2,'0')}-${String(msgDate.getDate()).padStart(2,'0')}`
        if (msgDateKey !== targetDate) continue

        const sender = fixMetaEncoding(m.sender_name || '')
        const content = fixMetaEncoding(m.content || '')
        const shareLink = m.share?.link || ''
        const isReel = shareLink.includes('/reel/') || shareLink.includes('/reels/') || shareLink.includes('/p/')
        const isReaction = content.startsWith('Reacted') || content.startsWith('Liked')

        allMsgs.push({
          ts,
          sender,
          fromMe: sender === me_name.value,
          content: isReaction ? '' : content,
          isReel,
          reelLink: shareLink,
          reelOwner: fixMetaEncoding(m.share?.original_content_owner || ''),
          isPhoto: Array.isArray(m.photos) && m.photos.length > 0,
          isAudio: Array.isArray(m.audio_files) && m.audio_files.length > 0,
          isReaction,
        })
      }
    }

    allMsgs.sort((a, b) => a.ts - b.ts)
    convMessages.value = allMsgs.filter(m => !m.isReaction)
  } catch (err) {
    console.error('Failed to load messages', err)
  } finally {
    loadingMessages.value = false
  }
}

// Store me name for message fromMe detection
const me_name = ref('')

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
  errorMsg.value = null; loading.value = true
  loadedEntries = entries
  progress.value = { stage: 'Starting…', progress: 2 }
  const worker = new Worker(new URL('../workers/alldata.worker.ts', import.meta.url), { type: 'module' })
  activeWorker = worker
  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data
    if (msg.type === 'progress') progress.value = msg.payload
    else if (msg.type === 'done') {
      report.value = msg.payload
      me_name.value = msg.payload.username || ''
      loading.value = false
      worker.terminate()
    }
    else if (msg.type === 'error') { errorMsg.value = msg.message; loading.value = false; worker.terminate() }
  }
  worker.onerror = err => { errorMsg.value = err.message; loading.value = false }
  worker.postMessage({ type: 'files', entries })
}

function handleFolderSelect(e: Event) {
  const files = (e.target as HTMLInputElement).files
  if (!files?.length) return
  const entries = Array.from(files).map(f => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, file: f }))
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
const shortName = (name: string) => name.split(' ')[0] || name
const fmtHour = (h: number) => h === 0 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h-12} PM`
const fmtDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
const signupDate = (ts: number) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
const accountAge = (ts: number) => ((Date.now() / 1000 - ts) / (365.25 * 86400)).toFixed(1) + ' years'
const PALETTE = ['#ff1f7a','#c8f700','#1b45f5','#ff6b00','#00d4ff','#ffe600','#f6f2e8','#9d9890']

// ── Section tabs ──────────────────────────────────────────────────────────
const activeSection = ref<'overview' | 'messages' | 'contacts' | 'likes' | 'curiosities'>('overview')
const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'messages', label: 'Messaging' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'likes', label: 'Likes' },
  { id: 'curiosities', label: 'Curiosities' },
]

// ── Derived data ──────────────────────────────────────────────────────────
const top1on1 = computed(() => report.value?.conversations.filter(c => !c.isGroup).slice(0, 8) ?? [])
const topGroups = computed(() => report.value?.conversations.filter(c => c.isGroup).slice(0, 5) ?? [])
const topReel = computed(() => [...(report.value?.conversations ?? [])].filter(c => !c.isGroup).sort((a, b) => b.reelsExchanged - a.reelsExchanged).slice(0, 8))
const peakHour = computed(() => { const h = report.value?.hourlyMessages ?? []; return h.indexOf(Math.max(...h)) })
const takeoffYear = computed(() => report.value?.yearly.find(y => y.reelLikes > 500) ?? null)

// ── Heatmap ───────────────────────────────────────────────────────────────
const heatmapWeeks = computed(() => {
  const days = report.value?.dailyMessages ?? []
  if (!days.length) return []
  const maxVal = Math.max(...days.map(d => d.total), 1)
  const byDate = new Map(days.map(d => [d.date, d.total]))

  // Group into years, each year is its own row of weeks (Mon–Sun columns)
  const firstYear = new Date(days[0]!.date + 'T00:00:00').getFullYear()
  const lastYear = new Date(days[days.length - 1]!.date + 'T00:00:00').getFullYear()

  const yearRows: Array<{
    year: number
    weeks: Array<Array<{ date: string, total: number, level: number } | null>>
  }> = []

  for (let yr = firstYear; yr <= lastYear; yr++) {
    const janFirst = new Date(`${yr}-01-01T00:00:00`)
    const decLast = new Date(`${yr}-12-31T00:00:00`)
    // Start from Monday of the week containing Jan 1
    const startOffset = (janFirst.getDay() + 6) % 7
    const start = new Date(janFirst.getTime() - startOffset * 86400000)
    // End at Sunday of the week containing Dec 31
    const endOffset = (7 - ((decLast.getDay() + 6) % 7) - 1 + 7) % 7
    const end = new Date(decLast.getTime() + endOffset * 86400000)
    const weeks: Array<Array<{ date: string, total: number, level: number } | null>> = []
    const cur = new Date(start)
    while (cur <= end) {
      const week: Array<{ date: string, total: number, level: number } | null> = []
      for (let d = 0; d < 7; d++) {
        const y = cur.getFullYear(), m = String(cur.getMonth()+1).padStart(2,'0'), day = String(cur.getDate()).padStart(2,'0')
        const dk = `${y}-${m}-${day}`
        // Mark days outside this year as null (they're padding)
        if (cur.getFullYear() !== yr) {
          week.push(null)
        } else {
          const total = byDate.get(dk) ?? 0
          const level = total === 0 ? 0 : total < maxVal * 0.2 ? 1 : total < maxVal * 0.45 ? 2 : total < maxVal * 0.7 ? 3 : 4
          week.push({ date: dk, total, level })
        }
        cur.setDate(cur.getDate() + 1)
      }
      weeks.push(week)
    }
    yearRows.push({ year: yr, weeks })
  }
  return yearRows
})

// ── Heatmap tooltip ───────────────────────────────────────────────────────
const hmTooltip = ref<{ x: number; y: number; date: string; total: number } | null>(null)

function onHmMouseMove(e: MouseEvent, day: { date: string; total: number } | null) {
  if (!day || !day.total) { hmTooltip.value = null; return }
  hmTooltip.value = { x: e.clientX, y: e.clientY, date: day.date, total: day.total }
}
function onHmMouseLeave() { hmTooltip.value = null }

function fmtHeatmapDate(dateStr: string) {
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
}
const hourDowCanvasRef = ref<HTMLCanvasElement | null>(null)

function drawHourDow() {
  const canvas = hourDowCanvasRef.value
  const grid = report.value?.hourDowGrid
  if (!canvas || !grid) return
  // If the canvas is hidden (v-show = display:none), clientWidth is 0 — defer
  if (canvas.clientWidth === 0) {
    requestAnimationFrame(drawHourDow)
    return
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = window.devicePixelRatio || 1
  const LABEL_LEFT = 42   // px reserved for hour labels on left
  const LABEL_BOTTOM = 20 // px reserved for day labels on bottom
  const W = canvas.clientWidth
  const H = canvas.clientHeight
  canvas.width = W * dpr
  canvas.height = H * dpr
  ctx.scale(dpr, dpr)
  ctx.clearRect(0, 0, W, H)

  const gridW = W - LABEL_LEFT
  const gridH = H - LABEL_BOTTOM
  const cellW = gridW / 7
  const cellH = gridH / 24
  const maxVal = Math.max(...grid.flatMap(r => r), 1)
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  for (let h = 0; h < 24; h++) {
    for (let d = 0; d < 7; d++) {
      const v = grid[h]![d]! / maxVal
      const alpha = Math.max(0.04, v * 0.92)
      ctx.fillStyle = `rgba(200,247,0,${alpha})`
      ctx.fillRect(LABEL_LEFT + d * cellW + 1, h * cellH + 1, cellW - 2, cellH - 2)
    }
  }

  // Hour labels (left side)
  ctx.fillStyle = '#666'
  ctx.font = `9px IBM Plex Mono`
  ctx.textAlign = 'right'
  for (let h = 0; h < 24; h += 3) {
    ctx.fillText(fmtHour(h), LABEL_LEFT - 4, h * cellH + cellH * 0.75)
  }

  // Day labels (bottom)
  ctx.fillStyle = '#9d9890'
  ctx.font = '10px IBM Plex Mono'
  ctx.textAlign = 'center'
  for (let d = 0; d < 7; d++) {
    ctx.fillText(days[d]!, LABEL_LEFT + d * cellW + cellW / 2, gridH + LABEL_BOTTOM - 4)
  }
}

watch([() => report.value, hourDowCanvasRef, () => activeSection.value], () => {
  if (activeSection.value === 'messages') {
    nextTick(drawHourDow)
  }
}, { flush: 'post' })

// ── CHARTS ────────────────────────────────────────────────────────────────

// Cumulative reels
const cumulativeData = computed<ChartData<'line'>>(() => ({
  labels: report.value?.cumulativeReelLikes.map(p => p.month) ?? [],
  datasets: [{ label: 'Cumulative reel likes', data: report.value?.cumulativeReelLikes.map(p => p.value) ?? [], borderColor: '#ff1f7a', backgroundColor: 'rgba(255,31,122,0.1)', borderWidth: 2, pointRadius: 0, tension: 0.3, fill: true }],
}))
const cumulativeOptions: ChartOptions<'line'> = {
  responsive: true, maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y.toLocaleString()} reels` } } },
  scales: { x: { ticks: { maxTicksLimit: 10, color: '#9d9890', callback: (_v, i, arr) => { const m = (arr[i] as {label?:string}).label ?? ''; return m.endsWith('-01') ? m.slice(0,4) : '' } }, grid: { color: 'rgba(255,255,255,0.04)' } }, y: { ticks: { color: '#9d9890', callback: v => Number(v).toLocaleString() }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Monthly messages
const monthlyMsgData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.monthly.map(m => m.month) ?? [],
  datasets: [
    { label: 'Sent', data: report.value?.monthly.map(m => m.messagesSent) ?? [], backgroundColor: '#ff1f7a', stack: 'm' },
    { label: 'Received', data: report.value?.monthly.map(m => m.messagesReceived) ?? [], backgroundColor: '#1b45f5', stack: 'm' },
  ],
}))
const monthlyMsgOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { stacked: true, ticks: { maxTicksLimit: 14, color: '#9d9890', callback: (_v, i, arr) => { const m = (arr[i] as {label?:string}).label ?? ''; return m.endsWith('-01') ? m.slice(0,4) : '' } }, grid: { display: false } }, y: { stacked: true, ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Hourly bar
const hourlyData = computed<ChartData<'bar'>>(() => ({
  labels: Array.from({ length: 24 }, (_, i) => fmtHour(i)),
  datasets: [{ label: 'Messages', data: report.value?.hourlyMessages ?? [], backgroundColor: (ctx) => { const h = ctx.dataIndex; return h <= 4 ? '#ff3b1f' : h >= 22 ? '#ff1f7a' : h >= 9 && h <= 17 ? '#1b45f5' : '#c8f700' }, borderRadius: 2 }],
}))
const hourlyOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y.toLocaleString()} msgs` } } },
  scales: { x: { ticks: { color: '#9d9890', maxRotation: 45 }, grid: { display: false } }, y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Day of week
const dowData = computed<ChartData<'bar'>>(() => ({
  labels: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
  datasets: [{ label: 'Messages', data: report.value?.weekdayMessages ?? [], backgroundColor: ['#1b45f5','#1b45f5','#1b45f5','#1b45f5','#1b45f5','#c8f700','#c8f700'], borderRadius: 2 }],
}))
const dowOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: false }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Yearly likes
const yearlyData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.yearly.map(y => String(y.year)) ?? [],
  datasets: [
    { label: 'Reels liked', data: report.value?.yearly.map(y => y.reelLikes) ?? [], backgroundColor: '#ff1f7a' },
    { label: 'Posts liked', data: report.value?.yearly.map(y => y.postLikes) ?? [], backgroundColor: '#1b45f5' },
  ],
}))
const yearlyOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Account growth
const growthData = computed<ChartData<'bar'>>(() => ({
  labels: report.value?.yearly.map(y => String(y.year)) ?? [],
  datasets: [
    { label: 'New followers', data: report.value?.yearly.map(y => y.newFollowers) ?? [], backgroundColor: '#c8f700' },
    { label: 'New following', data: report.value?.yearly.map(y => y.newFollowing) ?? [], backgroundColor: '#ffe600' },
  ],
}))
const growthOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// Radar: conversation fingerprints
const radarData = computed<ChartData<'radar'>>(() => {
  const convs = top1on1.value.slice(0, 6)
  if (!convs.length) return { labels: [], datasets: [] }
  const maxOf = (fn: (c: ConversationStat) => number) => Math.max(...convs.map(fn), 1)
  return {
    labels: ['Messages', 'Reels', 'Photos', 'Audio', 'Reactions', 'Activity'],
    datasets: convs.map((c, i) => ({
      label: shortName(c.name),
      data: [
        Math.round((c.totalMessages / maxOf(x => x.totalMessages)) * 100),
        Math.round((c.reelsExchanged / maxOf(x => x.reelsExchanged)) * 100),
        Math.round((c.photosExchanged / maxOf(x => x.photosExchanged)) * 100),
        Math.round((c.audioMessages / maxOf(x => x.audioMessages)) * 100),
        Math.round((c.reactions / maxOf(x => x.reactions)) * 100),
        Math.round((c.activeDays / maxOf(x => x.activeDays)) * 100),
      ],
      borderColor: PALETTE[i]!, backgroundColor: PALETTE[i]! + '20', borderWidth: 2, pointRadius: 3,
    })),
  }
})
const radarOpts: ChartOptions<'radar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, position: 'bottom', labels: { color: '#9d9890', boxWidth: 10, padding: 12 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { r: { ticks: { display: false }, pointLabels: { color: '#9d9890', font: { size: 10 } }, grid: { color: 'rgba(255,255,255,0.08)' }, angleLines: { color: 'rgba(255,255,255,0.08)' }, min: 0, max: 100 } },
}

// Who initiates
const initiateData = computed<ChartData<'bar'>>(() => {
  const convs = top1on1.value.slice(0, 7)
  return {
    labels: convs.map(c => shortName(c.name)),
    datasets: [
      { label: 'You', data: convs.map(c => pct(c.initiationsMe, c.initiationsMe + c.initiationsThem)), backgroundColor: '#ff1f7a', stack: 'i' },
      { label: 'Them', data: convs.map(c => pct(c.initiationsThem, c.initiationsMe + c.initiationsThem)), backgroundColor: '#1b45f5', stack: 'i' },
    ],
  }
})
const initiateOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y' as const,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.x}%` } } },
  scales: { x: { stacked: true, max: 100, ticks: { color: '#9d9890', callback: v => v + '%' }, grid: { color: 'rgba(255,255,255,0.04)' } }, y: { stacked: true, ticks: { color: '#f6f2e8' }, grid: { display: false } } },
}

// Reel exchange
const reelExchangeData = computed<ChartData<'bar'>>(() => ({
  labels: topReel.value.slice(0, 8).map(c => shortName(c.name)),
  datasets: [
    { label: 'You sent', data: topReel.value.slice(0, 8).map(c => c.reelsSent), backgroundColor: '#ff1f7a', stack: 'r' },
    { label: 'They sent', data: topReel.value.slice(0, 8).map(c => c.reelsReceived), backgroundColor: '#c8f700', stack: 'r' },
  ],
}))
const reelExchangeOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y' as const,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { stacked: true, ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } }, y: { stacked: true, ticks: { color: '#f6f2e8' }, grid: { display: false } } },
}

// Reply speed
const replyData = computed<ChartData<'bar'>>(() => ({
  labels: top1on1.value.slice(0, 7).map(c => shortName(c.name)),
  datasets: [
    { label: 'Your median reply (min)', data: top1on1.value.slice(0, 7).map(c => c.medianReplyMeMin), backgroundColor: '#ff1f7a', borderRadius: 2 },
    { label: 'Their median reply (min)', data: top1on1.value.slice(0, 7).map(c => c.medianReplyThemMin), backgroundColor: '#1b45f5', borderRadius: 2 },
  ],
}))
const replyOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${ctx.parsed.y} min` } } },
  scales: { x: { ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { ticks: { color: '#9d9890', callback: v => v + 'm' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// SHARE OF VOICE: stacked area showing who dominated each year
const shareOfVoiceData = computed<ChartData<'bar'>>(() => {
  const convs = top1on1.value.slice(0, 5)
  const years = [...new Set(convs.flatMap(c => Object.keys(c.yearlyMessages).map(Number)))].sort()
  return {
    labels: years.map(String),
    datasets: convs.map((c, i) => ({
      label: shortName(c.name),
      data: years.map(y => {
        const total = convs.reduce((s, cc) => s + (cc.yearlyMessages[y] || 0), 0) || 1
        return Math.round(((c.yearlyMessages[y] || 0) / total) * 100)
      }),
      backgroundColor: PALETTE[i]! + 'dd',
      stack: 'sov',
    })),
  }
})
const shareOfVoiceOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890', callbacks: { label: ctx => ` ${shortName((top1on1.value[ctx.datasetIndex] as ConversationStat | undefined)?.name ?? '')}: ${ctx.parsed.y}%` } } },
  scales: { x: { stacked: true, ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { stacked: true, max: 100, ticks: { color: '#9d9890', callback: v => v + '%' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// MESSAGE LENGTH distribution
const msgLengthData = computed<ChartData<'bar'>>(() => {
  const r = report.value
  if (!r) return { labels: [], datasets: [] }
  const keys = ['1 word', '2–5', '6–15', '16–50', '51+']
  const me = keys.map(k => r.msgLengthMe[k] || 0)
  const them = keys.map(k => r.msgLengthThem[k] || 0)
  return {
    labels: keys,
    datasets: [
      { label: 'You', data: me, backgroundColor: '#ff1f7a', borderRadius: 2 },
      { label: 'Others', data: them, backgroundColor: '#1b45f5', borderRadius: 2 },
    ],
  }
})
const msgLengthOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { ticks: { color: '#f6f2e8' }, grid: { display: false } }, y: { ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } } },
}

// TOP CREATORS bar
const topCreatorsData = computed<ChartData<'bar'>>(() => ({
  labels: (report.value?.topCreators ?? []).slice(0, 15).map(c => `@${c.username}`),
  datasets: [
    { label: 'Reel likes', data: (report.value?.topCreators ?? []).slice(0, 15).map(c => c.reelLikes), backgroundColor: '#ff1f7a', stack: 'c' },
    { label: 'Post likes', data: (report.value?.topCreators ?? []).slice(0, 15).map(c => c.postLikes), backgroundColor: '#1b45f5', stack: 'c' },
  ],
}))
const topCreatorsOpts: ChartOptions<'bar'> = {
  responsive: true, maintainAspectRatio: false, indexAxis: 'y' as const,
  plugins: { legend: { display: true, labels: { color: '#9d9890', boxWidth: 10 } }, tooltip: { backgroundColor: '#111', borderColor: '#333', borderWidth: 1, titleColor: '#f6f2e8', bodyColor: '#9d9890' } },
  scales: { x: { stacked: true, ticks: { color: '#9d9890' }, grid: { color: 'rgba(255,255,255,0.04)' } }, y: { stacked: true, ticks: { color: '#f6f2e8', font: { size: 10 } }, grid: { display: false } } },
}

// Sparkline helper
const sparklineConvs = computed(() => top1on1.value.slice(0, 4))
function sparklineFor(conv: ConversationStat) {
  const months = Object.keys(conv.monthlyMessages).sort()
  const values = months.map(m => conv.monthlyMessages[m] ?? 0)
  if (values.length < 2) return ''
  const max = Math.max(...values, 1)
  return values.map((v, i) => `${(i/(values.length-1))*100},${28-(v/max)*26}`).join(' ')
}

// Ghost score: how long since last message (bubble size = messages total)
const ghostData = computed(() =>
  top1on1.value.map((c, i) => ({
    name: shortName(c.name),
    daysSince: c.daysSinceLastMessage,
    totalMessages: c.totalMessages,
    color: PALETTE[i] || '#9d9890',
  })).sort((a, b) => b.daysSince - a.daysSince)
)
</script>

<template>
  <div class="min-h-screen w-full" style="background: #0b0b0b; color: #f6f2e8;">

    <!-- Header -->
    <header class="sticky top-0 z-30 w-full" style="background: rgba(11,11,11,0.96); border-bottom: 2px solid rgba(246,242,232,0.07); backdrop-filter: blur(8px);">
      <div class="max-w-7xl mx-auto px-5 sm:px-8 h-14 flex items-center justify-between gap-4">
        <div class="flex items-center gap-4">
          <NuxtLink to="/" class="flex items-center gap-2 font-mono text-xs font-bold uppercase opacity-50 hover:opacity-100 transition-opacity">
            <UIcon name="i-lucide-arrow-left" class="w-4 h-4" /> Back
          </NuxtLink>
          <div class="w-px h-4 bg-white/20" />
          <span class="font-display uppercase text-sm tracking-tight">All-Time Insights</span>
        </div>
        <nav v-if="report" class="hidden sm:flex items-center gap-1">
          <button v-for="tab in TABS" :key="tab.id" type="button"
            class="px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors"
            :style="activeSection === tab.id ? { background: '#c8f700', color: '#0b0b0b' } : { color: '#9d9890' }"
            @click="activeSection = (tab.id as typeof activeSection)">
            {{ tab.label }}
          </button>
        </nav>
        <span class="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 font-mono text-[11px] font-bold uppercase" style="color: #c8f700; border: 1px solid rgba(200,247,0,0.3);">
          <UIcon name="i-lucide-shield-check" class="w-3 h-3" /> Local only
        </span>
      </div>
    </header>

    <main class="w-full max-w-7xl mx-auto px-5 sm:px-8 py-8">

      <!-- ── Upload ─────────────────────────────────────────────────────── -->
      <template v-if="!report && !loading">
        <div class="max-w-lg mx-auto pt-16">
          <h1 class="font-display uppercase text-5xl sm:text-6xl leading-[0.88] mb-4">ALL-TIME<br><span style="color: #c8f700;">INSIGHTS.</span></h1>
          <p class="font-mono text-sm mb-10" style="color: #9d9890; line-height: 1.6;">Drop your full Instagram export — the "all" folder. We'll analyse <strong style="color: #f6f2e8;">6+ years</strong> of your messaging, likes, content, and growth.</p>
          <div class="p-7 transition-all duration-150"
            :style="isDragging ? { background: '#c8f700', color: '#0b0b0b', border: '3px solid #0b0b0b', transform: 'translate(-2px,-2px)', boxShadow: '12px 12px 0 #ff3b1f' } : { background: '#111', color: '#f6f2e8', border: '2px solid #333', boxShadow: '8px 8px 0 #c8f700' }"
            @dragenter.prevent="isDragging = true" @dragover.prevent @dragleave.prevent="isDragging = false" @drop="handleDrop">
            <input ref="folderInputRef" type="file" webkitdirectory directory multiple class="hidden" @change="handleFolderSelect">
            <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-2" style="color: #c8f700;">Full Instagram Export</p>
            <p class="font-display uppercase text-xl">{{ isDragging ? 'Drop it!' : 'Drop the "all" folder or choose below' }}</p>
            <div class="mt-6 flex flex-wrap gap-3">
              <button type="button" class="inline-flex items-center gap-2 px-5 py-2.5 font-display uppercase text-sm poster-btn cursor-pointer" style="background: #c8f700; color: #0b0b0b;" @click="folderInputRef?.click()">
                <UIcon name="i-lucide-folder-open" class="w-4 h-4" /> Choose Folder
              </button>
            </div>
            <p v-if="errorMsg" class="mt-5 px-3 py-2 font-mono text-xs font-bold" style="background: #ff3b1f; color: #fff;">{{ errorMsg }}</p>
          </div>
        </div>
      </template>

      <!-- ── Loading ───────────────────────────────────────────────────── -->
      <template v-else-if="loading">
        <div class="max-w-md mx-auto pt-32 text-center">
          <div class="font-display uppercase text-4xl mb-2" style="color: #c8f700;">{{ progress.stage }}</div>
          <div class="h-1 w-full mt-6 mb-3" style="background: #1a1a1a;">
            <div class="h-full transition-all duration-300" style="background: #c8f700;" :style="{ width: `${progress.progress}%` }" />
          </div>
          <p class="font-mono text-xs" style="color: #9d9890;">{{ progress.progress }}%</p>
          <p class="font-mono text-[11px] mt-6" style="color: #444;">Processing 300k+ messages takes a moment…</p>
        </div>
      </template>

      <!-- ── Report ─────────────────────────────────────────────────────── -->
      <template v-else-if="report">

        <!-- Mobile tabs -->
        <div class="sm:hidden flex gap-1 mb-6 overflow-x-auto no-scrollbar pb-1">
          <button v-for="tab in TABS" :key="tab.id" type="button"
            class="px-3 py-1.5 font-mono text-[11px] font-bold uppercase whitespace-nowrap cursor-pointer flex-shrink-0"
            :style="activeSection === tab.id ? { background: '#c8f700', color: '#0b0b0b' } : { background: '#111', color: '#9d9890', border: '1px solid #333' }"
            @click="activeSection = (tab.id as typeof activeSection)">
            {{ tab.label }}
          </button>
        </div>

        <!-- Identity -->
        <div class="mb-8 pb-6" style="border-bottom: 1px solid rgba(246,242,232,0.07);">
          <div class="flex flex-wrap items-baseline gap-x-5 gap-y-1">
            <h1 class="font-display uppercase text-3xl sm:text-4xl">@{{ report.username }}</h1>
            <span class="font-mono text-sm" style="color: #9d9890;">Since {{ signupDate(report.signupTs) }} · {{ accountAge(report.signupTs) }}</span>
          </div>
        </div>

        <!-- ══ OVERVIEW ══════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'overview'">

          <!-- KPI tiles -->
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-10">
            <div v-for="tile in [
              { label: 'Total messages', value: N(report.totalMessages), accent: '#f6f2e8' },
              { label: 'Words typed', value: N(report.totalWordsTyped), accent: '#c8f700' },
              { label: 'Reel likes', value: N(report.totalReelLikes), accent: '#ff1f7a' },
              { label: 'Conversations', value: N(report.totalConversations), accent: '#1b45f5' },
              { label: 'Messaging streak', value: report.longestMessagingStreakDays + 'd', accent: '#ff6b00' },
              { label: 'Active days', value: N(report.totalActiveDaysMessaging), accent: '#00d4ff' },
            ]" :key="tile.label" class="p-4" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-display text-2xl sm:text-3xl leading-none" :style="{ color: tile.accent }">{{ tile.value }}</p>
              <p class="font-mono text-[10px] font-bold uppercase mt-2" style="color: #555;">{{ tile.label }}</p>
            </div>
          </div>

          <!-- Callouts -->
          <div class="grid sm:grid-cols-3 gap-4 mb-10">
            <div v-if="top1on1[0]" class="p-5" style="background: #ff1f7a; color: #0b0b0b; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Most messages with</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ shortName(top1on1[0].name) }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(top1on1[0].totalMessages) }} msgs · {{ N(top1on1[0].reelsExchanged) }} reels</p>
            </div>
            <div class="p-5" style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Peak hour</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ fmtHour(peakHour) }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(report.hourlyMessages[peakHour] ?? 0) }} messages</p>
            </div>
            <div v-if="takeoffYear" class="p-5" style="background: #1b45f5; color: #fff; border: 2px solid #0b0b0b;">
              <p class="font-mono text-[10px] font-bold uppercase tracking-widest mb-1">Reels took over</p>
              <p class="font-display uppercase text-3xl font-black leading-tight">{{ takeoffYear.year }}</p>
              <p class="font-mono text-xs mt-2 font-bold uppercase">{{ N(takeoffYear.reelLikes) }} reel likes that year</p>
            </div>
          </div>

          <!-- Full activity heatmap -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #c8f700;">Daily messaging — full history</h2>
            <p class="font-mono text-xs mb-5" style="color: #555;">One row per year · brighter = more messages · hover for details</p>
            <div class="space-y-2" @mouseleave="onHmMouseLeave">
              <!-- Day-of-week header -->
              <div class="flex items-center gap-2">
                <span class="font-mono text-[9px] w-9 flex-shrink-0" style="color: transparent;">0000</span>
                <div class="flex gap-[3px]">
                  <div v-for="d in ['M','T','W','T','F','S','S']" :key="d" class="w-[9px] text-center font-mono text-[8px]" style="color: #444;">{{ d }}</div>
                </div>
              </div>
              <div v-for="row in heatmapWeeks" :key="row.year" class="flex items-center gap-2">
                <span class="font-mono text-[10px] font-bold w-9 flex-shrink-0 text-right" style="color: #555;">{{ row.year }}</span>
                <div class="flex flex-wrap gap-[3px]">
                  <div
                    v-for="(week, wi) in row.weeks" :key="wi"
                    class="flex flex-col gap-[3px]"
                  >
                    <div
                      v-for="(day, di) in week" :key="di"
                      class="w-[9px] h-[9px] flex-shrink-0 rounded-[1px]"
                      :class="day && day.total > 0 ? 'cursor-pointer hover:ring-1 hover:ring-white/40' : ''"
                      :style="{
                        background: !day ? 'transparent'
                          : day.level === 0 ? '#1a1a1a'
                          : day.level === 1 ? '#2a4a1a'
                          : day.level === 2 ? '#4a8a2a'
                          : day.level === 3 ? '#80c840'
                          : '#c8f700'
                      }"
                      @mousemove="day && day.total > 0 ? onHmMouseMove($event, day) : onHmMouseLeave()"
                      @click.stop="day && day.total > 0 ? openDay(day.date) : undefined"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- Relationship arcs sparklines -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Relationship arcs</h2>
            <p class="font-mono text-xs mb-5" style="color: #555;">Monthly message volume per person — see when each relationship peaked or faded</p>
            <div class="grid sm:grid-cols-2 gap-4">
              <div v-for="(conv, i) in sparklineConvs" :key="conv.name" class="p-4" style="background: #111; border: 2px solid #1a1a1a;">
                <div class="flex items-baseline justify-between mb-2">
                  <span class="font-display uppercase text-sm" :style="{ color: PALETTE[i] }">{{ shortName(conv.name) }}</span>
                  <span class="font-mono text-[10px]" style="color: #555;">{{ N(conv.totalMessages) }} msgs · {{ conv.daysSinceLastMessage === 0 ? 'active today' : conv.daysSinceLastMessage + 'd ago' }}</span>
                </div>
                <svg viewBox="0 0 100 30" class="w-full h-10" preserveAspectRatio="none">
                  <polyline :points="sparklineFor(conv)" fill="none" :stroke="PALETTE[i]!" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
                <div class="flex justify-between font-mono text-[9px] mt-1" style="color: #444;">
                  <span>{{ fmtDate(conv.firstMessageTs) }}</span>
                  <span>{{ fmtDate(conv.lastMessageTs) }}</span>
                </div>
              </div>
            </div>
          </section>

          <!-- Share of voice -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Who dominated your DMs each year?</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">% share of your top 5 contacts' combined message volume per year</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
              <Bar :data="shareOfVoiceData" :options="shareOfVoiceOpts" />
            </div>
          </section>

        </div>

        <!-- ══ MESSAGING ════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'messages'">

          <div class="grid sm:grid-cols-3 gap-4 mb-8">
            <div class="p-5" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-mono text-[10px] uppercase mb-3" style="color: #555;">Sent vs Received</p>
              <div class="flex items-end gap-5">
                <div><p class="font-display text-3xl" style="color: #ff1f7a;">{{ N(report.totalMessagesSent) }}</p><p class="font-mono text-[10px] mt-1 uppercase" style="color: #9d9890;">Sent</p></div>
                <div><p class="font-display text-3xl" style="color: #1b45f5;">{{ N(report.totalMessagesReceived) }}</p><p class="font-mono text-[10px] mt-1 uppercase" style="color: #9d9890;">Received</p></div>
              </div>
              <div class="mt-3 h-1.5 flex overflow-hidden">
                <div class="h-full" style="background: #ff1f7a;" :style="{ width: `${pct(report.totalMessagesSent, report.totalMessages)}%` }" />
                <div class="h-full" style="background: #1b45f5;" :style="{ width: `${pct(report.totalMessagesReceived, report.totalMessages)}%` }" />
              </div>
            </div>
            <div class="p-5" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-mono text-[10px] uppercase mb-3" style="color: #555;">Words typed total</p>
              <p class="font-display text-3xl" style="color: #c8f700;">{{ N(report.totalWordsTyped) }}</p>
              <p class="font-mono text-[10px] mt-1 uppercase" style="color: #9d9890;">≈ {{ Math.round(report.totalWordsTyped / 90000) }} novels worth</p>
            </div>
            <div class="p-5" style="background: #111; border: 2px solid #1a1a1a;">
              <p class="font-mono text-[10px] uppercase mb-3" style="color: #555;">Active messaging days</p>
              <p class="font-display text-3xl" style="color: '#c8f700'">{{ N(report.totalActiveDaysMessaging) }}</p>
              <p class="font-mono text-[10px] mt-1 uppercase" style="color: #9d9890;">{{ pct(report.totalActiveDaysMessaging, Math.round((Date.now()/1000 - report.signupTs) / 86400)) }}% of days since joining</p>
            </div>
          </div>

          <!-- Monthly messages -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Messages per month</h2>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
              <Bar :data="monthlyMsgData" :options="monthlyMsgOpts" />
            </div>
          </section>

          <!-- Hour + DOW -->
          <div class="grid sm:grid-cols-2 gap-6 mb-8">
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: #c8f700;">When you text</h2>
              <p class="font-mono text-xs mb-3" style="color: #555;"><span style="color:#ff3b1f">■</span> midnight <span style="color:#1b45f5">■</span> work hours <span style="color:#ff1f7a">■</span> late night <span style="color:#c8f700">■</span> other</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 220px;">
                <Bar :data="hourlyData" :options="hourlyOpts" />
              </div>
            </section>
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">By day of week</h2>
              <p class="font-mono text-xs mb-3" style="color: #555;"><span style="color:#c8f700">■</span> weekend</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 220px;">
                <Bar :data="dowData" :options="dowOpts" />
              </div>
            </section>
          </div>

          <!-- Hour × Day-of-week heatmap -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Hour × Day grid</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">When exactly do you text the most? <span style="color:#c8f700">■</span> brighter = more messages</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a;">
              <div class="relative" style="height: 300px;">
                <canvas ref="hourDowCanvasRef" class="w-full h-full" style="display: block;" />
              </div>
            </div>
          </section>

          <!-- Message length -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Message length</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">How many words do you usually send in a single message?</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 240px;">
              <Bar :data="msgLengthData" :options="msgLengthOpts" />
            </div>
          </section>

          <!-- Reel sharing -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Reel exchange ranking</h2>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 300px;">
              <Bar :data="reelExchangeData" :options="reelExchangeOpts" />
            </div>
          </section>

        </div>

        <!-- ══ CONTACTS ══════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'contacts'">

          <!-- Radar -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Conversation fingerprints</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Normalised score across 6 dimensions for top 6 contacts</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 360px;">
              <Radar :data="radarData" :options="radarOpts" />
            </div>
          </section>

          <div class="grid sm:grid-cols-2 gap-6 mb-8">
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Who starts conversations?</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;">% of conversations initiated after 2h silence</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 280px;">
                <Bar :data="initiateData" :options="initiateOpts" />
              </div>
            </section>
            <section>
              <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Reply speed</h2>
              <p class="font-mono text-xs mb-4" style="color: #555;">Median reply time in minutes (exchanges under 2h)</p>
              <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 280px;">
                <Bar :data="replyData" :options="replyOpts" />
              </div>
            </section>
          </div>

          <!-- Ghost score: who went quiet -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Who went quiet?</h2>
            <p class="font-mono text-xs mb-5" style="color: #555;">Days since last message · bigger number = longer silence</p>
            <div class="space-y-2">
              <div v-for="(item, i) in ghostData" :key="item.name"
                class="flex items-center gap-4 p-3"
                style="background: #111; border: 2px solid #1a1a1a;"
              >
                <span class="font-display uppercase text-sm w-28 flex-shrink-0" :style="{ color: PALETTE[i] || '#9d9890' }">{{ item.name }}</span>
                <div class="flex-1 h-2 overflow-hidden" style="background: #1a1a1a;">
                  <div class="h-full"
                    :style="{
                      width: `${Math.min(100, (item.daysSince / Math.max(...ghostData.map(g => g.daysSince), 1)) * 100)}%`,
                      background: item.daysSince === 0 ? '#c8f700' : item.daysSince < 7 ? '#1b45f5' : item.daysSince < 30 ? '#ff6b00' : '#ff3b1f'
                    }"
                  />
                </div>
                <span class="font-mono text-xs flex-shrink-0" style="color: #9d9890;">
                  {{ item.daysSince === 0 ? 'today' : item.daysSince + 'd ago' }}
                </span>
                <span class="font-mono text-[10px] flex-shrink-0 hidden sm:block" style="color: #555;">{{ N(item.totalMessages) }} msgs</span>
              </div>
            </div>
          </section>

          <!-- Contact cards -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-5" style="color: '#c8f700'">Full breakdown</h2>
            <div class="space-y-2">
              <div v-for="(conv, i) in top1on1" :key="conv.name" class="p-4" style="background: #111; border: 2px solid #1a1a1a;">
                <div class="flex items-center gap-3 mb-2">
                  <span class="font-display uppercase text-base" :style="{ color: PALETTE[i] || '#f6f2e8' }">{{ i+1 }}. {{ conv.name }}</span>
                  <span class="font-mono text-[10px]" style="color: #555;">{{ fmtDate(conv.firstMessageTs) }} → {{ fmtDate(conv.lastMessageTs) }}</span>
                </div>
                <div class="flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px]" style="color: #9d9890;">
                  <span><span style="color: #f6f2e8;">{{ N(conv.totalMessages) }}</span> msgs</span>
                  <span>sent <span style="color: #ff1f7a;">{{ pct(conv.sentMessages, conv.totalMessages) }}%</span></span>
                  <span><span style="color: #ff1f7a;">{{ N(conv.reelsExchanged) }}</span> reels</span>
                  <span><span style="color: '#c8f700'">{{ N(conv.photosExchanged) }}</span> photos</span>
                  <span>init <span style="color: '#c8f700'">{{ pct(conv.initiationsMe, conv.initiationsMe + conv.initiationsThem) }}%</span></span>
                  <span>reply <span style="color: #ff1f7a;">{{ conv.medianReplyMeMin }}m</span> · <span style="color: '#c8f700'">{{ conv.medianReplyThemMin }}m</span></span>
                  <span v-if="conv.longestSilenceDays > 7">silence <span style="color: #ff3b1f;">{{ conv.longestSilenceDays }}d</span></span>
                  <span>double-texts me <span style="color: '#c8f700'">{{ pct(conv.doubleTextsMe, conv.sentMessages) }}%</span></span>
                </div>
              </div>
            </div>
          </section>

          <!-- Group chats -->
          <section v-if="topGroups.length" class="mb-8">
            <h2 class="font-display uppercase text-lg mb-5" style="color: '#c8f700'">Group chats</h2>
            <div class="space-y-2">
              <div v-for="(conv, i) in topGroups" :key="conv.name" class="p-4 flex items-center justify-between" style="background: #111; border: 2px solid #1a1a1a;">
                <span class="font-display uppercase text-sm" style="color: #ffe600;">{{ i+1 }}. {{ conv.name }}</span>
                <span class="font-mono text-xs" style="color: #9d9890;">{{ N(conv.totalMessages) }} msgs · {{ N(conv.reelsExchanged) }} reels</span>
              </div>
            </div>
          </section>

        </div>

        <!-- ══ LIKES ════════════════════════════════════════════════════ -->
        <div v-show="activeSection === 'likes'">

          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: #ff1f7a;">Reel likes — all time cumulative</h2>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 280px;">
              <Line :data="cumulativeData" :options="cumulativeOptions" />
            </div>
          </section>

          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Year by year</h2>
            <div class="p-4 mb-4" style="background: #111; border: 2px solid #1a1a1a; height: 260px;">
              <Bar :data="yearlyData" :options="yearlyOpts" />
            </div>
            <div class="overflow-x-auto">
              <table class="w-full font-mono text-xs" style="border-collapse: collapse;">
                <thead>
                  <tr style="border-bottom: 2px solid #1a1a1a; color: #555;">
                    <th class="text-left py-2 pr-4 font-bold uppercase">Year</th>
                    <th class="text-right py-2 pr-4 font-bold uppercase">Reels</th>
                    <th class="text-right py-2 pr-4 font-bold uppercase">Posts</th>
                    <th class="text-right py-2 pr-4 font-bold uppercase">Reel %</th>
                    <th class="text-left py-2 font-bold uppercase">Top interests</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="yr in report.yearly" :key="yr.year" style="border-bottom: 1px solid #111;">
                    <td class="py-2 pr-4 font-bold" style="color: #f6f2e8;">{{ yr.year }}</td>
                    <td class="py-2 pr-4 text-right" style="color: #ff1f7a;">{{ N(yr.reelLikes) }}</td>
                    <td class="py-2 pr-4 text-right" style="color: #1b45f5;">{{ N(yr.postLikes) }}</td>
                    <td class="py-2 pr-4 text-right">
                      <span class="px-1.5 py-0.5 font-bold" :style="{ background: yr.reelPct > 70 ? '#ff1f7a' : yr.reelPct > 40 ? '#1b45f5' : '#222', color: '#fff' }">{{ yr.reelPct }}%</span>
                    </td>
                    <td class="py-2">
                      <span v-for="tag in yr.topTags.slice(0, 4)" :key="tag" class="inline-block mr-1.5 mb-0.5 px-1.5 py-0.5 font-mono text-[10px]" style="background: #1a1a1a; color: #9d9890;">#{{ tag }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- Top creators -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Top creators — all time</h2>
            <p class="font-mono text-xs mb-4" style="color: #555;">Accounts you've liked the most since you joined</p>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 400px;">
              <Bar :data="topCreatorsData" :options="topCreatorsOpts" />
            </div>
          </section>

          <!-- Growth -->
          <section class="mb-8">
            <h2 class="font-display uppercase text-lg mb-1" style="color: '#c8f700'">Account growth</h2>
            <div class="p-4" style="background: #111; border: 2px solid #1a1a1a; height: 240px;">
              <Bar :data="growthData" :options="growthOpts" />
            </div>
          </section>

        </div>

        <!-- ══ CURIOSITIES ═══════════════════════════════════════════════ -->
        <div v-show="activeSection === 'curiosities'">

          <!-- Per-year top interests evolution -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-xl mb-2" style="color: #c8f700;">Your interests, year by year</h2>
            <p class="font-mono text-xs mb-6" style="color: #555;">What hashtags you liked most in each year — a map of how your taste evolved</p>
            <div class="space-y-5">
              <div v-for="yr in [...report.yearly].filter(y => y.topTags.length)" :key="yr.year" class="flex items-start gap-5">
                <span class="font-display text-2xl w-14 flex-shrink-0" style="color: #555;">{{ yr.year }}</span>
                <div class="flex flex-wrap gap-2 pt-1">
                  <span
                    v-for="(tag, ti) in yr.topTags" :key="tag"
                    class="px-3 py-1.5 font-mono text-xs font-bold uppercase"
                    :style="{
                      background: ti === 0 ? '#ff1f7a' : ti === 1 ? '#c8f700' : ti === 2 ? '#1b45f5' : '#1a1a1a',
                      color: ti <= 2 ? '#0b0b0b' : '#9d9890',
                      fontSize: `${14 - ti}px`
                    }"
                  >
                    #{{ tag }}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <!-- Double texting rates -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-xl mb-2" style="color: '#c8f700'">Double texter? You vs them</h2>
            <p class="font-mono text-xs mb-6" style="color: #555;">% of messages sent in a row without waiting for a reply</p>
            <div class="space-y-3">
              <div v-for="(conv, i) in top1on1.slice(0, 7)" :key="conv.name" class="p-4" style="background: #111; border: 2px solid #1a1a1a;">
                <div class="flex items-center gap-3 mb-2">
                  <span class="font-display uppercase text-sm w-28 flex-shrink-0" :style="{ color: PALETTE[i] }">{{ shortName(conv.name) }}</span>
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <div>
                    <div class="flex justify-between font-mono text-[10px] mb-1" style="color: #9d9890;"><span>YOU</span><span>{{ pct(conv.doubleTextsMe, conv.sentMessages) }}%</span></div>
                    <div class="h-2 overflow-hidden" style="background: #1a1a1a;">
                      <div class="h-full" style="background: #ff1f7a;" :style="{ width: `${pct(conv.doubleTextsMe, conv.sentMessages)}%` }" />
                    </div>
                  </div>
                  <div>
                    <div class="flex justify-between font-mono text-[10px] mb-1" style="color: #9d9890;"><span>{{ shortName(conv.name).toUpperCase() }}</span><span>{{ pct(conv.doubleTextsThem, conv.receivedMessages) }}%</span></div>
                    <div class="h-2 overflow-hidden" style="background: #1a1a1a;">
                      <div class="h-full" style="background: #c8f700;" :style="{ width: `${pct(conv.doubleTextsThem, conv.receivedMessages)}%` }" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- Reactions given vs received per relationship -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-xl mb-2" style="color: '#c8f700'">Reactions: who appreciates more?</h2>
            <p class="font-mono text-xs mb-6" style="color: #555;">Reactions you dropped on their messages vs reactions they dropped on yours</p>
            <div class="space-y-3">
              <div v-for="(conv, i) in top1on1.slice(0, 7)" :key="conv.name" class="p-4 flex items-center gap-4" style="background: #111; border: 2px solid #1a1a1a;">
                <span class="font-display uppercase text-sm w-28 flex-shrink-0" :style="{ color: PALETTE[i] }">{{ shortName(conv.name) }}</span>
                <div class="flex-1">
                  <div class="flex gap-1 h-6 overflow-hidden rounded-sm">
                    <div class="h-full flex items-center justify-end pr-1 font-mono text-[9px]"
                      :style="{ width: `${pct(conv.reactionsGiven, conv.reactionsGiven + conv.reactionsReceived)}%`, background: '#ff1f7a', color: '#0b0b0b', minWidth: '28px' }">
                      {{ pct(conv.reactionsGiven, conv.reactionsGiven + conv.reactionsReceived) }}%
                    </div>
                    <div class="h-full flex items-center justify-start pl-1 font-mono text-[9px]"
                      :style="{ width: `${pct(conv.reactionsReceived, conv.reactionsGiven + conv.reactionsReceived)}%`, background: '#c8f700', color: '#0b0b0b', minWidth: '28px' }">
                      {{ pct(conv.reactionsReceived, conv.reactionsGiven + conv.reactionsReceived) }}%
                    </div>
                  </div>
                </div>
                <div class="font-mono text-[10px] flex-shrink-0 text-right" style="color: #555; min-width: 80px;">
                  <div style="color: #ff1f7a;">↑ {{ N(conv.reactionsGiven) }} given</div>
                  <div style="color: #c8f700;">↓ {{ N(conv.reactionsReceived) }} got</div>
                </div>
              </div>
            </div>
            <p class="font-mono text-[10px] mt-3" style="color: #555;"><span style="color:#ff1f7a">■</span> you reacted to them &nbsp; <span style="color:#c8f700">■</span> they reacted to you</p>
          </section>

          <!-- Longest silences all time -->
          <section class="mb-10">
            <h2 class="font-display uppercase text-xl mb-2" style="color: '#c8f700'">Longest silences</h2>
            <p class="font-mono text-xs mb-6" style="color: #555;">The biggest gaps in each relationship</p>
            <div class="space-y-2">
              <div v-for="(conv, i) in [...top1on1].sort((a,b) => b.longestSilenceDays - a.longestSilenceDays).slice(0,8)" :key="conv.name"
                class="flex items-center gap-4 p-3" style="background: #111; border: 2px solid #1a1a1a;">
                <span class="font-display uppercase text-sm w-28 flex-shrink-0" :style="{ color: PALETTE[top1on1.indexOf(conv)] || '#9d9890' }">{{ shortName(conv.name) }}</span>
                <div class="flex-1 h-2 overflow-hidden" style="background: #1a1a1a;">
                  <div class="h-full" :style="{ width: `${Math.min(100, (conv.longestSilenceDays / Math.max(...top1on1.map(c => c.longestSilenceDays), 1)) * 100)}%`, background: conv.longestSilenceDays > 60 ? '#ff3b1f' : conv.longestSilenceDays > 14 ? '#ff6b00' : '#1b45f5' }" />
                </div>
                <span class="font-mono text-xs flex-shrink-0" style="color: #9d9890;">{{ conv.longestSilenceDays }}d silence</span>
              </div>
            </div>
          </section>

        </div>

        <div class="pb-20 pt-4">
          <button type="button" class="font-mono text-xs font-bold uppercase underline underline-offset-4 cursor-pointer" style="color: #555;" @click="report = null; errorMsg = null">
            ← Load different data
          </button>
        </div>

      </template>
    </main>
  </div>

  <!-- Heatmap tooltip — fixed to cursor, portal-style -->
  <Teleport to="body">
    <div
      v-if="hmTooltip"
      class="pointer-events-none fixed z-50 px-3 py-2 font-mono text-xs font-bold"
      style="background: #0b0b0b; border: 2px solid #c8f700; color: #f6f2e8; white-space: nowrap; transform: translate(12px, -50%);"
      :style="{ left: hmTooltip.x + 'px', top: hmTooltip.y + 'px' }"
    >
      <span style="color: #c8f700;">{{ fmtHeatmapDate(hmTooltip.date) }}</span><br>
      {{ hmTooltip.total.toLocaleString('en-US') }} messages
    </div>

    <!-- Day detail panel -->
    <Transition name="day-panel">
      <div
        v-if="selectedDay"
        class="fixed inset-y-0 right-0 z-50 flex flex-col"
        style="width: min(480px, 100vw); background: #0e0e0e; border-left: 2px solid #c8f700; box-shadow: -8px 0 32px rgba(0,0,0,0.6);"
      >
        <!-- Panel header -->
        <div class="flex items-center justify-between px-5 py-4 flex-shrink-0" style="border-bottom: 2px solid #1a1a1a;">
          <div>
            <div v-if="!selectedConvFolder" class="font-display uppercase text-base" style="color: #c8f700;">
              {{ selectedDayFmt }}
            </div>
            <div v-else class="flex items-center gap-3">
              <button type="button" class="font-mono text-xs uppercase cursor-pointer opacity-60 hover:opacity-100" style="color: #c8f700;" @click="selectedConvFolder = null; convMessages = []">
                ← {{ selectedDayFmt }}
              </button>
            </div>
            <div v-if="selectedConvFolder" class="font-display uppercase text-base mt-0.5" style="color: #f6f2e8;">
              {{ selectedConvName }}
            </div>
          </div>
          <button type="button" class="w-8 h-8 flex items-center justify-center cursor-pointer hover:opacity-70" style="color: #9d9890;" @click="closePanel">
            <UIcon name="i-lucide-x" class="w-5 h-5" />
          </button>
        </div>

        <!-- Conversation list -->
        <div v-if="!selectedConvFolder" class="flex-1 overflow-y-auto">
          <div v-if="selectedDayBreakdown.length === 0" class="px-5 py-8 font-mono text-sm" style="color: #555;">
            No conversation data for this day.
          </div>
          <button
            v-for="conv in selectedDayBreakdown" :key="conv.convFolder"
            type="button"
            class="w-full text-left px-5 py-4 cursor-pointer transition-colors hover:bg-white/5"
            style="border-bottom: 1px solid #1a1a1a;"
            @click="openConversation(conv.convFolder, conv.name)"
          >
            <div class="flex items-center justify-between gap-3 mb-1.5">
              <span class="font-display uppercase text-sm truncate" style="color: #f6f2e8;">{{ conv.name }}</span>
              <span class="font-mono text-xs flex-shrink-0" style="color: #c8f700;">{{ conv.totalMessages }} msgs</span>
            </div>
            <div class="flex gap-4 font-mono text-[11px]" style="color: #555;">
              <span>↑ {{ conv.sent }} sent</span>
              <span>↓ {{ conv.received }} recv</span>
              <span v-if="conv.reels > 0" style="color: #ff1f7a;">{{ conv.reels }} reels</span>
            </div>
            <!-- Mini bar showing sent/recv split -->
            <div class="mt-2 h-1 flex overflow-hidden rounded-sm" style="background: #1a1a1a;">
              <div class="h-full" style="background: #ff1f7a;" :style="{ width: `${Math.round((conv.sent / conv.totalMessages) * 100)}%` }" />
              <div class="h-full" style="background: #1b45f5;" :style="{ width: `${Math.round((conv.received / conv.totalMessages) * 100)}%` }" />
            </div>
          </button>
        </div>

        <!-- Messages list -->
        <div v-else class="flex-1 overflow-y-auto px-4 py-4 space-y-1">
          <div v-if="loadingMessages" class="font-mono text-sm py-8 text-center" style="color: #555;">Loading…</div>
          <div v-else-if="convMessages.length === 0" class="font-mono text-sm py-8 text-center" style="color: #555;">No messages found.</div>
          <template v-else>
            <div
              v-for="(msg, i) in convMessages" :key="i"
              class="flex gap-2 max-w-full"
              :class="msg.fromMe ? 'flex-row-reverse' : 'flex-row'"
            >
              <div
                class="max-w-[78%] px-3 py-2 rounded-sm font-mono text-xs leading-relaxed"
                :style="msg.fromMe
                  ? { background: '#ff1f7a', color: '#0b0b0b' }
                  : { background: '#1a1a1a', color: '#f6f2e8' }"
              >
                <!-- Reel -->
                <template v-if="msg.isReel">
                  <div class="flex items-center gap-1.5 font-bold uppercase text-[10px] mb-1" :style="{ color: msg.fromMe ? '#0b0b0b' : '#ff1f7a' }">
                    <UIcon name="i-lucide-film" class="w-3 h-3" /> Reel{{ msg.reelOwner ? ` by @${msg.reelOwner}` : '' }}
                  </div>
                  <a v-if="msg.reelLink" :href="msg.reelLink" target="_blank" rel="noopener" class="underline text-[10px] opacity-70 break-all" @click.stop>
                    {{ msg.reelLink.slice(0, 48) }}…
                  </a>
                </template>
                <!-- Photo -->
                <template v-else-if="msg.isPhoto">
                  <span class="font-bold uppercase text-[10px]" :style="{ color: msg.fromMe ? '#0b0b0b' : '#c8f700' }">📷 Photo</span>
                </template>
                <!-- Audio -->
                <template v-else-if="msg.isAudio">
                  <span class="font-bold uppercase text-[10px]" :style="{ color: msg.fromMe ? '#0b0b0b' : '#c8f700' }">🎤 Voice message</span>
                </template>
                <!-- Text -->
                <template v-else>
                  {{ msg.content }}
                </template>
                <!-- Timestamp -->
                <div class="mt-1 text-[9px] opacity-50 text-right">
                  {{ new Date(msg.ts * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) }}
                </div>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Transition>

    <!-- Backdrop -->
    <Transition name="backdrop">
      <div v-if="selectedDay" class="fixed inset-0 z-40 bg-black/40" @click="closePanel" />
    </Transition>
  </Teleport>
</template>
