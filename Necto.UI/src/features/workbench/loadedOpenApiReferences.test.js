import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadedOpenApiResolvers } from './loadedOpenApiReferences.js'

test('references in loaded API schemas use the owning document', () => {
  const local = { url: 'https://api.test/local.json', document: { components: { schemas: { Id: { type: 'number' } } } } }
  const external = { url: 'https://api.test/other.json', document: { components: { schemas: {
    Row: { properties: { id: { $ref: '#/components/schemas/Id' } } },
    Id: { type: 'string' },
  } } } }
  const [resolve] = loadedOpenApiResolvers([local, external])
  const row = resolve({ $ref: './other.json#/components/schemas/Row' })
  assert.equal(resolve(row.properties.id).type, 'string')
  assert.equal(resolve({ $ref: './missing.json#/components/schemas/Row' }), undefined)
})
