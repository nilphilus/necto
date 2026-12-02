import { pointerPath } from './assertions.js'
import { fragmentPath } from '../openapi-inspector/references.js'

function operationReference(reference, operation) {
  if (typeof reference !== 'string') return undefined
  if (reference.startsWith('#')) return { path: fragmentPath(reference), apiId: operation.apiId }
  try {
    const url = new URL(reference, operation.documentUrl)
    const path = fragmentPath(url.hash)
    url.hash = ''
    return { path, documentUrl: url.href }
  } catch { return undefined }
}
function linkServer(server, operation) {
  if (typeof server?.url !== 'string') return undefined
  try {
    const expanded = server.url.replace(/\{([^{}]+)\}/g, (_, name) => {
      const value = server.variables?.[name]?.default
      if (typeof value !== 'string') throw new Error('Missing server variable')
      return value
    })
    const url = new URL(expanded, operation.documentUrl)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return undefined
    return { url: url.href }
  } catch { return undefined }
}

export function openApiMappingLinks(operations) {
  const links = []
  for (const from of operations)
    for (const [status, raw] of Object.entries(from.responses ?? {})) {
      const response = from.resolve(raw)
      for (const [linkName, rawLink] of Object.entries(response?.links ?? {})) {
        const link = from.resolve(rawLink)
        if (!link || Boolean(link.operationId) === Boolean(link.operationRef)) continue
        const reference = operationReference(link.operationRef, from)
        const matches = operations.filter(operation => {
          if (link.operationId) return operation.apiId === from.apiId && operation.id === link.operationId
          if (!reference?.path || ![3, 4].includes(reference.path.length) || reference.path[0] !== 'paths') return false
          const sameDocument = reference.documentUrl
            ? reference.documentUrl === operation.documentUrl
            : reference.apiId === operation.apiId
          const matchesMethod = reference.path.length === 3
            ? reference.path[2] === operation.method.toLowerCase()
            : reference.path[2] === 'additionalOperations' && reference.path[3] === operation.method
          return sameDocument && reference.path[1] === operation.path && matchesMethod
        })
        if (matches.length !== 1) continue
        const to = matches[0]
        const server = link.server === undefined ? undefined : linkServer(link.server, from)
        if (link.server !== undefined && !server) continue
        const entries = [
          ...Object.entries(link.parameters ?? {}).map(([name, value]) => ({
            name,
            value,
            location: 'parameter'
          })),
          ...(link.requestBody !== undefined
            ? [{ name: null, value: link.requestBody, location: 'body' }]
            : [])
        ]
        if (!entries.length) links.push({ from, to, server, navigationOnly: true,
          source: { responseStatus: status }, origin: 'openapi', linkName, description: link.description, match: 'OpenAPI Link' })
        for (const entry of entries) {
          const expression = typeof entry.value === 'string' && entry.value.startsWith('$response.body#')
          const header = typeof entry.value === 'string'
            ? /^\$response\.header\.([!#$%&'*+.^_`|~0-9A-Za-z-]+)$/.exec(entry.value)?.[1].toLowerCase()
            : undefined
          const requestParameter = typeof entry.value === 'string'
            ? /^\$request\.(query|header|path)\.([^{}]+)$/.exec(entry.value)
            : null
          const requestBody = typeof entry.value === 'string' && entry.value.startsWith('$request.body#')
          let requestBodyPath
          if (requestBody) {
            try { requestBodyPath = pointerPath(entry.value.slice('$request.body#'.length)) }
            catch { continue }
          }
          const runtime = typeof entry.value === 'string' && (
            entry.value.includes('{$') ||
            ['$url', '$method', '$statusCode'].includes(entry.value)
          ) ? (entry.value.startsWith('$') ? '{' + entry.value + '}' : entry.value) : undefined
          const constant = !expression && !(typeof entry.value === 'string' && (entry.value.startsWith('$') || entry.value.includes('{$')))
          if (!expression && !header && !requestParameter && !requestBody && !runtime && !constant) continue
          let path = []
          if (expression) try { path = pointerPath(entry.value.slice('$response.body#'.length)) } catch { continue }
          let location = entry.location,
            name = entry.name
          if (location === 'parameter') {
            const qualified = name.match(/^(path|query|header)\.(.+)$/)
            const candidates = to.parameters.filter(
              (parameter) =>
                parameter.name === (qualified?.[2] ?? name) &&
                (!qualified || parameter.in === qualified[1])
            )
            if (candidates.length !== 1) continue
            if (!['path','query','header'].includes(candidates[0].in)) continue
            location = candidates[0].in
            name = candidates[0].name
          }
          if (location === 'body' && !to.requestBody) continue
          const property = path.pop() ?? null
          links.push({
            from,
            to,
            server,
            location,
            name,
            source: {
              operationId: from.id,
              objectPath: path.map((part) =>
                /^\d+$/.test(part) ? Number(part) : part
              ),
              property,
              responseStatus: status,
              ...(runtime ? { runtime } : {}),
              ...(requestBody ? { requestBodyPath } : {}),
              ...(header ? { header } : {}),
              ...(requestParameter ? { requestParameter: { location: requestParameter[1], name: requestParameter[2] } } : {})
            },
            ...(constant ? { constant: entry.value } : {}),
            origin: 'openapi',
            linkName,
            description: link.description,
            match: 'OpenAPI Link'
          })
        }
      }
    }
  return links
}
