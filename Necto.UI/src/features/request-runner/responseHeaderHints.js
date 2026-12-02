import { schemaIssues } from '../workbench/schema.js'
import { isJson } from '../workbench/body.js'

export function responseHeaderIssues(response, headers, resolve) {
  const values = new Map(Object.entries(headers ?? {}).map(([name, value]) => [name.toLowerCase(), value]))
  const issues = []
  for (const [name, raw] of Object.entries(response?.headers ?? {}).slice(0, 100)) {
    const header = resolve(raw)
    if (!header || name.toLowerCase() === 'content-type') continue
    const text = values.get(name.toLowerCase())
    if (text === undefined) {
      if (header.required) issues.push(`${name}: required header is missing or not exposed to the browser`)
      continue
    }
    const [mediaType, media] = Object.entries(header.content ?? {})[0] ?? []
    const schema = resolve(media?.schema ?? header.schema)
    if (schema === undefined || (mediaType && !isJson(mediaType))) continue
    let value = text
    if (mediaType || ['number', 'integer', 'boolean'].includes(schema?.type)) {
      try { value = JSON.parse(text) } catch { value = text }
    } else if (schema?.type === 'array') {
      value = text.split(',').map(part => part.trim())
      const items = resolve(schema.items)
      if (['number', 'integer', 'boolean'].includes(items?.type))
        value = value.map(part => { try { return JSON.parse(part) } catch { return part } })
    } else if (schema?.type === 'object') continue
    issues.push(...schemaIssues(value, schema, resolve, name).slice(0, 3))
    if (issues.length >= 30) break
  }
  return issues
}
