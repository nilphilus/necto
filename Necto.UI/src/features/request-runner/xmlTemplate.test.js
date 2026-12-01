import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialBody } from './request.js'

test('XML request template respects names, attributes, namespace and wrapped arrays', () => {
  const schema = {
    type: 'object', xml: { name: 'invoice', prefix: 'b', namespace: 'urn:billing' },
    properties: {
      id: { type: 'string', default: 'a&b', xml: { attribute: true } },
      lines: { type: 'array', xml: { wrapped: true }, items: { type: 'string', xml: { name: 'line' } } },
    },
  }
  const operation = { resolve: value => value, requestBody: { content: { 'application/xml': { schema } } } }
  assert.equal(initialBody(operation, 'application/xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<b:invoice xmlns:b="urn:billing" id="a&amp;b">\n  <lines>\n    <line>string</line>\n  </lines>\n</b:invoice>')
})
