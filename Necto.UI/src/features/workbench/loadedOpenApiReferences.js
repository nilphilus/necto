import { toRaw } from 'vue'
import { fragmentPath } from '../openapi-inspector/references.js'
import { valueAtPath } from '../payload-search/search.js'

export function loadedOpenApiResolvers(sources) {
  const owners = new WeakMap()
  const byUrl = new Map()
  for (const source of sources) {
    try {
      const url = new URL(source.url)
      url.hash = ''
      if (['http:', 'https:'].includes(url.protocol))
        byUrl.set(url.href, byUrl.has(url.href) ? null : source)
    } catch { /* Imported documents can have no URL. */ }
  }

  function remember(value, owner) {
    const pending = [value]
    while (pending.length) {
      const node = toRaw(pending.pop())
      if (!node || typeof node !== 'object' || owners.has(node)) continue
      owners.set(node, owner)
      for (const child of Object.values(node)) if (child && typeof child === 'object') pending.push(child)
    }
  }

  return sources.map(source => value => {
    const seen = new Set()
    let owner = owners.get(toRaw(value)) ?? source
    while (value?.$ref) {
      if (typeof value.$ref !== 'string' || seen.has(toRaw(value)) || seen.size >= 100) return undefined
      seen.add(toRaw(value))
      let fragment = value.$ref
      if (!fragment.startsWith('#')) {
        try {
          const url = new URL(fragment, owner.url)
          fragment = url.hash
          url.hash = ''
          owner = byUrl.get(url.href)
        } catch { return undefined }
      }
      const path = fragmentPath(fragment)
      if (!owner || !path?.length) return undefined
      value = valueAtPath(owner.document, path)
      if (owner !== source) remember(value, owner)
    }
    return value
  })
}
