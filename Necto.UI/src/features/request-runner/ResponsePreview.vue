<script setup>
import { responseHeaderIssues } from './responseHeaderHints.js'
import { schemaIssues } from '../workbench/schema.js'
import { responseCallbacks } from './responseCallbacks.js'
import { expansionPlan } from './expansion.js'
import { responseCollection } from './responseCollection.js'
import { tablePreferenceKey } from '../workbench/previewPreferences.js'
import { computed, inject, nextTick, ref, markRaw, useId, watch, reactive } from 'vue'
import { responseFilename } from '../workbench/response.js'
import CollectionTable from '../workbench/CollectionTable.vue'
import { tableColumns } from '../workbench/collectionTable.js'
import PreviewPager from './PreviewPager.vue'
import { pageRange, TEXT_PAGE_SIZE } from './preview.js'
import { usePreviewHeight } from './usePreviewHeight.js'
import PayloadSearch from '../payload-search/PayloadSearch.vue'
import { valueAtPath, pathLabel } from '../payload-search/search.js'
import { appearanceKey } from '../appearance/useAppearance.js'
import PreviewIcon from './PreviewIcon.vue'
import JsonNode from './JsonNode.vue'
import XmlPreview from './XmlPreview.vue'
import { isXmlResponse } from './xmlDetection.js'
import { selectionLabel } from './selection.js'
const props = defineProps({
  result: { type: Object, required: true },
  selectors: { type: Array, default: () => [] },
  canSelect: Function,
  selectionNote: String,
  operation: Object,
  presentation: Object,
  defaultView: { type: String, default: 'auto' },
  pending: Boolean,
  stale: Boolean,
})
const emit = defineEmits(['select-object'])
const appearance = inject(appearanceKey, () => reactive({
  showPreviewCopy: true,
  showPreviewExpand: true,
  showPreviewFocus: true,
}), true)
const copiedPath = ref(null)
const copyStatus = ref('')
let copyAttempt = 0

async function copyValue(value, path) {
  const attempt = ++copyAttempt
  copiedPath.value = null
  copyStatus.value = ''
  try {
    await navigator.clipboard.writeText(typeof value === 'string' ? value : JSON.stringify(value))
    if (attempt !== copyAttempt) return
    copiedPath.value = JSON.stringify(path)
    copyStatus.value = 'Value copied'
  } catch {
    if (attempt !== copyAttempt) return
    copyStatus.value = 'Could not copy value'
  }
}
watch(() => props.result, () => {
  copyAttempt++
  copiedPath.value = null
  copyStatus.value = ''
})

