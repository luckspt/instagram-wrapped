<script setup lang="ts">
import { createSampleReport } from '~/utils/sampleData'
import type { ParseProgress, WrappedReport } from '~/types/wrapped'

type UploadSource
  = | { type: 'zip', file: File }
    | { type: 'files', entries: Array<{ path: string, file: File }> }

const report = ref<WrappedReport | null>(null)
const isLoading = ref(false)
const isDragging = ref(false)
const errorMessage = ref<string | null>(null)
const instructionsOpen = ref(false)

const progress = ref<ParseProgress>({
  stage: 'STARTING',
  message: 'BOOTING...',
  progress: 0,
  processedFiles: 0,
  totalFiles: 0
})

const zipInputRef = ref<HTMLInputElement | null>(null)
const folderInputRef = ref<HTMLInputElement | null>(null)

let activeWorker: Worker | null = null
let lastSource: UploadSource | null = null

const TICKER_ITEMS = [
  'REELS DOMINANCE %',
  '2 AM SCROLL CLOCK',
  'DRAMA THREAD AWARD',
  'DM REELS ECONOMY',
  'SECRET OBSESSION',
  'AD RESISTANCE SCORE',
  'EMOJI FORENSICS',
  'MARATHON BINGES',
  'ALGORITHM DNA',
  'DOUBLE-TAP RATIO',
  'PEAK DAMAGE DAY',
  'EMOJI PONG SCORE'
]

function stopWorker() {
  if (activeWorker) {
    activeWorker.terminate()
    activeWorker = null
  }
}

function runWorker(source: UploadSource, targetYear?: number) {
  stopWorker()
  lastSource = source
  errorMessage.value = null
  isLoading.value = true
  progress.value = {
    stage: 'INDEXING',
    message: 'PEEKING INSIDE YOUR EXPORT…',
    progress: 2,
    processedFiles: 0,
    totalFiles: 0
  }

  const startedAt = Date.now()
  const worker = new Worker(new URL('../workers/wrapped.worker.ts', import.meta.url), { type: 'module' })
  activeWorker = worker

  worker.onmessage = (event: MessageEvent<{ type: 'progress', payload: ParseProgress } | { type: 'done', payload: WrappedReport } | { type: 'error', message: string }>) => {
    const msg = event.data
    if (msg.type === 'progress') {
      progress.value = { ...msg.payload, message: msg.payload.message.toUpperCase() }
    } else if (msg.type === 'done') {
      progress.value = { ...progress.value, progress: 100, stage: 'READY' }
      const wait = Math.max(0, 700 - (Date.now() - startedAt))
      setTimeout(() => {
        if (activeWorker !== worker) return
        report.value = msg.payload
        isLoading.value = false
        stopWorker()
      }, wait)
    } else if (msg.type === 'error') {
      errorMessage.value = msg.message
      isLoading.value = false
      stopWorker()
    }
  }

  worker.onerror = (err) => {
    errorMessage.value = err.message || 'Worker failed while processing your files.'
    isLoading.value = false
    stopWorker()
  }

  if (source.type === 'zip') {
    worker.postMessage({ type: 'zip', file: source.file, targetYear })
  } else {
    worker.postMessage({ type: 'files', entries: source.entries, targetYear })
  }
}

function handleZipSelect(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) runWorker({ type: 'zip', file })
  input.value = ''
}

function handleFolderSelect(event: Event) {
  const input = event.target as HTMLInputElement
  const files = input.files
  if (files && files.length > 0) {
    const entries = Array.from(files).map(file => ({
      path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      file
    }))
    runWorker({ type: 'files', entries })
  }
  input.value = ''
}

async function traverseEntry(entry: FileSystemEntry, prefix = ''): Promise<Array<{ path: string, file: File }>> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry
    return new Promise((resolve) => {
      fileEntry.file(
        file => resolve([{ path: `${prefix}${file.name}`, file }]),
        () => resolve([])
      )
    })
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry
    const reader = dirEntry.createReader()
    const collected: Array<{ path: string, file: File }> = []
    const readAll = async (): Promise<void> => {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => {
        reader.readEntries(entries => resolve(entries), () => resolve([]))
      })
      if (batch.length === 0) return
      for (const child of batch) {
        if (!child.name.toLowerCase().endsWith('.json') && child.isFile) continue
        const items = await traverseEntry(child, `${prefix}${entry.name}/`)
        collected.push(...items)
      }
      await readAll()
    }
    await readAll()
    return collected
  }
  return []
}

