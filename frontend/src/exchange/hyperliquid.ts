import { HttpTransport, InfoClient, SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid'
import { shallowRef } from 'vue'
import { network } from '../config/network'
import type { Interval, MarketAdapter, StreamStatus } from './market'

export const httpTransport = new HttpTransport({ isTestnet: network === 'testnet', timeout: 10_000 })
export const info = new InfoClient({ transport: httpTransport })

const duration: Record<Interval, number> = {
  '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800,
  '1h': 3600, '2h': 7200, '4h': 14400, '8h': 28800, '12h': 43200,
  '1d': 86400, '3d': 259200, '1w': 604800, '1M': 2678400,
}

export function createMarketAdapter(): MarketAdapter {
  const socket = new WebSocketTransport({ isTestnet: network === 'testnet' })
  const stream = new SubscriptionClient({ transport: socket })
  const status = shallowRef<StreamStatus>('connecting')
  socket.socket.addEventListener('open', () => { status.value = 'online' })
  socket.socket.addEventListener('close', () => { status.value = 'reconnecting' })

  function options(signal: AbortSignal) {
    return { signal, onError: () => { if (!signal.aborted) status.value = 'error' } }
  }

  return {
    status,
    onOpen(handler) {
      socket.socket.addEventListener('open', handler)
      return () => socket.socket.removeEventListener('open', handler)
    },
    async markets(signal) {
      const [meta, contexts] = await info.metaAndAssetCtxs(signal)
      return meta.universe.flatMap((asset, assetId) => {
        const context = contexts[assetId]
        if (asset.isDelisted || !context) return []
        const crossAllowed = !asset.marginMode && !asset.onlyIsolated
        return [{ symbol: asset.name, assetId, maxLeverage: asset.maxLeverage, sizeDecimals: asset.szDecimals, context, crossAllowed }]
      })
    },
    candleHistory(symbol, interval, signal) {
      const endTime = Date.now()
      const startTime = endTime - 300 * duration[interval] * 1000
      return info.candleSnapshot({ coin: symbol, interval, startTime, endTime }, signal)
    },
    bookSnapshot: (coin, signal) => info.l2Book({ coin }, signal),
    recent: (coin, signal) => info.recentTrades({ coin }, signal),
    mids: (listener, signal) => stream.allMids(({ mids }) => listener(mids), options(signal)),
    contexts: (listener, signal) => stream.allDexsAssetCtxs(({ ctxs }) => {
      const base = ctxs.find(([dex]) => dex === '')
      if (base) listener(base[1])
    }, options(signal)),
    context: (coin) => (listener, signal) => stream.activeAssetCtx({ coin }, ({ ctx }) => listener(ctx), options(signal)),
    book: (coin) => (listener, signal) => stream.l2Book({ coin }, listener, options(signal)),
    trades: (coin) => (listener, signal) => stream.trades({ coin }, listener, options(signal)),
    candle: (coin, interval) => (listener, signal) => stream.candle({ coin, interval }, listener, options(signal)),
    close: () => socket.close(),
  }
}
