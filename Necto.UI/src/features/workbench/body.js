export const isJson = (type) => /(?:\/|\+)json(?:;|$)/i.test(type)
export function bodyContent(operation, draft = {}) {
  const entries = Object.entries(operation.requestBody?.content ?? {})
  return (
    entries.find(([type]) => type === draft.mediaType) ??
    entries.find(([type]) => isJson(type)) ??
    entries[0]
  )
}
export function formFields(operation, mediaType) {
  const media = operation.requestBody?.content?.[mediaType]
  const schema = operation.resolve(media?.schema) ?? {}
  const properties = Object.assign(
    {},
    ...[schema, ...(schema.allOf ?? []).map(operation.resolve)].map(
      (part) => part?.properties ?? {}
    )
  )
  const required = new Set([
    ...(schema.required ?? []),
    ...(schema.allOf ?? []).flatMap(
      (part) => operation.resolve(part)?.required ?? []
    )
  ])
  return Object.entries(properties)
    .filter(([, value]) => !operation.resolve(value)?.readOnly)
    .map(([name, raw]) => {
      const value = operation.resolve(raw) ?? {},
        item = operation.resolve(value.items) ?? value
      const example =
        value.example ??
        value.examples?.[0] ??
        value.default ??
        (value.type === 'boolean' ? false : '')
      return {
        name,
        value:
          typeof example === 'object'
            ? JSON.stringify(example)
            : String(example),
        enabled: required.has(name) || example !== '',
        kind: item.format === 'binary' ? 'file' : 'text',
        required: required.has(name),
        multiple: value.type === 'array',
        files: []
      }
    })
}
export function payloadSnapshot(draft) {
  return {
    ...(draft.bodyVariants ? { bodyVariants: { ...draft.bodyVariants } } : {}),
    mediaType: draft.mediaType,
    extraHeaders: draft.extraHeaders ? { ...draft.extraHeaders } : undefined,
    extraQuery: draft.extraQuery?.map(row => [...row]),
    binaryAttachmentRequired: Boolean(
      draft.binaryFile || draft.binaryAttachmentRequired
    ),
    formFields: draft.formFields?.map(({ files, partHeaders, ...row }) => ({
      ...row,
      files: [],
      attachmentRequired: Boolean(files?.length || row.attachmentRequired)
    }))
  }
}
export function validatePayloadSnapshot(snapshot) {
  if (snapshot.bodyVariants !== undefined && (!snapshot.bodyVariants || Array.isArray(snapshot.bodyVariants) || typeof snapshot.bodyVariants !== 'object' || Object.keys(snapshot.bodyVariants).length > 1000 || Object.entries(snapshot.bodyVariants).some(([key,index]) => (key !== '' && !key.startsWith('/')) || key.length > 2048 || !Number.isInteger(index) || index < 0 || index > 1000))) throw new Error('Invalid body schema variants.')
  if (snapshot.extraHeaders !== undefined && (!snapshot.extraHeaders || Array.isArray(snapshot.extraHeaders) || typeof snapshot.extraHeaders !== 'object' || Object.keys(snapshot.extraHeaders).length > 100 || Object.values(snapshot.extraHeaders).some(value => typeof value !== 'string'))) throw new Error('Invalid imported headers.')
  if (snapshot.extraQuery !== undefined && (!Array.isArray(snapshot.extraQuery) || snapshot.extraQuery.length > 200 || snapshot.extraQuery.some(row => !Array.isArray(row) || row.length !== 2 || row.some(value => typeof value !== 'string')))) throw new Error('Invalid imported query inputs.')
  if (
    snapshot.mediaType !== undefined &&
    typeof snapshot.mediaType !== 'string'
  )
    throw new Error('Invalid body media type.')
  if (
    snapshot.formFields !== undefined &&
    (!Array.isArray(snapshot.formFields) ||
      snapshot.formFields.length > 200 ||
      snapshot.formFields.some(
        (row) =>
          typeof row.name !== 'string' ||
          typeof row.value !== 'string' ||
          !['file', 'text'].includes(row.kind) ||
          typeof row.enabled !== 'boolean'
      ))
  )
    throw new Error('Invalid saved form fields.')
}
function formValues(row) {
  if (row.kind === 'file') return row.files ?? []
  if (row.multiple) {
    try {
      const values = JSON.parse(row.value)
      if (Array.isArray(values))
        return values.map((value) =>
          typeof value === 'object' ? JSON.stringify(value) : String(value)
        )
    } catch {
      /* A single value is also accepted. */
    }
  }
  return [row.value]
}
function appendEncodedField(append, row, encoding) {
  const style = encoding.style ?? 'form'
  const explode = encoding.explode ?? style === 'form'
  let value = row.value
  try {
    const parsed = JSON.parse(value)
    if (parsed && typeof parsed === 'object') value = parsed
  } catch {
    // Plain form values are valid.
  }
  if (Array.isArray(value)) {
    if (explode) for (const item of value) append(row.name, String(item))
    else append(row.name, value.join(style === 'spaceDelimited' ? ' ' : style === 'pipeDelimited' ? '|' : ','))
  } else if (typeof value === 'object') {
    const entries = Object.entries(value)
    if (style === 'deepObject')
      for (const [key, item] of entries) append(`${row.name}[${key}]`, String(item))
    else if (explode)
      for (const [key, item] of entries) append(key, String(item))
    else append(row.name, entries.flat().join(','))
  } else append(row.name, value)
}

