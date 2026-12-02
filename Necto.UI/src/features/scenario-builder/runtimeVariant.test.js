import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runtimeVariantIssues } from './runtimeVariant.js'

test('runtime discriminator selects inline schemas after input resolution', () => {
  const schema = {
    discriminator: { propertyName: 'kind' },
    oneOf: ['number', 'string'].map(type => ({
      required: ['value'], properties: { kind: { const: type }, value: { type } },
    })),
  }
  const operation = { resolve: value => value, requestBody: { content: { 'application/json': { schema } } } }
  assert.deepEqual(runtimeVariantIssues(operation, { body: '{"kind":"string","value":"hello"}' }), [])
  assert.deepEqual(runtimeVariantIssues(operation, { body: '{"kind":"string","value":42}' }), ['$.value: expected string'])
})
