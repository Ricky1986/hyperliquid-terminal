import assert from 'node:assert/strict'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

// Run only against an isolated test backend. This creates a disposable account.
const base = new URL(process.env.HL_TEST_API ?? 'http://127.0.0.1:18080/api/')
assert(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Use a loopback test API')
const origin = process.env.HL_TEST_ORIGIN ?? 'http://localhost:5173'
let cookie = ''
async function request(path, method = 'GET', body) {
  return fetch(new URL(path, base), {
    method, signal: AbortSignal.timeout(10000),
    headers: { Origin: origin, Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
  })
}
async function expected(response, status) {
  assert.equal(response.status, status, response.status !== status ? await response.text() : response.statusText)
  return response
}

const settings = await (await expected(await request('config'), 200)).json()
assert.equal(settings.network, 'testnet')
const wallet = privateKeyToAccount(generatePrivateKey())
const other = privateKeyToAccount(generatePrivateKey())
await expected(await request('me'), 401)
const challenge = await (await expected(await request('auth/challenge', 'POST', { address: wallet.address }), 201)).json()
const wrong = await other.signMessage({ message: challenge.message })
await expected(await request('auth/session', 'POST', { id: challenge.id, signature: wrong }), 401)
const signature = await wallet.signMessage({ message: challenge.message })
const session = await expected(await request('auth/session', 'POST', { id: challenge.id, signature }), 204)
const header = session.headers.get('set-cookie')
assert(header?.includes('HttpOnly') && header.includes('SameSite=Strict'))
cookie = header.split(';')[0]
await expected(await request('auth/session', 'POST', { id: challenge.id, signature }), 401)
await expected(await request('me', 'PATCH', { name: 'Integration test' }), 204)
const bind = await (await expected(await request('me/wallets/challenge', 'POST', { address: other.address }), 201)).json()
await expected(await request('me/wallets', 'POST', { id: bind.id, signature: await other.signMessage({ message: bind.message }) }), 204)
const profile = await (await expected(await request('me'), 200)).json()
assert.equal(profile.user.name, 'Integration test')
assert.equal(profile.wallets.length, 2)

await expected(await request('me/preferences', 'PUT', { locale: 'en', settings: { symbol: 'BTC' } }), 204)
assert.deepEqual(await (await expected(await request('me/preferences'), 200)).json(), { locale: 'en', settings: { symbol: 'BTC' } })
await expected(await request('me/favorites/BTC', 'PUT'), 204)
await expected(await request('me/favorites/BTC', 'PUT'), 204)
assert.deepEqual(await (await expected(await request('me/favorites'), 200)).json(), { symbols: ['BTC'] })
await expected(await request('me/favorites/BTC', 'DELETE'), 204)

const account = 'me/accounts/' + wallet.address
await expected(await request(account, 'PUT', { label: 'Integration test account' }), 204)
const accounts = await (await expected(await request('me/accounts'), 200)).json()
assert.equal(accounts[0].address, wallet.address.toLowerCase())
const sync = await (await expected(await request(account + '/fills/sync', 'POST'), 200)).json()
assert.deepEqual(sync, { received: 0, synced: 0 })
assert.deepEqual(await (await expected(await request(account + '/stats'), 200)).json(), [])
await expected(await request(account, 'DELETE'), 204)
await expected(await request(account + '/stats'), 404)
await expected(await request('auth/session', 'DELETE'), 204)
await expected(await request('me'), 401)
console.log('MySQL API: EIP-191 proof, replay rejection, session, profile, wallet binding, preferences, favorites, accounts, Testnet fill sync and stats')