async function handleDrop(event: DragEvent) {
  event.preventDefault()
  isDragging.value = false
  errorMessage.value = null

  const dt = event.dataTransfer
  if (!dt) return

  if (dt.files.length === 1 && dt.files[0]?.name.toLowerCase().endsWith('.zip')) {
    runWorker({ type: 'zip', file: dt.files[0] })
    return
  }

  const items = Array.from(dt.items || [])
  const fsEntries = items
    .map(item => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry))

  if (fsEntries.length > 0) {
    isLoading.value = true
    progress.value = { stage: 'SCANNING', message: 'INDEXING DROPPED FILES…', progress: 3, processedFiles: 0, totalFiles: 0 }
    const collected: Array<{ path: string, file: File }> = []
    for (const entry of fsEntries) {
      const res = await traverseEntry(entry, '')
      collected.push(...res)
    }
    if (collected.length === 0) {
      isLoading.value = false
      errorMessage.value = 'No JSON files found. Drop your Instagram export .zip or unzipped folder.'
      return
    }
    runWorker({ type: 'files', entries: collected })
    return
  }

  if (dt.files.length > 0) {
    const entries = Array.from(dt.files).map(file => ({ path: file.name, file }))
    runWorker({ type: 'files', entries })
  }
}

function loadSample() {
  errorMessage.value = null
  report.value = createSampleReport()
}

function resetApp() {
  stopWorker()
  report.value = null
  isLoading.value = false
  errorMessage.value = null
}

function switchYear(year: number) {
  if (lastSource) runWorker(lastSource, year)
}

onBeforeUnmount(() => stopWorker())
</script>

