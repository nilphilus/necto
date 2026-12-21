export function responseTypes(operation) {
  const resolve = operation.resolve ?? (value => value)
  const types = new Set()

  function collect(schema, ancestors = new Set()) {
    if (!schema || ancestors.has(schema)) return
    const next = new Set(ancestors).add(schema)
    const resolved = resolve(schema)
    if (resolved?.items) {
      collect(resolved.items, next)
      return
    }
    const name = schema.$ref?.split('/').at(-1)?.replace(/~1/g, '/').replace(/~0/g, '~')
      ?? resolved?.title
    if (name) types.add(name)
    for (const variant of [...(resolved?.oneOf ?? []), ...(resolved?.anyOf ?? [])]) {
      collect(variant, next)
    }
  }

  for (const [status, response] of Object.entries(operation.responses ?? {})) {
    if (!/^2(?:\d{2}|xx)$/i.test(status)) continue
    for (const media of Object.values(resolve(response)?.content ?? {})) collect(media.schema)
  }
  return [...types]
}
