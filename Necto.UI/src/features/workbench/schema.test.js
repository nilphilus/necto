import assert from 'node:assert/strict'
import { test } from 'node:test'
import { composedChoices, schemaIssues } from './schema.js'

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

test('allOf choices intersect nested and referenced enum and const constraints', () => {
  const types = { type: 'string', enum: ['integer', 'string', 'boolean'] }
  const resolve = schema => schema?.$ref === '#/types' ? types : schema
  const schema = { allOf: [{ $ref: '#/types' }, { allOf: [{ enum: ['string', 'number'] }] }] }
  assert.deepEqual(composedChoices(schema, resolve), { type: 'string', values: ['string'] })
  assert.deepEqual(composedChoices({ allOf: [types, { const: 'number' }] }, resolve)?.values, [])
})

test('object dependencies and additional property rules apply at the declared object', () => {
  const shape = { properties: { billing: {} }, patternProperties: { '^x-': { type: 'string' } },
    dependentSchemas: { billing: { required: ['x-region'] } }, additionalProperties: false }
  assert.deepEqual(schemaIssues({ billing: true, 'x-region': 'PL' }, shape), [])
  assert.deepEqual(schemaIssues({ billing: true, other: 1 }, shape), [
    '$: x-region is required', '$.other: value is disallowed by the schema',
  ])
})

test('scalar hints support exclusive bounds, decimal multiples and safe patterns', () => {
  assert.deepEqual(schemaIssues(0.3, { multipleOf: 0.1, exclusiveMinimum: 0.1 }), [])
  assert.deepEqual(schemaIssues(0.31, { multipleOf: 0.1 }), ['$: must be a multiple of 0.1'])
  assert.deepEqual(schemaIssues(1, { minimum: 1, exclusiveMinimum: true }), ['$: must be greater than 1'])
  assert.deepEqual(schemaIssues('🙂', { maxLength: 1 }), [])
  assert.deepEqual(schemaIssues('abc', { pattern: '^ABC$' }), ['$: does not match the declared pattern'])
})
