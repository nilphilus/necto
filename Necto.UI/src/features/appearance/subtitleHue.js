const environmentHues = new Map([
  ['dev', 215], ['development', 215],
  ['stg', 42], ['stage', 42], ['staging', 42],
  ['prod', 350], ['production', 350],
])
const tenantHues = [174, 196, 237, 267, 290, 316]

export function environmentHue(label) {
  return environmentHues.get(label.trim().toLowerCase()) ?? 210
}

export function titleHue(label) {
  const name = label.trim().toLowerCase()
  let hash = 0
  for (const character of name) {
    hash = (Math.imul(hash, 31) + character.codePointAt(0)) >>> 0
  }
  return tenantHues[hash % tenantHues.length]
}