const callbacks = computed(() => responseCallbacks(props.operation, props.result))
const contractHintsOpen = ref(false)
const responseContract = computed(() => {
  const operation = props.operation
  const result = props.result
  if (!operation || result.incomplete) return undefined
  const status = String(result.status)
  return operation.resolve(operation.responses?.[status] ??
    operation.responses?.[status[0] + 'XX'] ?? operation.responses?.default)
})
const responseSchema = computed(() => {
  const operation = props.operation
  const result = props.result
  const response = responseContract.value
  if (!response || result.json === undefined) return undefined
  const type = result.contentType?.split(';')[0].trim().toLowerCase()
  const media = operation.resolve(response?.content?.[type] ??
    response?.content?.[type?.split('/')[0] + '/*'] ?? response?.content?.['*/*'])
  return result.stream ? media?.itemSchema : media?.schema
})
const contractHints = computed(() => {
  if (!contractHintsOpen.value) return []
  const resolve = props.operation.resolve
  const body = responseSchema.value === undefined ? [] : schemaIssues(props.result.json, responseSchema.value, resolve)
  return [...responseHeaderIssues(responseContract.value, props.result.headers, resolve), ...body]
})
watch(() => props.result, () => { contractHintsOpen.value = false })
const responseTarget = computed(() => {
  try {
    const url = new URL(props.result.sentRequest.url)
    return url.host + url.pathname
  } catch {
    return 'Target not retained'
  }
})
const payloadFinder = ref(null)
async function searchWholeResponse(query) {
  await focusNode([])
  raw.value = false
  table.value = false
  await toggleSearch(true)
  await payloadFinder.value?.setQuery(query)
  finderPanel.value?.scrollIntoView({ block: 'nearest' })
}
defineExpose({ searchWholeResponse })
const searchOpen = ref(false)
const finderButton = ref(null)
const finderPanel = ref(null)
const searchId = useId()
function handleFind(event) {
  if (props.result.json === undefined) return
  event.preventDefault()
  event.stopPropagation()
  toggleSearch(true)
}
async function toggleSearch(open = !searchOpen.value) {
  searchOpen.value = open
  await nextTick()
  if (open) finderPanel.value?.querySelector('input[type="search"]')?.focus()
  else finderButton.value?.focus()
}
const table = ref(false)
const tableReturn = ref(null)
const tableValue = computed(() => tableReturn.value?.value ?? previewValue.value)
const tablePath = computed(() => tableReturn.value?.path ?? focusPath.value)
const tableAvailable = computed(() => tableColumns(tableValue.value).length > 0)
async function inspectRow(path) {
  tableReturn.value ??= { value: previewValue.value, path: focusPath.value }
  searchPath.value = path
  focusPath.value = path
  table.value = false
  raw.value = false
  navigation.value = null
  await nextTick()
  preview.value?.focus()
}
const raw = ref(false)
const streamEvents = computed(() => props.result.stream?.events ?? [])
const textPage = ref(1)
const navigation = ref(null)
const focusPath = ref([])
const searchPath = ref([])
const preview = ref(null)
const breadcrumbList = ref(null)
const scrollPositions = new Map()
const expandedNodes = new Map()
const breadcrumbs = computed(() => [
  { label: 'Response', path: [] },
  ...focusPath.value.map((part, index) => ({
    label: typeof part === 'number' ? `[${part}]` : part,
    path: focusPath.value.slice(0, index + 1),
  })),
])
async function focusNode(path) {
  if (preview.value && !table.value) scrollPositions.set(JSON.stringify(focusPath.value), preview.value.scrollTop)
  navigationId++
  navigation.value = null
  searchPath.value = path
  focusPath.value = path
  if (table.value && !tableAvailable.value) table.value = false
  await nextTick()
  if (!preview.value || table.value) return
  preview.value.scrollTop = scrollPositions.get(JSON.stringify(path)) ?? 0
  preview.value.focus({ preventScroll: true })
}
function resetTreeState() {
  expansionModes.clear()
  previewPages.clear()
  expandedNodes.clear()
  scrollPositions.clear()
}
const schedulePreviewHeight = usePreviewHeight()
watch([raw, table, textPage, focusPath], () => nextTick(schedulePreviewHeight))
const responsePanel = ref(null)
const fullscreen = ref(false)
const fullscreenError = ref('')
const fullscreenAvailable = document.fullscreenEnabled
const fullscreenLabel = computed(() => fullscreen.value ? 'Exit fullscreen' : 'Open fullscreen')

function syncFullscreen(event) {
  if (event.target !== responsePanel.value) return
  fullscreen.value = document.fullscreenElement === responsePanel.value
  schedulePreviewHeight()
}

async function toggleFullscreen() {
  fullscreenError.value = ''
  try {
    if (document.fullscreenElement === responsePanel.value) await document.exitFullscreen()
    else await responsePanel.value.requestFullscreen()
  } catch {
    fullscreenError.value = fullscreen.value ? 'Could not exit fullscreen.' : 'Could not open fullscreen.'
  }
}
watch(focusPath, () => {
  const list = breadcrumbList.value
  if (list) list.scrollLeft = list.scrollWidth
}, { flush: 'post' })
let navigationId = 0
const expansionModes = reactive(new Map()),
  previewPages = reactive(new Map())
