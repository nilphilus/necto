<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import MarkdownText from './MarkdownText.vue'
const props = defineProps({ label: String, summary: String, description: String, context: String, triggerText: String, externalDocs: Object, apiInfo: Object })
const dialog = ref(null), trigger = ref(null), opened = ref(false), titleId = useId()
function webUrl(value) {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}
const documentationUrl = computed(() => webUrl(props.externalDocs?.url))
const termsUrl = computed(() => webUrl(props.apiInfo?.termsOfService))
const contactUrl = computed(() => webUrl(props.apiInfo?.contact?.url))
const licenseUrl = computed(() => webUrl(props.apiInfo?.license?.url))
function open() { opened.value = true; dialog.value.showModal() }
async function closed() { opened.value = false; await nextTick(); trigger.value?.focus() }
watch(() => [props.label, props.summary, props.description, documentationUrl.value], () => dialog.value?.close())
</script>
<template>
  <span v-if="summary || description || context || documentationUrl || apiInfo?.contact || apiInfo?.license || termsUrl" class="description-help">
    <button ref="trigger" class="secondary description-trigger" :class="{ 'text-trigger': triggerText }" type="button" :aria-label="label" :title="label" aria-haspopup="dialog" @click="open">{{ triggerText || 'ⓘ' }}</button>
    <Teleport to="body">
      <dialog ref="dialog" class="description-dialog" :aria-labelledby="titleId" @close="closed">
        <template v-if="opened">
          <header><h3 :id="titleId">{{ label }}</h3><button class="secondary" type="button" aria-label="Close description" @click="dialog.close()">Close</button></header>
          <p v-if="context" class="context">{{ context }}</p>
          <MarkdownText v-if="summary" :text="summary" />
          <MarkdownText v-if="description && description !== summary" :text="description" />
          <p v-if="documentationUrl">
            <a :href="documentationUrl" target="_blank" rel="noopener noreferrer">{{ externalDocs.description || 'External documentation' }}</a>
          </p>
          <dl v-if="apiInfo?.contact || apiInfo?.license || termsUrl" class="api-metadata">
            <template v-if="apiInfo?.contact">
              <dt>Contact</dt>
              <dd>
                <a v-if="contactUrl" :href="contactUrl" target="_blank" rel="noopener noreferrer">{{ apiInfo.contact.name || 'Contact page' }}</a>
                <span v-else-if="apiInfo.contact.name">{{ apiInfo.contact.name }}</span>
                <small v-if="apiInfo.contact.email">{{ apiInfo.contact.email }}</small>
              </dd>
            </template>
            <template v-if="apiInfo?.license">
              <dt>License</dt>
              <dd>
                <a v-if="licenseUrl" :href="licenseUrl" target="_blank" rel="noopener noreferrer">{{ apiInfo.license.name || 'License details' }}</a>
                <span v-else>{{ apiInfo.license.name }}</span>
                <small v-if="apiInfo.license.identifier !== apiInfo.license.name">{{ apiInfo.license.identifier }}</small>
              </dd>
            </template>
            <template v-if="termsUrl">
              <dt>Terms of service</dt>
              <dd><a :href="termsUrl" target="_blank" rel="noopener noreferrer">Read terms</a></dd>
            </template>
          </dl>
        </template>
      </dialog>
    </Teleport>
  </span>
</template>
<style scoped>
.description-help { display:inline-flex; vertical-align:middle; flex:none; }
.text-trigger { max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.description-trigger.text-trigger { border:0; padding:0; background:none; font:inherit; }
.description-trigger { padding:.12rem .35rem; font-size:.9rem; line-height:1.3; }
.description-dialog { width:min(42rem, calc(100vw - 2rem)); max-height:80dvh; overflow:auto; color:var(--text); background:var(--surface); border:1px solid var(--line); border-radius:.65rem; padding:1rem; }
.description-dialog::backdrop { background:#0005; }
header { display:flex; gap:.75rem; align-items:center; justify-content:space-between; margin-bottom:.8rem; }
.context {color:var(--muted);font-size:.8rem}
.api-metadata { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: .35rem .75rem; }
.api-metadata dd { margin: 0; overflow-wrap: anywhere; }
.api-metadata small { display: block; color: var(--muted); }
h3 { margin:0; font-size:1rem; }
</style>
