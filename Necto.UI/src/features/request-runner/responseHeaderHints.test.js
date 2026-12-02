import assert from 'node:assert/strict'
import { test } from 'node:test'
import { responseHeaderIssues } from './responseHeaderHints.js'

test('response header hints use case-insensitive names and check declared types', () => {
  const response = { headers: {
    'X-Count': { required: true, schema: { type: 'integer', minimum: 1 } },
    'X-Required': { required: true },
    'X-Ids': { schema: { type: 'array', items: { type: 'integer' } } },
  } }
  assert.deepEqual(responseHeaderIssues(response, { 'x-count': '0', 'x-ids': '1, 2' }, value => value), [
    'X-Count: minimum 1', 'X-Required: required header is missing or not exposed to the browser',
  ])
})
