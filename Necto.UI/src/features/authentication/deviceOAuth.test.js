import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startDeviceOAuth } from './deviceOAuth.js'

test('device flow presents a code and returns a scoped bearer token', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([String(url), Object.fromEntries(options.body)])
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    return Response.json(calls.length === 1
      ? { device_code: 'opaque', user_code: 'ABCD', verification_uri: 'https://auth.test/check', interval: 1, expires_in: 30 }
      : { access_token: 'example', token_type: 'Bearer', scope: 'read' })
  })
  let prompt
  const flow = { deviceAuthorizationUrl: '/device', tokenUrl: '/token' }
  const attempt = startDeviceOAuth({ flow, base: 'https://auth.test/openapi.json',
    clientId: 'demo', scopes: ['read'], onChallenge: challenge => { prompt = challenge } })
  assert.deepEqual(await attempt.promise, { token: 'example', scopes: ['read'] })
  assert.deepEqual(prompt, { url: 'https://auth.test/check', code: 'ABCD' })
  assert.deepEqual(calls[1], ['https://auth.test/token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: 'opaque', client_id: 'demo',
  }])
})
