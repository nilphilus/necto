import { bodyContent, isJson } from '../workbench/body.js'
import { schemaIssues } from '../workbench/schema.js'
import { inferVariant, schemaView } from './bodySchema.js'

export function runtimeVariantIssues(operation, draft) {
  const media = bodyContent(operation, draft)
  if (!isJson(media?.[0] ?? '') || !media[1].schema) return []
  if (draft.assertions?.some(check => check.kind === 'status' && Number(check.expected) >= 400)) return []
  let value
  try { value = JSON.parse(draft.body) } catch { return [] }
  const issues = []
  let remaining = 2000
  function visit(raw, data, path, depth) {
    if (!raw || data === null || typeof data !== 'object' || depth > 24 || --remaining < 0 || issues.length >= 5) return
    const schema = operation.resolve(raw)
    const variants = schema?.oneOf ?? schema?.anyOf
    const discriminator = schema?.discriminator?.propertyName
    const selected = inferVariant(operation, raw, data)
    if (discriminator && variants?.length && Object.hasOwn(data, discriminator)) {
      const expected = schemaView(operation, raw, selected, data)
      const required = expected.required.filter(name => !operation.resolve(expected.properties[name])?.readOnly)
      issues.push(...schemaIssues(data, { ...expected, required }, operation.resolve, path).slice(0, 5))
      return
    }
    const view = schemaView(operation, raw, selected, data)
    if (Array.isArray(data)) {
      if (view.items) for (let index = 0; index < data.length && remaining > 0; index++)
        visit(view.items, data[index], `${path}[${index}]`, depth + 1)
    } else for (const [name, field] of Object.entries(view.properties))
      if (Object.hasOwn(data, name)) visit(field, data[name], `${path}.${name}`, depth + 1)
  }
  visit(media[1].schema, value, '$', 0)
  return issues
}