let expansionRevision = 0
const previewState = { expanded: expandedNodes, pages: previewPages }
const collection = computed(() => responseCollection(props.operation, props.result))
const expansion = computed(() => ({
  commands: [...expansionModes.values()].flatMap((command) => {
    try {
      return [
        {
          ...command,
          ...(command.expanded
            ? expansionPlan(
                valueAtPath(props.result.json, command.path),
                command.path,
                previewPages
              )
            : { paths: new Set(), limited: false }),
        },
      ]
    } catch {
      return []
    }
  }),
}))
function toggleChildren({ path, expanded }) {
  for (const [key, command] of expansionModes)
    if (
      path.length <= command.path.length &&
      path.every((part, index) => part === command.path[index])
    )
      expansionModes.delete(key)
  expansionModes.set(JSON.stringify(path), {
    path: [...path],
    expanded,
    revision: ++expansionRevision,
  })
  nextTick(schedulePreviewHeight)
}
function previewPage({ path, page }) {
  previewPages.set(JSON.stringify(path), page)
}
const previewValue = computed(() => valueAtPath(props.result.json, focusPath.value))
const text = computed(() =>
  props.result.stream?.view?.selectedIndex !== undefined
    ? JSON.stringify(props.result.json, null, 2)
    : (props.result.rawText ?? props.result.text ?? '')
)
const xmlAvailable = computed(
  () =>
    text.value.length > 0 &&
    !props.result.incomplete &&
    !props.result.binary &&
    !props.result.stream &&
    props.result.json === undefined &&
    isXmlResponse(props.result.contentType, text.value)
)
const range = computed(() => pageRange(text.value.length, textPage.value, TEXT_PAGE_SIZE))
const visibleText = computed(() => text.value.slice(range.value.start, range.value.end))
watch(
  [() => props.result, () => props.defaultView],
  ([result, mode], [previous, previousMode]) => {
    if (mode === previousMode && result.stream?.view && result.stream.view === previous?.stream?.view) return
    resetTreeState()
    textPage.value = 1
    raw.value = mode === 'raw'
    table.value = Boolean(
      mode === 'auto' && props.presentation?.view === 'table' &&
        props.presentation.viewKey === tablePreferenceKey(props.operation, [], result.json)
    )
    tableReturn.value = null
    navigation.value = null
    focusPath.value = responseCollection(props.operation, result)?.path ?? []
    searchPath.value = focusPath.value
    navigationId++
  },
  { immediate: true }
)

async function reveal(match, scroll = true) {
  const id = ++navigationId
  navigation.value = match ? { ...match, id } : null
  if (!match) return
  if (scroll) {
    raw.value = false
    table.value = false
  }
  // Deep documents are shown at their containing object rather than mounting thousands of ancestors.
  if (!searchPath.value.length) focusPath.value = match.path.length > 32 ? match.path.slice(0, -1) : []
  await nextTick()
  await nextTick()
  if (!scroll || id !== navigationId) return
  const viewport = preview.value
  const element =
    viewport?.querySelector('[data-search-match="true"], [data-search-key="true"]') ??
    viewport?.querySelector('[data-search-target="true"]')
  if (!element) return

  // Keep the surrounding page and the Find controls in place.
  const bounds = viewport.getBoundingClientRect()
  const target = element.getBoundingClientRect()
  const top = viewport.scrollTop + target.top - bounds.top - (viewport.clientHeight - target.height) / 2
  const leftEdge = bounds.left + viewport.clientLeft
  const rightEdge = leftEdge + viewport.clientWidth
  const left = target.left < leftEdge || target.right > rightEdge
    ? viewport.scrollLeft + target.left - leftEdge : viewport.scrollLeft
  viewport.scrollTo({ top, left, behavior: 'instant' })
}
function selectPath(path, event) {
  if (path && props.canSelect && !props.canSelect(path)) return
  props.result.selectedPath = path
  if (props.result.stream?.view) props.result.stream.view.selectedPath = path
  if (path) emit('select-object', path, event)
}
function inspectEvent(event) {
  resetTreeState()
  props.result.stream.view.selectedIndex = event.index
  props.result.json =
    event.data && typeof event.data === 'object' ? markRaw(event.data) : event.data
  selectPath(undefined)
  raw.value = false
  table.value = false
  focusPath.value = []
  searchPath.value = []
  textPage.value = 1
  navigation.value = null
}
function backToStream() {
  resetTreeState()
  props.result.stream.view.selectedIndex = undefined
  props.result.json = undefined
  selectPath(undefined)
  raw.value = false
  table.value = false
  focusPath.value = []
  searchPath.value = []
  textPage.value = 1
}
function showTable() {
  if (tableReturn.value) fullResponse()
  else {
    table.value = true
    raw.value = false
  }
  if (props.presentation) {
    props.presentation.view = 'table'
    props.presentation.viewKey = tablePreferenceKey(
      props.operation,
      focusPath.value,
      previewValue.value
    )
  }
}
function showPreview() {
  raw.value = false
  table.value = false
  if (props.presentation) props.presentation.view = 'json'
}
function showRaw() {
  raw.value = true
  if (props.presentation) props.presentation.view = 'json'
}
function fullResponse() {
  const previous = tableReturn.value
  focusPath.value = previous?.path ?? []
  searchPath.value = focusPath.value
  table.value = Boolean(previous)
  raw.value = false
  tableReturn.value = null
  navigation.value = null
  navigationId++
}

