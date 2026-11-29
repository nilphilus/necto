import assert from 'node:assert/strict'
import { test } from 'node:test'
import { schemaIssues } from './schema.js'

test('tuple hints validate prefix positions separately from remaining items', () => {
  const schema = { type: 'array', prefixItems: [{ type: 'integer' }, { type: 'string' }], items: false }
  assert.deepEqual(schemaIssues([7, 'ok'], schema), [])
  assert.deepEqual(schemaIssues(['oops', 'ok', true], schema), [
    '$[0]: expected integer',
    '$[2]: value is disallowed by the schema',
  ])
  assert.deepEqual(schemaIssues([7, 'ok', true], { ...schema, items: undefined }), [])
  assert.deepEqual(schemaIssues([7, 'ok', false], { ...schema, items: { type: 'boolean' } }), [])
})
