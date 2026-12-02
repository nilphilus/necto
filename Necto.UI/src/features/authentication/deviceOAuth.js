import { oauthUrl } from './oauth.js'

function sleep(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, milliseconds)
    signal.addEventListener('abort', abort, { once: true })
  })
}

async function postForm(url, parameters, signal) {
  const response = await fetch(url, {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { Accept: 'application/json' },
    body: new URLSearchParams(parameters),
  })
  return { ok: response.ok, data: await response.json() }
}

export function startDeviceOAuth({ flow, base, clientId, scopes, onChallenge }) {
  const client = clientId.trim()
  if (!client) throw new Error('Enter the public OAuth client ID.')
  const deviceUrl = oauthUrl(flow.deviceAuthorizationUrl, base)
  const tokenUrl = oauthUrl(flow.tokenUrl, base)
  const controller = new AbortController()
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15 * 60 * 1000)])
  const promise = (async () => {
    const { ok, data } = await postForm(deviceUrl, { client_id: client, scope: scopes.join(' ') }, signal)
    if (!ok || typeof data?.device_code !== 'string' || typeof data.user_code !== 'string' || !data.user_code)
      throw new Error('The identity provider did not return a device authorization code.')
    const verificationUrl = oauthUrl(data.verification_uri, deviceUrl)
    const expires = Number(data.expires_in)
    if (!Number.isFinite(expires) || expires <= 0) throw new Error('The device code has no valid expiry.')
    const deadline = Date.now() + expires * 1000
    const pollingSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.ceil(Math.min(expires, 900) * 1000))])
    onChallenge({ url: verificationUrl.href, code: data.user_code })
    let interval = Math.max(1, Number(data.interval) || 5)
    while (Date.now() + interval * 1000 < deadline) {
      await sleep(interval * 1000, pollingSignal)
      const token = await postForm(tokenUrl, {
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: data.device_code, client_id: client,
      }, pollingSignal)
      if (token.ok) {
        const { access_token: accessToken, token_type: type, scope, expires_in: expiry } = token.data ?? {}
        if (typeof accessToken !== 'string' || !accessToken || String(type).toLowerCase() !== 'bearer')
          throw new Error('The provider did not return a Bearer access token.')
        const lifetime = Number(expiry)
        return {
          token: accessToken,
          scopes: typeof scope === 'string' ? scope.split(/\s+/).filter(Boolean) : scopes,
          ...(Number.isFinite(lifetime) && lifetime >= 0 ? { expiresAt: Date.now() + lifetime * 1000 } : {}),
        }
      }
      if (token.data?.error === 'slow_down') interval += 5
      else if (token.data?.error !== 'authorization_pending') break
    }
    throw new Error('Device sign-in expired or was declined.')
  })()
  return { promise, abort: () => controller.abort(new Error('Sign-in cancelled.')) }
}