function download() {
  const url = URL.createObjectURL(
    props.result.binary ??
      new Blob([props.result.rawText ?? props.result.text ?? text.value], {
        type: props.result.contentType || 'text/plain',
      })
  )
  const link = document.createElement('a')
  link.href = url
  link.download = responseFilename(props.result)
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function closeDetails(event) {
  const details = event.currentTarget
  details.open = false
  details.querySelector('summary').focus()
}
</script>

<template>
  <div ref="responsePanel" class="response-preview" @fullscreenchange="syncFullscreen"
    @keydown.ctrl.f="handleFind" @keydown.meta.f="handleFind">
    <div class="preview-toolbar" aria-label="Response tools">
      <h3>
        {{
          result.incomplete
            ? result.receiving
              ? 'Response in progress'
              : 'Incomplete response'
            : pending || stale
              ? 'Last response'
              : 'Response'
        }}
      </h3>
      <details
        v-if="operation"
        class="mobile-response-context"
        @keydown.esc.stop.prevent="closeDetails"
      >
        <summary :title="`${operation.method} ${operation.path} · ${responseTarget}`">
          <strong>{{ operation.method }} {{ operation.path }}</strong
          ><small>{{ responseTarget }}</small>
        </summary>
        <div>
          <strong
            >{{ pending || stale ? 'Last response' : 'Response' }} · {{ operation.method }}
            {{ operation.path }}</strong
          ><code>{{ responseTarget }}</code>
        </div>
      </details>
      <span
        class="status"
        :class="{ failed: !result.ok || (result.incomplete && !result.receiving) }"
        role="status"
        >{{ result.status }} {{ result.statusText }}</span
      >
      <span>{{ result.elapsed }} ms</span>
      <slot name="actions" />
      <template v-if="result.json !== undefined || xmlAvailable">
        <button type="button" :aria-pressed="!raw && !table" @click="showPreview">Preview</button>
        <button type="button" :aria-pressed="raw" @click="showRaw">Raw</button>
        <button
          v-if="tableAvailable"
          type="button"
          :aria-pressed="table && !raw"
          @click="showTable"
        >
          Table
        </button>
        <button
          v-if="result.json !== undefined"
          ref="finderButton"
          type="button"
          :aria-expanded="searchOpen"
          :aria-controls="searchId"
          title="Find in response (Ctrl or ⌘ + F while the preview is focused)"
          @click="toggleSearch()"
        >
          Find
        </button>
      </template>
      <details class="response-details" @keydown.esc.stop.prevent="closeDetails">
        <summary>Details</summary>
        <div class="response-details-content">
          <p>
            {{ result.contentType || 'Body' }} ·
            {{
              result.binary
                ? `${result.binary.size.toLocaleString()} bytes`
                : `${text.length.toLocaleString()} characters`
            }}
          </p>
          <button type="button" :disabled="result.incomplete" @click="download">
            Download response
          </button>
          <dl>
            <template v-for="(value, name) in result.headers" :key="name"
              ><dt>{{ name }}</dt>
              <dd>{{ value }}</dd></template
            >
          </dl>
          <details v-if="responseSchema !== undefined || responseContract?.headers" :open="contractHintsOpen"
            @toggle="contractHintsOpen = $event.currentTarget.open">
            <summary>{{ result.stream ? 'Event schema hints' : 'Response schema hints' }}</summary>
            <template v-if="contractHintsOpen">
              <ul v-if="contractHints.length"><li v-for="(issue, index) in contractHints" :key="index">{{ issue }}</li></ul>
              <p v-else>No issues found by the supported schema checks.</p>
            </template>
          </details>
          <details v-if="callbacks.length">
            <summary>OpenAPI callbacks</summary>
            <div v-for="callback in callbacks" :key="callback.name + callback.expression">
              <strong>{{ callback.name }}</strong>
              <p><code>{{ callback.address ?? callback.expression }}</code></p>
              <p v-if="!callback.address">Address could not be resolved from this request and response.</p>
              <ul>
                <li v-for="entry in callback.operations" :key="entry.method">
                  {{ entry.method }}<template v-if="entry.summary"> · {{ entry.summary }}</template>
                  <template v-if="entry.types.length"> · {{ entry.types.join(', ') }}</template>
                  <template v-if="entry.statuses.length"> · expected {{ entry.statuses.join(', ') }}</template>
                </li>
              </ul>
            </div>
          </details>
          <p v-if="result.json !== undefined">
            Preview pagination does not change the API response. Select a mapped object to fill
            related request fields.
          </p>
        </div>
      </details>
      <div v-if="result.json !== undefined && !raw" class="preview-icon-settings" role="group" aria-label="Response icons">
        <button type="button" aria-label="Show Copy value icons" :aria-pressed="appearance.showPreviewCopy"
          :title="appearance.showPreviewCopy ? 'Hide Copy value icons' : 'Show Copy value icons'"
          @click="appearance.showPreviewCopy = !appearance.showPreviewCopy">
          <PreviewIcon name="copy" />
        </button>
        <button v-if="!table" type="button" aria-label="Show Expand All Children icons" :aria-pressed="appearance.showPreviewExpand"
          :title="appearance.showPreviewExpand ? 'Hide Expand All Children icons' : 'Show Expand All Children icons'"
          @click="appearance.showPreviewExpand = !appearance.showPreviewExpand">
          <PreviewIcon name="expand" />
        </button>
        <button v-if="!table" type="button" aria-label="Show Focus icons" :aria-pressed="appearance.showPreviewFocus"
          :title="appearance.showPreviewFocus ? 'Hide Focus icons' : 'Show Focus icons'"
          @click="appearance.showPreviewFocus = !appearance.showPreviewFocus">
          <PreviewIcon name="focus" />
        </button>
      </div>
      <span class="copy-status" :class="{ 'copy-error': copyStatus && !copiedPath }" role="status">{{ copyStatus }}</span>
      <button v-if="fullscreenAvailable" type="button" class="fullscreen-button"
        :aria-label="fullscreenLabel" :title="fullscreen ? 'Exit fullscreen (Esc)' : fullscreenLabel"
        @click="toggleFullscreen">
        <PreviewIcon :name="fullscreen ? 'exit-fullscreen' : 'fullscreen'" />
        <span v-if="fullscreen">Exit fullscreen</span>
      </button>
    </div>
    <p v-if="fullscreenError" role="status">{{ fullscreenError }}</p>
    <div v-if="result.selectedPath" class="selection-toolbar">
      <span role="status" class="selection-label">{{ selectionNote || selectionLabel(operation, result) }}</span>
      <details class="selection-path">
        <summary>JSON path</summary>
        <code>{{ pathLabel(result.selectedPath) }}</code>
      </details>
      <button type="button" @click="selectPath(undefined)">Clear selection</button>
    </div>
    <div
      v-show="searchOpen"
      :id="searchId"
      ref="finderPanel"
      class="finder-panel"
      @keydown.esc.stop.prevent="toggleSearch(false)"
    >
      <PayloadSearch
        ref="payloadFinder"
        v-if="result.json !== undefined"
        :result="result"
        :search-path="searchPath"
        :selectors="selectors"
        :can-select="canSelect"
        @reveal="reveal"
        @select="selectPath"
      />
    </div>
    <nav v-if="focusPath.length && !raw" class="preview-toolbar focus-path" aria-label="Response focus">
      <button type="button" aria-label="Focus parent" title="Focus parent"
        @click="focusNode(focusPath.slice(0, -1))">←</button>
      <ol ref="breadcrumbList">
        <li v-for="(crumb, index) in breadcrumbs" :key="index">
          <span v-if="index" aria-hidden="true">›</span>
          <code v-if="index === breadcrumbs.length - 1" aria-current="location" :title="crumb.label">{{ crumb.label }}</code>
          <button v-else type="button" :title="crumb.label" @click="focusNode(crumb.path)">{{ crumb.label }}</button>
        </li>
      </ol>
      <button v-if="tableReturn" type="button" @click="fullResponse">Back to table</button>
      <span v-if="collection?.total != null">API total: {{ collection.total }}</span>
    </nav>
    <CollectionTable
      v-if="tableAvailable"
      v-show="table && !raw"
      :value="tableValue"
      :presentation="presentation"
      :path="tablePath"
      :operation="operation"
      :status="result.status"
      :content-type="result.contentType"
      :selectors="selectors"
        :can-select="canSelect"
      :selected="result.selectedPath"
      @select="selectPath"
      :show-copy="appearance.showPreviewCopy"
      :copied-path="copiedPath"
      @copy-value="copyValue"
      @inspect="inspectRow"
    />
    <div
      v-if="result.json !== undefined"
      v-show="!raw && !table"
      ref="preview"
      class="json-preview"
      tabindex="0"
      aria-label="JSON response preview"
    >
      <JsonNode :selection-note="selectionNote"
        :expansion="expansion"
        :preview-state="previewState"
        :show-copy="appearance.showPreviewCopy"
        :show-expand="appearance.showPreviewExpand"
        :show-focus="appearance.showPreviewFocus"
        :copied-path="copiedPath"
        :copy-value="copyValue"
        @focus="focusNode"
        @toggle-children="toggleChildren"
        @page="previewPage"
        :key="JSON.stringify(focusPath)"
        :value="previewValue"
        :path="focusPath"
        :root="true"
        :navigation="navigation"
        :selectors="selectors"
        :can-select="canSelect"
        :selected="result.selectedPath"
        @select="selectPath"
      />
    </div>
    <div v-if="result.stream?.view?.selectedIndex !== undefined" class="preview-toolbar">
      <strong>Event {{ result.stream.view.selectedIndex + 1 }}</strong
      ><button type="button" @click="backToStream">Back to stream</button>
    </div>
    <p v-if="result.incomplete" role="status">
      {{
        result.receiving
          ? result.progress?.phase === 'parsing'
            ? 'Parsing response…'
            : 'Receiving response…'
          : 'Reception stopped; response incomplete.'
      }}
      {{ (result.byteLength / 1024 / 1024).toFixed(1) }} MiB received.
      <template v-if="result.progress?.total"
        >Server reports {{ (result.progress.total / 1024 / 1024).toFixed(1) }} MiB (may differ after
        decompression).</template
      >
      Preview budget: {{ Math.round((result.progress?.limit || 0) / 1024 / 1024) }} MiB.
    </p>
    <p v-if="result.stream" role="status">
      {{ streamEvents.length }} events ·
      {{ result.stream.reason ? 'Interrupted' : result.stream.done ? 'Finished' : 'Receiving…'
      }}<template v-if="result.stream.limited">
        · Preview limit reached; connection closed.</template
      >
    </p>
    <details
      v-for="event in streamEvents"
      v-show="result.stream?.view?.selectedIndex === undefined"
      :key="event.index"
    >
      <summary>{{ event.index + 1 }} · {{ event.event }} {{ event.id }} {{ event.error }}</summary>
      <button type="button" :disabled="!!event.error" @click="inspectEvent(event)">
        Inspect event {{ event.index + 1 }}
      </button>
      <pre>{{ JSON.stringify(event.data, null, 2) }}</pre>
    </details>
    <XmlPreview v-if="xmlAvailable && !raw" :text="text" />
    <div
      v-if="
        (!result.stream || result.stream.view?.selectedIndex !== undefined) &&
        text &&
        (raw || (result.json === undefined && !xmlAvailable))
      "
      class="raw-preview"
    >
      <PreviewPager :range="range" label="Text characters" @change="textPage = $event" />
      <pre tabindex="0"><code>{{ visibleText }}</code></pre>
    </div>
    <p v-if="result.binary">
      Binary response · {{ result.binary?.size?.toLocaleString() }} bytes. Use Details to download
      the original file.
    </p>
    <ul v-if="result.assertions?.length">
      <li v-for="(check, index) in result.assertions" :key="index">
        {{ check.passed ? '✓' : '✗' }} {{ check.label }} · {{ check.actual }}
      </li>
    </ul>
    <p
      v-if="
        !text && result.json === undefined && !result.binary && !result.stream && !result.incomplete
      "
      class="muted empty"
    >
      Empty response body.
    </p>
  </div>
</template>

<style scoped>
.mobile-response-context {
  display: none;
  position: relative;
  min-width: 0;
}
.mobile-response-context summary {
  cursor: pointer;
  max-width: 11rem;
}
.mobile-response-context summary strong,
.mobile-response-context small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mobile-response-context small {
  font-size: 0.65rem;
}
.mobile-response-context > div {
  position: absolute;
  left: 0;
  top: 100%;
  width: min(18rem, 75vw);
  z-index: 6;
  padding: 0.6rem;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 0.4rem;
  overflow-wrap: anywhere;
}
.mobile-response-context code {
  display: block;
  white-space: normal;
  margin-top: 0.3rem;
}
@media (max-width: 720px) {
  .mobile-response-context {
    display: block;
  }
  .preview-toolbar:has(.mobile-response-context) > h3 {
    display: none;
  }
}

.focus-path ol {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  flex: 1 1 10rem;
  min-width: 0;
  margin: 0;
  padding: 0.15rem;
  overflow-x: auto;
  list-style: none;
  white-space: nowrap;
}
.focus-path li {
  display: flex;
  align-items: center;
  gap: 0.3rem;
}
.focus-path li code,
.focus-path li button {
  display: block;
  max-width: min(15rem, 60vw);
  overflow: hidden;
  text-overflow: ellipsis;
}
.preview-toolbar h3 {
  margin: 0;
  font-size: 0.85rem;
}
.status {
  padding: 0.15rem 0.35rem;
  border-radius: 0.3rem;
  background: #ddf3e8;
  color: #125f41;
}
.status.failed {
  background: #ffe3e2;
  color: #8f2225;
}
.response-details {
  position: relative;
  margin-left: auto;
}
.preview-icon-settings {
  display: inline-flex;
  gap: 0.2rem;
}
.preview-toolbar .preview-icon-settings button {
  display: grid;
  place-items: center;
  padding: 0.25rem;
  color: var(--muted);
}
.preview-toolbar .preview-icon-settings button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
}
.copy-status:not(.copy-error) {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
.copy-error {
  position: absolute;
  top: 100%;
  right: 0;
  padding: 0.25rem 0.4rem;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 0.3rem;
}
.response-details summary {
  cursor: pointer;
  padding: 0.25rem 0.4rem;
}
.response-details-content {
  position: absolute;
  right: 0;
  top: 100%;
  width: min(22rem, 75vw);
  padding: 0.6rem;
  z-index: 5;
  border: 1px solid var(--line);
  border-radius: 0.4rem;
  background: var(--surface);
  box-shadow: 0 6px 20px #20352c20;
  overflow-wrap: anywhere;
}
.response-details-content {
  max-height: min(60dvh, 32rem);
  overflow: auto;
}
.response-details-content dl {
  font-size: 0.75rem;
}
.response-details-content dd {
  margin: 0 0 0.5rem;
  white-space: pre-wrap;
}
.response-details-content dt {
  font-weight: 600;
}
.response-details-content p {
  margin: 0.2rem 0 0.5rem;
}
.selection-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
  margin-bottom: 0.35rem;
  font-size: 0.75rem;
}
.selection-toolbar button {
  padding: 0.2rem 0.4rem;
  border: 1px solid var(--line);
}
.preview-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
  align-items: center;
  margin-bottom: 0.5rem;
  font-size: 0.75rem;
  color: var(--muted);
}
.selection-label {
  color: var(--accent);
  font-weight: 600;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.selection-path {
  max-width: 100%;
}
.selection-path summary {
  cursor: pointer;
}
.preview-toolbar code {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.preview-toolbar button {
  padding: 0.25rem 0.4rem;
  border: 1px solid var(--line);
}
.preview-toolbar button[aria-pressed='true'] {
  background: var(--accent-soft);
  color: var(--accent);
}
.json-preview,
pre {
  overflow: auto;
  max-height: var(--preview-height, 32rem);
  margin: 0;
  padding: 0.8rem;
  border-radius: 0.45rem;
  background: #182420;
  color: #e7f3eb;
  font:
    0.85rem/1.65 ui-monospace,
    Consolas,
    monospace;
}
.json-preview {
  white-space: nowrap;
}
.raw-preview {
  background: #182420;
  border-radius: 0.45rem;
  padding: 0.4rem;
}
.finder-panel {
  position: sticky;
  top: 0;
  z-index: 4;
}
.response-preview > .preview-toolbar:first-child {
  position: sticky;
  top: 0;
  z-index: 3;
  background: var(--subtle);
  padding-block: 0.2rem;
}
.response-preview:fullscreen {
  box-sizing: border-box;
  padding: clamp(0.5rem, 2vw, 1rem);
  overflow: auto;
  background: var(--subtle);
}
.preview-toolbar .fullscreen-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.3rem;
  min-width: 1.65rem;
  min-height: 1.65rem;
}
</style>
