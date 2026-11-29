import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveReference } from './openapiReference.js'

test('malformed OpenAPI references resolve as unavailable', () => {
  const spec = { a: { $ref: '#/bad%' }, 'a/b': { type: 'string' } }
  assert.equal(resolveReference(spec, { $ref: '#/a' }), undefined)
  assert.equal(resolveReference(spec, { $ref: 42 }), undefined)
  assert.deepEqual(resolveReference(spec, { $ref: '#/a~1b' }), { type: 'string' })
})
