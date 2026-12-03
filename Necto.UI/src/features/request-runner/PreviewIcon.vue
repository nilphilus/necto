<script setup>
defineProps({ name: { type: String, required: true } })
</script>

<template>
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <template v-if="name === 'copy'">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" />
      <path d="M10.5 3.5v-1h-8v8h1" />
    </template>
    <path v-else-if="name === 'copied'" d="m3 8 3 3 7-7" />
    <template v-else-if="name === 'focus'">
      <circle cx="8" cy="8" r="4" />
      <path d="M8 1.5v3 M8 11.5v3 M1.5 8h3 M11.5 8h3" />
    </template>
    <template v-else>
      <path d="M3 2v12 M3 4h3 M3 8h3 M3 12h3" />
      <path :d="name === 'collapse' ? 'M11 13V3 M8.5 5.5 11 3l2.5 2.5' : 'M11 3v10 M8.5 10.5 11 13l2.5-2.5'" />
    </template>
  </svg>
</template>
