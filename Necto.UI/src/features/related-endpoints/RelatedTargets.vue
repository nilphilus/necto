<script setup>
import { computed, inject, ref, watch } from 'vue'
import { appearanceKey } from '../appearance/useAppearance.js'
import { responseTypes } from './responseTypes.js'
import RelatedTarget from './RelatedTarget.vue'
const props = defineProps({ targets: { type: Array, required: true }, sourcesFor: Function, canSend: { type: Function, required: true } })
defineEmits(['follow', 'edit-preset', 'search-response', 'open-source'])
const appearance = inject(appearanceKey, {})
const tag = ref('')
const type = ref('')
const entries = computed(() => props.targets.map(target => ({
  target,
  tags: target.operation.tags ?? [],
  types: responseTypes(target.operation),
})))
const optionsFor = key => [...new Set(entries.value.flatMap(entry => entry[key]))].sort((a, b) => a.localeCompare(b))
const tags = computed(() => optionsFor('tags'))
const types = computed(() => optionsFor('types'))
const showTag = computed(() => appearance.showNextRequestTagFilter !== false && tags.value.length > 0)
const showReturns = computed(() => appearance.showNextRequestReturnsFilter !== false && types.value.length > 0)
const visible = computed(() => entries.value.filter(entry =>
  (!showTag.value || !tag.value || entry.tags.includes(tag.value)) &&
  (!showReturns.value || !type.value || entry.types.includes(type.value))
))
watch([showTag, tags], ([show, options]) => {
  if (!show || !options.includes(tag.value)) tag.value = ''
})
watch([showReturns, types], ([show, options]) => {
  if (!show || !options.includes(type.value)) type.value = ''
})
</script>

<template>
  <section v-if="targets.length" class="related-targets" aria-label="Continue from this response">
    <div v-if="showTag || showReturns" class="response-filters">
      <label v-if="showTag">
        Tag
        <select v-model="tag">
          <option value="">All tags</option>
          <option v-for="name in tags" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
      <label v-if="showReturns">
        Returns
        <select v-model="type">
          <option value="">All types</option>
          <option v-for="name in types" :key="name" :value="name">{{ name }}</option>
        </select>
      </label>
    </div>
    <p v-if="!visible.length" class="empty-filter" role="status">No endpoints match these filters.</p>
    <ul>
      <RelatedTarget v-for="{ target } in visible" :key="target.key" :target="target" :can-send="canSend" :sources-for="sourcesFor" @open-source="$emit('open-source', $event)"
        @search-response="$emit('search-response', $event)" @follow="(operation, choices, send) => $emit('follow', operation, choices, send)" @edit-preset="$emit('edit-preset', $event)" />
    </ul>
  </section>
</template>

<style scoped>
.related-targets { padding: .75rem; border: 1px solid var(--line); border-radius: .65rem; background: var(--surface); }
.response-filters { display: flex; flex-wrap: wrap; gap: .45rem; }
.response-filters label { flex: 1 1 5.5rem; min-width: 0; display: grid; gap: .25rem; font-size: .8rem; }
.response-filters select { min-width: 0; width: 100%; }
.empty-filter { color: var(--muted); font-size: .8rem; }
ul { list-style: none; padding: 0; margin: 0; }
</style>
