import { RE2JS } from 're2js'
import { jsonEqual } from './equality.js'
function patternMatches(pattern, value) {
  if (typeof pattern !== 'string' || pattern.length > 256 || value.length > 2048) return undefined
  try { return RE2JS.compile(pattern).test(value) }
  catch { return undefined }
}

export function matchingPropertySchemas(schema, name) {
  const matches = []
  for (const [pattern, child] of Object.entries(schema.patternProperties ?? {}).slice(0, 100)) {
    if (patternMatches(pattern, name)) matches.push(child)
  }
  return matches
}

export function schemaIssues(
  value,
  raw,
  resolve = (value) => value,
  path = '$',
  budget = { remaining: 5000 },
  depth = 0
) {
  if (--budget.remaining < 0 || depth > 32) return []
  const schema = resolve(raw)
  if (schema == null) return []
  const issues = [],
    add = (message) => {
      if (issues.length < 30) issues.push(`${path}: ${message}`)
    }
  if (schema === false) {
    add('value is disallowed by the schema')
    return issues
  }
  if (value === null && schema.nullable) return issues
  const type = Array.isArray(value)
    ? 'array'
    : value === null
      ? 'null'
      : typeof value
  const expected = Array.isArray(schema.type)
    ? schema.type
    : schema.type
      ? [schema.type]
      : []
  if (
    expected.length &&
    !expected.some(
      (item) => item === type || (item === 'integer' && Number.isInteger(value))
    )
  )
    add(`expected ${expected.join(' or ')}`)
  if (schema.enum && !schema.enum.some((item) => jsonEqual(item, value)))
    add('value is outside the enum')
  if (schema.const !== undefined && !jsonEqual(schema.const, value))
    add('does not match const')
  if (typeof value === 'number') {
    const min = typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum
      : schema.exclusiveMinimum === true ? schema.minimum : undefined
    const max = typeof schema.exclusiveMaximum === 'number' ? schema.exclusiveMaximum
      : schema.exclusiveMaximum === true ? schema.maximum : undefined
    if (min !== undefined && value <= min) add(`must be greater than ${min}`)
    else if (schema.minimum !== undefined && value < schema.minimum) add(`minimum ${schema.minimum}`)
    if (max !== undefined && value >= max) add(`must be less than ${max}`)
    else if (schema.maximum !== undefined && value > schema.maximum) add(`maximum ${schema.maximum}`)
    if (schema.multipleOf > 0) {
      const ratio = value / schema.multipleOf
      const tolerance = Math.min(1e-8, Number.EPSILON * Math.max(1, Math.abs(ratio)) * 4)
      if (Number.isFinite(ratio) && Math.abs(ratio - Math.round(ratio)) > tolerance)
        add(`must be a multiple of ${schema.multipleOf}`)
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined || schema.maxLength !== undefined) {
      let length = 0
      for (const _ of value) length++
      if (schema.minLength !== undefined && length < schema.minLength) add(`minimum length ${schema.minLength}`)
      if (schema.maxLength !== undefined && length > schema.maxLength) add(`maximum length ${schema.maxLength}`)
    }
    if (patternMatches(schema.pattern, value) === false) add('does not match the declared pattern')
  }
  if (type === 'object') {
    if (schema.propertyNames !== undefined)
      for (const name of Object.keys(value)) {
        if (budget.remaining <= 0) break
        if (schemaIssues(name, schema.propertyNames, resolve, path, budget, depth + 1).length)
          add(`property name ${JSON.stringify(name)} is not allowed`)
      }
    for (const name of schema.required ?? [])
      if (!Object.hasOwn(value, name)) add(`${name} is required`)
    for (const [name, required] of Object.entries(schema.dependentRequired ?? {})) {
      if (!Object.hasOwn(value, name) || !Array.isArray(required)) continue
      for (const dependency of required)
        if (!Object.hasOwn(value, dependency)) add(`${dependency} is required when ${name} is present`)
    }
    for (const [name, dependency] of Object.entries(schema.dependentSchemas ?? {}))
      if (Object.hasOwn(value, name) && budget.remaining > 0)
        issues.push(...schemaIssues(value, dependency, resolve, path, budget, depth + 1))
    if (schema.patternProperties || schema.additionalProperties !== undefined) {
      for (const [name, item] of Object.entries(value)) {
        const cost = Math.min(100, Object.keys(schema.patternProperties ?? {}).length) + 1
        if (budget.remaining < cost) break
        budget.remaining -= cost
        const patterns = matchingPropertySchemas(schema, name)
        const children = patterns.length || Object.hasOwn(schema.properties ?? {}, name)
          ? patterns : schema.additionalProperties === undefined ? [] : [schema.additionalProperties]
        for (const child of children)
          issues.push(...schemaIssues(item, child, resolve, `${path}.${name}`, budget, depth + 1))
      }
    }
    for (const [name, child] of Object.entries(schema.properties ?? {}))
      if (Object.hasOwn(value, name))
        issues.push(
          ...schemaIssues(
            value[name],
            child,
            resolve,
            `${path}.${name}`,
            budget,
            depth + 1
          )
        )
  }
  if (type === 'array') {
    if (schema.uniqueItems === true) {
      duplicate: for (let index = 1; index < value.length && budget.remaining > 0; index++)
        for (let previous = 0; previous < index && budget.remaining-- > 0; previous++)
          if (jsonEqual(value[index], value[previous])) {
            add(`items ${previous} and ${index} must be unique`)
            break duplicate
          }
    }
    if (schema.contains !== undefined) {
      let matches = 0
      let index = 0
      for (; index < value.length && budget.remaining > 0; index++)
        if (!schemaIssues(value[index], schema.contains, resolve, path, budget, depth + 1).length)
          matches++
      const minimum = schema.minContains ?? 1
      if (schema.maxContains !== undefined && matches > schema.maxContains)
        add(`at most ${schema.maxContains} items may match contains`)
      if (index === value.length && matches < minimum)
        add(`at least ${minimum} items must match contains`)
    }
    if (schema.minItems !== undefined && value.length < schema.minItems)
      add(`minimum ${schema.minItems} items`)
    if (schema.maxItems !== undefined && value.length > schema.maxItems)
      add(`maximum ${schema.maxItems} items`)
    const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : []
    if (prefix.length || schema.items !== undefined)
      for (let index = 0; index < value.length && budget.remaining > 0; index++) {
        const itemSchema = index < prefix.length ? prefix[index] : schema.items
        if (itemSchema !== undefined)
          issues.push(...schemaIssues(value[index], itemSchema, resolve, `${path}[${index}]`, budget, depth + 1))
      }
  }
  if (schema.if !== undefined) {
    const matches = schemaIssues(value, schema.if, resolve, path, budget, depth + 1).length === 0
    const branch = matches ? schema.then : schema.else
    if (branch !== undefined)
      issues.push(...schemaIssues(value, branch, resolve, path, budget, depth + 1))
  }
  for (const child of schema.allOf ?? [])
    issues.push(...schemaIssues(value, child, resolve, path, budget, depth + 1))
  for (const kind of ['oneOf', 'anyOf'])
    if (schema[kind]) {
      const matches = schema[kind].filter(
        (child) =>
          schemaIssues(value, child, resolve, path, budget, depth + 1)
            .length === 0
      ).length
      if (kind === 'oneOf' ? matches !== 1 : matches < 1)
        add(
          `${kind}: expected ${kind === 'oneOf' ? 'exactly one' : 'at least one'} matching variant`
        )
    }
  return issues.slice(0, 30)
}

export function composedChoices(raw, resolve) {
  const root = resolve(raw)
  if (!Array.isArray(root?.allOf)) return undefined
  const seen = new Set()
  const pending = [root]
  let allowed
  let type
  while (pending.length && seen.size < 1000) {
    const schema = resolve(pending.pop())
    if (!schema || seen.has(schema)) continue
    seen.add(schema)
    type ??= schema.type
    const choices = schema.const !== undefined ? [schema.const] : schema.enum
    if (Array.isArray(choices))
      allowed = allowed === undefined ? choices : allowed.filter(value => choices.some(choice => jsonEqual(value, choice)))
    if (Array.isArray(schema.allOf)) pending.push(...schema.allOf)
  }
  return { type, values: allowed?.filter(value => schemaIssues(value, root, resolve).length === 0) }
}
