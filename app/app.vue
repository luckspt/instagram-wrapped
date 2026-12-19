<script setup lang="ts">
const title = 'Reels Wrapped — Your Instagram Year in Chaos'
const description = 'A Spotify Wrapped-style recap for your Instagram data, built around Reels. 100% private — all processing runs locally in your browser via Web Worker.'

useHead({
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
    { name: 'theme-color', content: '#07050f' }
  ],
  link: [
    { rel: 'icon', href: '/favicon.ico' }
  ]
})

useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  twitterCard: 'summary_large_image'
})
</script>

<template>
  <UApp>
    <div
      class="min-h-screen w-full text-white"
      style="background: #07050f;"
    >
      <NuxtPage />
    </div>
  </UApp>
</template>