const multipartBoundaries = new WeakMap()

export function multipartHeaders(operation, mediaType, field) {
  if (mediaType !== 'multipart/form-data') return []
  const headers = operation.requestBody?.content?.[mediaType]?.encoding?.[field]?.headers
  return Object.entries(headers ?? {}).flatMap(([name, reference]) => {
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
        /^(content-type|content-disposition|content-length|transfer-encoding)$/i.test(name)) return []
    const header = operation.resolve(reference)
    if (!header) return []
    const schema = operation.resolve(header.schema)
    const fallback = header.example ?? schema?.default ?? schema?.example
    return [{ name, required: header.required === true, fallback: fallback == null ? '' : String(fallback) }]
  })
}

function multipartBoundary(draft) {
  let boundary = multipartBoundaries.get(draft)
  if (!boundary) {
    boundary = 'necto-' + globalThis.crypto.randomUUID()
    multipartBoundaries.set(draft, boundary)
  }
  return boundary
}

function serializeMultipart(form, draft, headersByField) {
  const boundary = multipartBoundary(draft)
  const quote = value => String(value).replace(/[\r\n"]/g, char => ({ '\r': '%0D', '\n': '%0A', '"': '%22' })[char])
  const parts = []
  for (const [name, value] of form) {
    let head = `--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"`
    if (value instanceof Blob) {
      if (value.name) head += `; filename="${quote(value.name)}"`
      head += `\r\nContent-Type: ${value.type || 'application/octet-stream'}`
    }
    for (const [key, entry] of headersByField.get(name) ?? []) head += `\r\n${key}: ${entry}`
    parts.push(head + '\r\n\r\n', value, '\r\n')
  }
  parts.push(`--${boundary}--\r\n`)
  return new Blob(parts, { type: `multipart/form-data; boundary=${boundary}` })
}

export function positionalMultipart(operation, type) {
  const media = operation.requestBody?.content?.[type]
  return /^multipart\//i.test(type ?? '') && media && (media.prefixEncoding || media.itemEncoding)
    ? media : undefined
}

function orderedMultipart(operation, draft, type, media) {
  let values
  try { values = JSON.parse(draft.body?.trim() || '[]') }
  catch { throw new Error('Enter a JSON array with one value per multipart position.') }
  if (!Array.isArray(values)) throw new Error('Enter a JSON array with one value per multipart position.')
  if (values.length > 200) throw new Error('Use at most 200 multipart positions.')
  const boundary = multipartBoundary(draft)
  const parts = []
  for (const [index, value] of values.entries()) {
    const encoding = media.prefixEncoding?.[index] ?? media.itemEncoding
    const contentType = encoding?.contentType ?? (value !== null && typeof value === 'object' ? 'application/json' : 'text/plain')
    if (!/^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?: *;[^\x00-\x1f\x7f,]+)?$/.test(contentType) ||
        /^multipart\//i.test(contentType)) throw new Error(`Part ${index + 1} needs a supported content type.`)
    let header = `--${boundary}\r\nContent-Type: ${contentType}`
    let disposition = false
    for (const [name, raw] of Object.entries(encoding?.headers ?? {})) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
          /^(content-type|content-length|transfer-encoding)$/i.test(name)) continue
      const definition = operation.resolve(raw)
      const schema = operation.resolve(definition?.schema ?? definition?.content?.['text/plain']?.schema)
      const supplied = definition?.example ?? schema?.default ?? schema?.example
      if (supplied == null) {
        if (definition?.required) throw new Error(`Part ${index + 1} requires a declared value for ${name}.`)
        continue
      }
      const text = String(supplied)
      if (/[\x00-\x1f\x7f]/.test(text)) throw new Error(`Part ${index + 1} has an invalid ${name} value.`)
      if (name.toLowerCase() === 'content-disposition') disposition = true
      header += `\r\n${name}: ${text}`
    }
    if (type === 'multipart/form-data' && !disposition)
      throw new Error(`Part ${index + 1} needs a declared Content-Disposition header.`)
    parts.push(header + '\r\n\r\n', isJson(contentType) ? JSON.stringify(value) : String(value ?? ''), '\r\n')
  }
  parts.push(`--${boundary}--\r\n`)
  return new Blob(parts, { type: `${type}; boundary=${boundary}` })
}

