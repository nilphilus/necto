<script setup>
import { computed, ref, watch } from 'vue'
import { responseTypes } from './responseTypes.js'
import RelatedTarget from './RelatedTarget.vue'
const props = defineProps({ targets: { type: Array, required: true }, sourcesFor: Function, canSend: { type: Function, required: true } })
defineEmits(['follow', 'edit-preset', 'search-response', 'open-source'])
const type = ref('')
const entries = computed(() => props.targets.map(target => ({ target, types: responseTypes(target.operation) })))
const types = computed(() => [...new Set(entries.value.flatMap(entry => entry.types))].sort((a, b) => a.localeCompare(b)))
const visible = computed(() => entries.value.filter(entry => !type.value || entry.types.includes(type.value)))
watch(types, options => { if (!options.includes(type.value)) type.value = '' })
</script>

<template>
  <section v-if="targets.length" class="related-targets" aria-label="Continue from this response">
    <label v-if="types.length" class="response-filter">
      Returns
      <select v-model="type">
        <option value="">All types</option>
        <option v-for="name in types" :key="name" :value="name">{{ name }}</option>
      </select>
    </label>
    <ul>
      <RelatedTarget v-for="{ target } in visible" :key="target.key" :target="target" :can-send="canSend" :sources-for="sourcesFor" @open-source="$emit('open-source', $event)"
        @search-response="$emit('search-response', $event)" @follow="(operation, choices, send) => $emit('follow', operation, choices, send)" @edit-preset="$emit('edit-preset', $event)" />
    </ul>
  </section>
</template>

<style scoped>
.related-targets { padding: .75rem; border: 1px solid var(--line); border-radius: .65rem; background: var(--surface); }
.response-filter { display: flex; align-items: center; gap: .45rem; font-size: .8rem; }
.response-filter select { min-width: 0; max-width: 100%; }
h4 { margin: 0 0 .45rem; color: var(--muted); font-size: .72rem; letter-spacing: .05em; text-transform: uppercase; }
ul { list-style: none; padding: 0; margin: 0; }
</style>
