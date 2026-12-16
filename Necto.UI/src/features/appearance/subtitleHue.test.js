import test from 'node:test'
import assert from 'node:assert/strict'
import { environmentHue, titleHue } from './subtitleHue.js'

test('each recognized environment has a fixed color', () => {
  assert.equal(environmentHue('DEV'), 215)
  assert.equal(environmentHue('staging'), 42)
  assert.equal(environmentHue(' PROD '), 350)
  assert.equal(environmentHue('sandbox'), environmentHue('other'))
})

test('title colors are independently derived from case-normalized text', () => {
  assert.equal(titleHue(' Tenant Northwind '), titleHue('TENANT NORTHWIND'))
  assert.notEqual(titleHue('PROD'), environmentHue('PROD'))
  assert.notEqual(titleHue('Acme'), titleHue('Northwind'))
})
