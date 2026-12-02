<script setup>
import { computed, onScopeDispose, ref } from 'vue'
import { resolveReference } from '../workbench/openapiReference.js'
import { schemaIssues } from '../workbench/schema.js'

const props = defineProps({ endpoint: String, document: Object })
const session = ref(null)
const events = ref([])
const current = ref(0)
const pending = ref(false)
const error = ref('')
const declaration = ref('')
const controller = new AbortController()

const choices = computed(() => Object.entries(props.document.webhooks ?? {}).flatMap(([name, raw]) => {
  const item = resolveReference(props.document, raw)
  return ['post', 'put', 'patch', 'delete'].flatMap(method =>
    item?.[method] ? [{ name, method, operation: item[method] }] : [])
}))
const event = computed(() => events.value[current.value])
const hints = computed(() => {
  const choice = choices.value[Number(declaration.value)]
  if (!event.value || declaration.value === '' || !choice) return []
  if (event.value.method.toLowerCase() !== choice.method) return ['The received method differs from the declared method.']
  const resolve = value => resolveReference(props.document, value)
  const media = resolve(choice.operation.requestBody)?.content
  const schema = Object.entries(media ?? {}).find(([type]) => /(?:\/|\+)json(?:;|$)/i.test(type))?.[1]?.schema
  return schema === undefined ? [] : schemaIssues(event.value.body, schema, resolve)
})
async function request(start) {
  pending.value = true
  error.value = ''
  try {
    const url = new URL(props.endpoint, document.baseURI)
    if (url.origin !== location.origin) throw new Error('Webhook capture must be hosted with this workspace.')
    if (!start) url.pathname += '/' + encodeURIComponent(session.value.id)
    const result = await fetch(url, { method: start ? 'POST' : 'GET', redirect: 'error',
      credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
    if (!result.ok) throw new Error(`Webhook capture returned HTTP ${result.status}.`)
    const data = await result.json()
    if (start) {
      session.value = data
      events.value = []
      current.value = 0
    } else {
      events.value = data
      current.value = Math.max(0, data.length - 1)
    }
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause.message
  } finally { pending.value = false }
}
const receiveUrl = computed(() => session.value ? new URL(session.value.receivePath, document.baseURI).href : '')
const body = computed(() => event.value ? JSON.stringify(event.value.body, null, 2) : '')
onScopeDispose(() => controller.abort())
</script>

<template>
  <details class="webhook-capture">
    <summary>Capture a test webhook</summary>
    <button type="button" class="secondary" :disabled="pending" @click="request(true)">Start capture</button>
    <template v-if="session">
      <p>Send test JSON to the temporary URL. It expires at {{ new Date(session.expiresAt).toLocaleTimeString() }}.</p>
      <input :value="receiveUrl" readonly aria-label="Webhook capture URL" @focus="$event.target.select()" />
      <button type="button" class="secondary" :disabled="pending" @click="request(false)">Refresh events</button>
      <label v-if="choices.length">Check against
        <select v-model="declaration">
          <option value="">Choose webhook</option>
          <option v-for="(choice, index) in choices" :key="index" :value="String(index)">{{ choice.method.toUpperCase() }} · {{ choice.name }}</option>
        </select>
      </label>
      <label v-if="events.length">Received event
        <select v-model="current">
          <option v-for="(item, index) in events" :key="index" :value="index">{{ item.method }} · {{ new Date(item.receivedAt).toLocaleTimeString() }}</option>
        </select>
      </label>
      <ul v-if="hints.length"><li v-for="(issue, index) in hints" :key="index">{{ issue }}</li></ul>
      <pre v-if="event">{{ body.slice(0, 8000) }}</pre>
      <small v-if="body.length > 8000">Showing the first 8,000 characters.</small>
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
  </details>
</template>

<style scoped>
.webhook-capture { margin-bottom: .65rem; font-size: .8rem; }
.webhook-capture summary { cursor: pointer; margin-bottom: .35rem; }
.webhook-capture input { width: min(100%, 34rem); }
.webhook-capture label { display: flex; align-items: center; flex-wrap: wrap; gap: .35rem; margin-block: .35rem; }
.webhook-capture pre { max-height: 12rem; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
