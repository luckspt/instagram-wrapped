<script setup lang="ts">
const open = defineModel<boolean>('open', { default: false })

const steps = [
  {
    title: 'Open Meta Accounts Center',
    detail: 'Instagram app → Menu (☰) → Accounts Center → Your information and permissions → Export your information.'
  },
  {
    title: 'Export to device',
    detail: 'Pick your Instagram account and choose "Export to device" so Meta generates a downloadable .zip archive.'
  },
  {
    title: 'Change Format to JSON',
    detail: 'Mandatory! Switch Format from HTML to JSON so the local worker can parse likes, comments, views, and DMs accurately.'
  },
  {
    title: 'Select Last Year or All Time',
    detail: 'Keep: Likes, Comments, Messages, Saved, Story interactions, Ads & topics, Followers & following, and Personal information.'
  },
  {
    title: 'Drop the .zip right onto this page',
    detail: 'Meta emails your download link in ~10–30 min. Our worker reads only the JSON files straight out of the .zip — heavy videos are skipped.'
  }
]
</script>

<template>
  <UModal
    v-model:open="open"
    title="HOW TO GET YOUR DATA"
    description="Takes 60 seconds to request. Parsed 100% locally in your browser."
    :ui="{
      content: 'sm:max-w-xl rounded-none poster-modal-lime',
      header: 'poster-modal-header',
      title: 'font-display uppercase tracking-tight text-xl poster-ink-light',
      description: 'font-mono text-xs poster-ink-muted',
      body: 'p-5 sm:p-6'
    }"
  >
    <template #body>
      <div class="space-y-3">
        <div
          v-for="(step, idx) in steps"
          :key="step.title"
          class="flex gap-4 items-start p-3.5"
          style="background: #161616; border: 2px solid #2c2c2c;"
        >
          <div
            class="w-8 h-8 shrink-0 flex items-center justify-center font-mono text-sm font-bold"
            style="background: #c8f700; color: #0b0b0b;"
          >
            {{ String(idx + 1).padStart(2, '0') }}
          </div>
          <div class="min-w-0">
            <h3 class="font-display uppercase text-sm sm:text-base text-white">
              {{ step.title }}
            </h3>
            <p
              class="text-xs sm:text-sm mt-1 leading-relaxed"
              style="color: #c8c4b8;"
            >
              {{ step.detail }}
            </p>
          </div>
        </div>

        <div
          class="p-4 text-xs leading-relaxed font-mono"
          style="background: #ffe600; color: #0b0b0b; border: 2px solid #0b0b0b;"
        >
          <strong>NOTE // META CAPS:</strong>
          Instagram limits <code>stories_viewed.json</code> (which stores Reels viewed!) to ~30 days and <code>videos_watched.json</code> to ~1–2 weeks. Likes, comment likes & DM Reel shares cover the full year.
        </div>

        <div class="flex justify-end pt-2">
          <button
            type="button"
            class="px-5 py-2.5 font-display uppercase text-sm font-bold poster-btn cursor-pointer"
            style="background: #c8f700; color: #0b0b0b;"
            @click="open = false"
          >
            Got it
          </button>
        </div>
      </div>
    </template>
  </UModal>
</template>
