import assert from 'node:assert/strict'
import { HttpTransport, InfoClient, SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid'

const info = new InfoClient({ transport: new HttpTransport({ isTestnet: true, timeout: 10_000 }) })
const coin = 'BTC'
const user = '0x0000000000000000000000000000000000000001'
const endTime = Date.now()
const [[meta, contexts], candles, book, trades, state, orders, fills] = await Promise.all([
  info.metaAndAssetCtxs(),
  info.candleSnapshot({ coin, interval: '15m', startTime: endTime - 86400000, endTime }),
  info.l2Book({ coin }),
  info.recentTrades({ coin }),
  info.clearinghouseState({ user }),
  info.frontendOpenOrders({ user }),
  info.userFills({ user }),
])
const context = contexts[meta.universe.findIndex((asset) => asset.name === coin)]
for (const key of ['markPx', 'oraclePx', 'funding', 'dayNtlVlm', 'openInterest', 'prevDayPx']) {
  assert.equal(typeof context?.[key], 'string', key)
}
assert(candles.length > 0)
assert(book?.levels.every((levels) => levels.length > 0))
assert(trades.length > 0)
assert.equal(typeof state.marginSummary.accountValue, 'string')
assert(Array.isArray(orders) && Array.isArray(fills))
console.log('Testnet Info: metadata, asset context, candles, order book, recent trades and public account data')

const transport = new WebSocketTransport({ isTestnet: true })
const stream = new SubscriptionClient({ transport })
const signal = AbortSignal.timeout(15000)
try {
  async function receive(subscribe) {
    let receiveEvent
    const event = new Promise((resolve, reject) => {
      receiveEvent = resolve
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    return Promise.all([event, subscribe(receiveEvent)])
  }
  const [[bookEvent, bookHandle], [contextEvent, contextHandle], [accountEvent, accountHandle]] = await Promise.all([
    receive((listener) => stream.l2Book({ coin }, listener, { signal })),
    receive((listener) => stream.activeAssetCtx({ coin }, listener, { signal })),
    receive((listener) => stream.clearinghouseState({ user }, listener, { signal })),
  ])
  assert.equal(bookEvent.coin, coin)
  assert.equal(contextEvent.coin, coin)
  assert.equal(accountEvent.user.toLowerCase(), user)
  await Promise.all([bookHandle.unsubscribe(), contextHandle.unsubscribe(), accountHandle.unsubscribe()])
  console.log('Testnet WebSocket: order book, active asset context and account updates')
} finally {
  transport.close()
}