<template>
  <div
    class="relative min-h-screen w-full overflow-x-hidden flex flex-col"
    style="background: #0b0b0b;"
  >
    <WrappedLoading
      v-if="isLoading"
      :progress="progress"
    />

    <WrappedPlayer
      v-else-if="report"
      :report="report"
      @reset="resetApp"
      @switch-year="switchYear"
    />

    <template v-else>
      <!-- Live Kinetic Geometric Canvas Stage -->
      <MotionStage scene="landing" />

      <!-- Top Bar -->
      <header
        class="relative z-20 w-full max-w-6xl mx-auto px-5 sm:px-8 py-5 flex items-center justify-between gap-3"
        style="border-bottom: 2px solid rgba(246,242,232,0.14);"
      >
        <div class="flex items-center gap-3">
          <div
            class="w-9 h-9 flex items-center justify-center font-display text-sm font-black"
            style="background: #c8f700; color: #0b0b0b; border: 2px solid #0b0b0b;"
          >
            RW
          </div>
          <span class="font-display uppercase text-base sm:text-lg tracking-tight text-white">
            Reels Wrapped
          </span>
        </div>

        <div class="flex items-center gap-2.5">
          <span
            class="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider"
            style="background: #0b0b0b; color: #c8f700; border: 2px solid #c8f700;"
          >
            <UIcon
              name="i-lucide-shield-check"
              class="w-3.5 h-3.5"
            />
            No data leaves the browser
          </span>

          <a
            href="https://github.com/luckspt/instagram-wrapped"
            target="_blank"
            rel="noopener"
            class="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider poster-btn"
            style="background: #f6f2e8; color: #0b0b0b;"
            aria-label="View source on GitHub"
          >
            <UIcon
              name="i-simple-icons-github"
              class="w-3.5 h-3.5"
            />
            GitHub
          </a>

          <NuxtLink
            to="/insights"
            class="inline-flex items-center gap-1.5 px-3.5 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider poster-btn"
            style="background: #c8f700; color: #0b0b0b;"
          >
            <UIcon name="i-lucide-bar-chart-2" class="w-3.5 h-3.5" />
            All-Time Insights
          </NuxtLink>
        </div>
      </header>

      <!-- Hero Grid -->
      <main class="relative z-10 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-8 lg:py-14 grid lg:grid-cols-[minmax(0,1.2fr)_370px] gap-10 lg:gap-14 items-center">
        <!-- Left Copy + Brutalist-Clean Upload Panel -->
        <div class="min-w-0">
          <h1 class="k-slam font-display uppercase text-5xl sm:text-7xl lg:text-[78px] leading-[0.88] text-white">
            YOUR IG<br>
            <span style="color: #c8f700;">REELS</span><br>
            EXPOSED.
          </h1>

          <p
            class="k-slam k-d2 mt-5 text-base sm:text-lg max-w-lg leading-snug font-medium"
            style="color: #dcd7cb;"
          >
            A Spotify Wrapped-style recap built strictly from your downloaded Instagram JSON. Scroll clock, drama threads, DM dealers & zero uploads.
          </p>

          <!-- Upload Drop Box -->
          <div
            class="k-slam k-d3 mt-7 p-5 sm:p-6 transition-transform duration-150"
            :style="isDragging
              ? { background: '#c8f700', color: '#0b0b0b', border: '3px solid #0b0b0b', boxShadow: '10px 10px 0 #ff3b1f', transform: 'translate(-2px, -2px)' }
              : { background: '#f6f2e8', color: '#0b0b0b', border: '3px solid #0b0b0b', boxShadow: '10px 10px 0 #ff3b1f' }"
            @dragenter.prevent="isDragging = true"
            @dragover.prevent="isDragging = true"
            @dragleave.prevent="isDragging = false"
            @drop="handleDrop"
          >
            <input
              ref="zipInputRef"
              type="file"
              accept=".zip,application/zip"
              class="hidden"
              @change="handleZipSelect"
            >
            <input
              ref="folderInputRef"
              type="file"
              webkitdirectory
              directory
              multiple
              class="hidden"
              @change="handleFolderSelect"
            >

            <div class="flex items-start justify-between gap-4">
              <div>
                <p
                  class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
                  style="color: #ff3b1f;"
                >
                  STEP 01 // FEED THE MACHINE
                </p>
                <p class="font-display uppercase text-xl sm:text-2xl leading-tight mt-1">
                  {{ isDragging ? 'DROP IT RIGHT NOW!' : 'Drop your Instagram .zip or folder' }}
                </p>
              </div>
              <div
                class="hidden sm:flex w-11 h-11 shrink-0 items-center justify-center"
                style="background: #0b0b0b; color: #c8f700;"
              >
                <UIcon
                  name="i-lucide-upload"
                  class="w-5 h-5"
                />
              </div>
            </div>

            <div class="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                class="inline-flex items-center gap-2 px-5 py-2.5 font-display uppercase text-sm poster-btn cursor-pointer"
                style="background: #c8f700; color: #0b0b0b;"
                @click="zipInputRef?.click()"
              >
                <UIcon
                  name="i-lucide-file-archive"
                  class="w-4 h-4"
                />
                Choose .zip
              </button>

              <button
                type="button"
                class="inline-flex items-center gap-2 px-4 py-2.5 font-display uppercase text-sm poster-btn cursor-pointer"
                style="background: #ffffff; color: #0b0b0b;"
                @click="folderInputRef?.click()"
              >
                <UIcon
                  name="i-lucide-folder-open"
                  class="w-4 h-4"
                />
                Folder
              </button>

              <button
                type="button"
                class="inline-flex items-center gap-1.5 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider poster-btn cursor-pointer"
                style="background: #0b0b0b; color: #f6f2e8;"
                @click="loadSample"
              >
                <UIcon
                  name="i-lucide-play"
                  class="w-3.5 h-3.5"
                />
                Demo Mode
              </button>

              <NuxtLink
                to="/insights"
                class="inline-flex items-center gap-1.5 px-4 py-2.5 font-mono text-xs font-bold uppercase tracking-wider poster-btn cursor-pointer"
                style="background: #c8f700; color: #0b0b0b;"
              >
                <UIcon
                  name="i-lucide-bar-chart-2"
                  class="w-3.5 h-3.5"
                />
                All-Time Insights
              </NuxtLink>
            </div>

            <p
              v-if="errorMessage"
              class="mt-4 px-3.5 py-2.5 font-mono text-xs font-bold"
              style="background: #ff3b1f; color: #ffffff; border: 2px solid #0b0b0b;"
            >
              ERROR: {{ errorMessage }}
            </p>
          </div>

          <!-- Secondary Links -->
          <div class="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider underline underline-offset-4 cursor-pointer"
              style="color: #ffe600;"
              @click="instructionsOpen = true"
            >
              <UIcon
                name="i-lucide-help-circle"
                class="w-4 h-4"
              />
              How to download your Instagram data
            </button>

            <span
              class="inline-flex sm:hidden items-center gap-1.5 font-mono text-[11px] uppercase"
              style="color: #c8f700;"
            >
              <UIcon
                name="i-lucide-shield-check"
                class="w-3.5 h-3.5"
              />
              No data leaves the browser
            </span>
          </div>
        </div>

        <!-- Right Stacked Flat Poster Cards (no glass, no blur!) -->
        <div class="hidden lg:flex items-center justify-center relative min-h-[460px]">
          <!-- Back Cobalt Card -->
          <div
            class="absolute w-[276px] h-[420px] -rotate-6 -translate-x-8 translate-y-6 p-5 flex flex-col justify-between"
            style="background: #1b45f5; border: 3px solid #0b0b0b; box-shadow: 8px 8px 0 #0b0b0b;"
          >
            <span
              class="font-mono text-[10px] font-bold uppercase tracking-[0.16em]"
              style="color: #ffe600;"
            >FIG. 02 // RECEIPT</span>
            <p class="font-display uppercase text-3xl text-white leading-none">
              29,430<br>COMMENTS<br>LIKED
            </p>
          </div>

          <!-- Front Acid-Lime Poster Card -->
          <div
            class="relative w-[290px] h-[450px] rotate-2 p-5 flex flex-col justify-between k-wobble"
            style="background: #c8f700; color: #0b0b0b; border: 3px solid #0b0b0b; box-shadow: 10px 10px 0 #0b0b0b;"
          >
            <div>
              <div
                class="flex items-center justify-between font-mono text-[10px] font-bold uppercase pb-3"
                style="border-bottom: 2px solid #0b0b0b;"
              >
                <span>FIG. 01 // RECAP</span>
                <span>2026</span>
              </div>

              <div class="mt-5">
                <p class="font-display text-7xl font-black leading-[0.84]">
                  77%
                </p>
                <p class="font-display uppercase text-2xl leading-[0.95] mt-2">
                  OF YOUR<br>LIKES WERE<br>REELS.
                </p>
              </div>

              <!-- Geometric miniature bar chart -->
              <div
                class="mt-6 flex items-end gap-1.5 h-16 px-2 py-2"
                style="background: #0b0b0b;"
              >
                <div
                  class="w-full h-[35%]"
                  style="background: #f6f2e8;"
                />
                <div
                  class="w-full h-[55%]"
                  style="background: #f6f2e8;"
                />
                <div
                  class="w-full h-[45%]"
                  style="background: #f6f2e8;"
                />
                <div
                  class="w-full h-[80%]"
                  style="background: #ff3b1f;"
                />
                <div
                  class="w-full h-[65%]"
                  style="background: #f6f2e8;"
                />
                <div
                  class="w-full h-full"
                  style="background: #c8f700;"
                />
              </div>
            </div>

            <div
              class="flex items-center justify-between font-mono text-[11px] font-bold uppercase pt-3"
              style="border-top: 2px solid #0b0b0b;"
            >
              <span>THE REEL DEALER</span>
            </div>
          </div>

          <!-- Corner Sticker Badge -->
          <div
            class="absolute -top-2 right-2 px-3 py-1.5 font-mono text-[11px] font-bold uppercase -rotate-6"
            style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b; box-shadow: 4px 4px 0 #0b0b0b;"
          >
            9:16 EXPORT
          </div>
        </div>
      </main>

      <!-- Footer -->
      <footer
        class="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-wider"
        style="background: #0b0b0b; color: #a9a499;"
      >
        <p class="flex items-center gap-1.5">
          <UIcon
            name="i-lucide-lock"
            class="w-3.5 h-3.5"
            style="color: #c8f700;"
          />
          No data leaves the browser
        </p>
        <p>
          Source:
          <a
            href="https://github.com/luckspt/instagram-wrapped"
            target="_blank"
            rel="noopener"
            class="underline underline-offset-4 text-white hover:opacity-80"
          >
            github.com
          </a>
        </p>
      </footer>
    </template>

    <InstructionsModal v-model:open="instructionsOpen" />
  </div>
</template>