export function buildNonJsonBody(operation, draft, type) {
  const positional = positionalMultipart(operation, type)
  if (positional) return orderedMultipart(operation, draft, type, positional)
  if (
    type === 'multipart/form-data' ||
    type === 'application/x-www-form-urlencoded'
  ) {
    const rows = draft.formFields ?? formFields(operation, type)
    const result =
      type === 'multipart/form-data' ? new FormData() : new URLSearchParams()
    const reservedIndexes = new Set()
    const headersByField = new Map()
    let fieldIndex = 0
    for (const row of rows) {
      if (!row.enabled) {
        if (row.required) throw new Error(`${row.name} is required.`)
        continue
      }
      if (!row.name || /[\r\n]/.test(row.name))
        throw new Error('Enter a valid form field name.')
      const values = formValues(row)
      if (
        row.kind === 'file' &&
        (row.required || row.attachmentRequired) &&
        !values.length
      )
        throw new Error(
          `Choose a file for ${row.name}. Files are not retained in saved requests.`
        )
      if (row.kind !== 'file' && row.required && row.value === '')
        throw new Error(`${row.name} is required.`)
      if (type === 'application/x-www-form-urlencoded' && row.kind === 'file')
        throw new Error('File uploads require multipart/form-data.')
      const encoding = operation.requestBody?.content?.[type]?.encoding
      const fieldEncoding = encoding && Object.hasOwn(encoding, row.name) ? encoding[row.name] : undefined
      if (type === 'application/x-www-form-urlencoded' && fieldEncoding) {
        appendEncodedField((name, value) => {
          if (fieldEncoding.allowReserved === true) reservedIndexes.add(fieldIndex)
          result.append(name, value)
          fieldIndex++
        }, row, fieldEncoding)
        continue
      }
      const headers = multipartHeaders(operation, type, row.name).flatMap(({ name, required, fallback }) => {
        const supplied = row.partHeaders && Object.hasOwn(row.partHeaders, name) ? row.partHeaders[name] : fallback
        if (!supplied && required) throw new Error(`${row.name}: ${name} is required.`)
        if (!supplied) return []
        if (typeof supplied !== 'string' || /[\x00-\x1f\x7f]/.test(supplied))
          throw new Error(`${row.name}: invalid value for ${name}.`)
        return [[name, supplied]]
      })
      if (headers.length) headersByField.set(row.name, headers)
      const partType = type === 'multipart/form-data'
        ? fieldEncoding?.contentType
        : undefined
      for (const value of values) {
        if (partType && /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+(?: *;[^\r\n,]+)?$/.test(partType)) {
          const part = new Blob([value], { type: partType })
          result.append(row.name, part, value instanceof Blob ? value.name ?? 'upload.bin' : '')
        } else if (value instanceof Blob) {
          result.append(row.name, value, value.name ?? 'upload.bin')
        } else {
          result.append(row.name, String(value))
          fieldIndex++
        }
      }
    }
    if (headersByField.size) return serializeMultipart(result, draft, headersByField)
    if (reservedIndexes.size) {
      // Keep form separators and the plus sign escaped to preserve decoded values.
      return result.toString().split('&').map((field, index) => {
        if (!reservedIndexes.has(index)) return field
        const separator = field.indexOf('=')
        return field.slice(0, separator + 1) + field.slice(separator + 1).replace(
          /%(?:3A|2F|3F|23|5B|5D|40|21|24|27|28|29|2C)/g,
          (encoded) => String.fromCharCode(Number.parseInt(encoded.slice(1), 16))
        )
      }).join('&')
    }
    return result
  }
  if (
    type === 'application/octet-stream' ||
    operation.resolve(operation.requestBody?.content?.[type]?.schema)
      ?.format === 'binary'
  ) {
    if (
      !(draft.binaryFile instanceof Blob) &&
      !operation.requestBody?.required &&
      !draft.binaryAttachmentRequired
    )
      return undefined
    if (!(draft.binaryFile instanceof Blob))
      throw new Error('Choose a file to send as the request body.')
    return draft.binaryFile
  }
  return draft.body ?? ''
}
export function describeBody(body) {
  if (body instanceof FormData)
    return Object.fromEntries(
      [...body].map(([key, value]) => [
        key,
        value instanceof Blob
          ? `[file: ${value.name ?? 'upload.bin'}, ${value.size} bytes]`
          : value
      ])
    )
  if (body instanceof URLSearchParams) return Object.fromEntries(body)
  if (body instanceof Blob) return `[binary body: ${body.size} bytes]`
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}
