<script setup lang="ts">
import { STORY_CATALOG } from '~/utils/igParser'
import type { WrappedReport } from '~/types/wrapped'

const open = defineModel<boolean>('open', { default: false })

defineProps<{
  report: WrappedReport
  currentIndex: number
}>()

const emit = defineEmits<{
  jump: [index: number]
}>()

function selectStory(idx: number) {
  emit('jump', idx)
  open.value = false
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="`${report.year} // ALL ${report.storyIds.length} STORIES`"
    :description="`Jump directly to any slide for @${report.username}`"
    :ui="{
      content: 'sm:max-w-2xl rounded-none poster-modal-red',
      header: 'poster-modal-header',
      title: 'font-display uppercase tracking-tight text-lg poster-ink-light',
      description: 'font-mono text-xs poster-ink-muted',
      body: 'p-5 sm:p-6'
    }"
  >
    <template #body>
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <button
          v-for="(id, idx) in report.storyIds"
          :key="id"
          type="button"
          class="p-3.5 text-left transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 cursor-pointer"
          :style="{
            background: STORY_CATALOG[id]?.gradient || '#161616',
            color: STORY_CATALOG[id]?.exportTheme.ink || '#ffffff',
            border: idx === currentIndex ? '3px solid #f6f2e8' : '2px solid #0b0b0b',
            boxShadow: idx === currentIndex ? '4px 4px 0 #c8f700' : '4px 4px 0 #000000'
          }"
          @click="selectStory(idx)"
        >
          <span class="font-mono text-[10px] font-bold tracking-[0.14em] uppercase opacity-80 block">
            {{ String(idx + 1).padStart(2, '0') }} · {{ STORY_CATALOG[id]?.shortLabel }}
          </span>
          <span class="font-display uppercase text-sm mt-2 block leading-[1.05]">
            {{ STORY_CATALOG[id]?.title }}
          </span>
        </button>
      </div>
    </template>
  </UModal>
</template>
