import { atPointer } from '../workbench/assertions.js'
import { sensitiveTransport } from '../workbench/privacy.js'

function expressionValue(operation, result, expression) {
  const request = result.sentRequest
  if (expression === '$url') return request?.url.href
  if (expression === '$method') return request?.options.method
  if (expression === '$statusCode') return result.status
  const body = /^\$(request|response)\.body#(.*)$/.exec(expression)
  if (body) {
    const value = body[1] === 'response' ? result.json : JSON.parse(request?.options.body)
    return atPointer(value, decodeURIComponent(body[2]))
  }
  const input = /^\$(request|response)\.(path|query|header)\.(.+)$/.exec(expression)
  if (!input) return undefined
  const [, message, location, name] = input
  if (sensitiveTransport(operation, location, name)) return undefined
  if (message === 'response' && location === 'header')
    return Object.entries(result.headers ?? {}).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1]
  if (message !== 'request' || !request) return undefined
  if (location === 'query') return request.url.searchParams.get(name)
  if (location === 'header') return request.options.headers.get(name)
  return Object.hasOwn(request.pathParameters ?? {}, name) ? request.pathParameters[name] : undefined
}

function callbackAddress(operation, result, expression) {
  try {
    let unresolved = false
    const address = expression.replace(/\{([^{}]+)\}/g, (_, token) => {
      const value = expressionValue(operation, result, token)
      if (!['string', 'number', 'boolean'].includes(typeof value) || String(value).includes('[redacted]')) {
        unresolved = true
        return ''
      }
      return String(value)
    })
    return !unresolved && !/[{}]/.test(address) ? address : undefined
  } catch { return undefined }
}

export function responseCallbacks(operation, result) {
  if (!operation?.callbacks || !result || result.incomplete) return []
  return Object.entries(operation.callbacks).slice(0, 30).flatMap(([name, reference]) =>
    Object.entries(operation.resolve(reference) ?? {}).slice(0, 30).flatMap(([expression, item]) => {
      const path = operation.resolve(item)
      const operations = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'].flatMap(method => {
        const callback = path?.[method]
        if (!callback) return []
        return [{
          method: method.toUpperCase(),
          summary: callback.summary,
          types: Object.keys(operation.resolve(callback.requestBody)?.content ?? {}),
          statuses: Object.keys(callback.responses ?? {}),
        }]
      })
      return operations.length ? [{ name, expression, address: callbackAddress(operation, result, expression), operations }] : []
    }))
}
