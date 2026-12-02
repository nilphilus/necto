import { interpolateRuntimeExpression } from '../workbench/runtimeExpression.js'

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
      return operations.length ? [{ name, expression, address: interpolateRuntimeExpression(operation, result, expression), operations }] : []
    }))
}
