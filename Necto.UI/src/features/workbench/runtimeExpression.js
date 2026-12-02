import { linkResponseBody, isRedactedResponseValue } from './sensitiveSchema.js'
import { atPointer } from './assertions.js'
import { sensitiveTransport } from './privacy.js'

function expressionValue(operation, result, expression) {
  const request = result.sentRequest
  if (expression === '$url') {
    if (operation.parameters?.some(parameter => parameter.in === 'path' && sensitiveTransport(operation, 'path', parameter.name))) return undefined
    const url = request?.url.href
    return url && !decodeURIComponent(url).includes('[redacted]') ? url : undefined
  }
  if (expression === '$method') return request?.options.method
  if (expression === '$statusCode') return result.status
  const body = /^\$(request|response)\.body#(.*)$/.exec(expression)
  if (body) {
    const value = body[1] === 'response' ? linkResponseBody(operation, result) : JSON.parse(request?.options.body)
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

export function interpolateRuntimeExpression(operation, result, expression) {
  try {
    let unresolved = false
    const address = expression.replace(/\{([^{}]+)\}/g, (_, token) => {
      const value = expressionValue(operation, result, token)
      if (!['string', 'number', 'boolean'].includes(typeof value) || isRedactedResponseValue(value)) {
        unresolved = true
        return ''
      }
      return String(value)
    })
    return !unresolved && !/[{}]/.test(address) ? address : undefined
  } catch { return undefined }
}

