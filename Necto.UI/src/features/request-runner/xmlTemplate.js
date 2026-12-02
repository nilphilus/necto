import { schemaTemplate, TemplateLimitError, TEMPLATE_CHARACTER_LIMIT } from './schemaTemplate.js'

const xmlName = /^[\p{L}_][\p{L}\p{N}_.\-\p{M}]*$/u
const escape = value => String(value ?? '')
  .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

function schemaProperties(operation, schema, seen = new Set()) {
  if (!schema || seen.has(schema) || seen.size > 24) return {}
  const next = new Set(seen).add(schema)
  return Object.assign(Object.create(null), ...(schema.allOf ?? []).map(part =>
    schemaProperties(operation, operation.resolve(part), next)), schema.properties)
}

export function xmlTemplate(operation, raw, example = schemaTemplate(operation, raw)) {
  const pieces = ['<?xml version="1.0" encoding="UTF-8"?>']
  let length = pieces[0].length
  function append(text) {
    length += text.length + 1
    if (length > TEMPLATE_CHARACTER_LIMIT) throw new TemplateLimitError()
    pieces.push(text)
  }
  function render(value, reference, fallback, depth, root = false) {
    if (depth > 24) throw new TemplateLimitError()
    const schema = operation.resolve(reference) ?? {}
    const metadata = schema.xml ?? {}
    const localName = xmlName.test(metadata.name ?? '') ? metadata.name : xmlName.test(fallback) ? fallback : 'item'
    const prefix = xmlName.test(metadata.prefix ?? '') ? metadata.prefix : ''
    const name = prefix ? prefix + ':' + localName : localName
    const indent = '  '.repeat(depth)
    if (!root && (metadata.nodeType === 'text' || metadata.nodeType === 'cdata')) {
      if (value !== null && typeof value === 'object') return
      const text = String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
      append(metadata.nodeType === 'cdata' ? '<![CDATA[' + text.replaceAll(']]>', ']]]]><![CDATA[>') + ']]>' : escape(text))
      return
    }
    const namespaces = new Map()
    if (metadata.namespace) namespaces.set(prefix, metadata.namespace)
    const attributes = []
    const properties = schemaProperties(operation, schema)
    const children = []
    if (Array.isArray(value)) {
      if (!(metadata.nodeType === 'element' || metadata.wrapped) && !root) {
        for (const item of value) render(item, schema.items, localName, depth)
        return
      }
      for (const item of value) children.push([item, schema.items, 'item'])
    } else if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) {
        const child = properties[key]
        const xml = operation.resolve(child)?.xml
        if ((xml?.nodeType === 'attribute' || xml?.attribute) && (item === null || typeof item !== 'object')) {
          const attr = xmlName.test(xml.name ?? '') ? xml.name : key
          if (!xmlName.test(attr) || attr === 'xmlns') continue
          const attrPrefix = xmlName.test(xml.prefix ?? '') && xml.prefix !== 'xmlns' ? xml.prefix : ''
          if (attrPrefix && xml.namespace) namespaces.set(attrPrefix, xml.namespace)
          attributes.push(` ${attrPrefix ? attrPrefix + ':' : ''}${attr}="${escape(item)}"`)
        } else children.push([item, child, key])
      }
    }
    if (!root && metadata.nodeType === 'none') {
      for (const child of children) render(...child, depth)
      return
    }
    const declarations = [...namespaces].map(([key, url]) => ` xmlns${key ? ':' + key : ''}="${escape(url)}"`).join('')
    const opening = `${indent}<${name}${declarations}${attributes.join('')}>`
    if (children.length) {
      append(opening)
      for (const child of children) render(...child, depth + 1)
      append(`${indent}</${name}>`)
    } else append(`${opening}${typeof value === 'object' ? '' : escape(value)}</${name}>`)
  }
  render(example, raw, raw?.$ref?.split('/').at(-1) ?? 'request', 0, true)
  return pieces.join('\n')
}
