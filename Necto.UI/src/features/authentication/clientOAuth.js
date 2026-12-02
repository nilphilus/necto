import { oauthUrl } from './oauth.js'

export function startClientOAuth({ flow, base, clientId, secret, scopes }) {
  if (!clientId.trim() || !secret) throw new Error('Enter the client ID and secret.')
  const url = oauthUrl(flow?.tokenUrl, base)
  const controller = new AbortController()
  const encode = value => new URLSearchParams({ value }).toString().slice('value='.length)
  const credentials = btoa(encode(clientId.trim()) + ':' + encode(secret))
  const promise = (async () => {
    const response = await fetch(url, {
      method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      headers: { Accept: 'application/json', Authorization: 'Basic ' + credentials },
      body: new URLSearchParams({ grant_type: 'client_credentials', scope: scopes.join(' ') }),
    })
    if (!response.ok) throw new Error(`Token exchange failed (HTTP ${response.status}). Check the client credentials and CORS settings.`)
    const { access_token: token, token_type: type, scope, expires_in: expiry } = await response.json()
    if (typeof token !== 'string' || !token || String(type).toLowerCase() !== 'bearer')
      throw new Error('The provider did not return a Bearer access token.')
    const lifetime = Number(expiry)
    return {
      token,
      scopes: typeof scope === 'string' ? scope.split(/\s+/).filter(Boolean) : scopes,
      ...(Number.isFinite(lifetime) && lifetime >= 0 ? { expiresAt: Date.now() + lifetime * 1000 } : {}),
    }
  })()
  return { promise, abort: () => controller.abort(new Error('Sign-in cancelled.')) }
}
