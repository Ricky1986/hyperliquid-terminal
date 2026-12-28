import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { createMarketAdapter } from '../exchange/hyperliquid'
import type { AssetContext, Book, Candle, Interval, Market, Stream, Trade } from '../exchange/market'
import { mergeCandles, mergeTrades } from '../exchange/merge'

export const useMarket = defineStore('market', () => {
  const adapter = createMarketAdapter()
  const scope = new AbortController()
  const started = shallowRef(false)
  const markets = shallowRef<Market[]>([])
  const symbol = ref('')
  const interval = ref<Interval>('15m')
  const mids = shallowRef<Record<string, string>>({})
  const contexts = shallowRef<AssetContext[]>([])
  const context = shallowRef<AssetContext>()
  const book = shallowRef<Book>()
  const trades = shallowRef<Trade[]>([])
  const candles = shallowRef<Candle[]>([])
  const liveCandle = shallowRef<Candle>()
  const errors = shallowRef<Record<string, boolean>>({})
  const revision = ref(0)
  const market = computed(() => markets.value.find((item) => item.symbol === symbol.value))
  const activeContext = computed(() => context.value ?? market.value?.context)
  const markPrices = computed(() => Object.fromEntries(markets.value.map((asset) =>
    [asset.symbol, contexts.value[asset.assetId]?.markPx ?? asset.context.markPx])))
  const price = computed(() => trades.value[0]?.px)

  function setError(key: string, failed: boolean) {
    if (Boolean(errors.value[key]) === failed) return
    errors.value = { ...errors.value, [key]: failed }
  }

  function run<T>(key: string, request: Promise<T>, signal: AbortSignal, apply: (data: T) => void) {
    void request.then((data) => {
      if (!signal.aborted) { apply(data); setError(key, false) }
    }).catch(() => { if (!signal.aborted) setError(key, true) })
  }

  function subscribe<T>(key: string, source: Stream<T>, listener: (data: T) => void, signal: AbortSignal) {
    const subscription = source(listener, signal).then((handle) => {
      const unsubscribe = () => { void handle.unsubscribe().catch(() => {}) }
      if (signal.aborted) unsubscribe()
      else signal.addEventListener('abort', unsubscribe, { once: true })
    })
    run(key, subscription, signal, () => {})
  }

  function refreshMarkets() {
    run('markets', adapter.markets(scope.signal), scope.signal, (data) => {
      markets.value = data
      if (!data.some((item) => item.symbol === symbol.value)) {
        symbol.value = data.find((item) => item.symbol === 'BTC')?.symbol ?? data[0]?.symbol ?? ''
      }
    })
  }

  watch([symbol, revision], ([coin], [previous], onCleanup) => {
    if (coin !== previous) {
      context.value = undefined
      book.value = undefined
      trades.value = []
    }
    if (!coin) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    const { signal } = controller
    const updateBook = (data: Book | null) => {
      if (data && !signal.aborted && data.time >= (book.value?.time ?? 0)) book.value = data
    }
    const updateTrades = (data: Trade[]) => {
      if (!signal.aborted) trades.value = mergeTrades(data, trades.value)
    }
    run('bookSnapshot', adapter.bookSnapshot(coin, signal), signal, updateBook)
    run('tradeSnapshot', adapter.recent(coin, signal), signal, updateTrades)
    subscribe('book', adapter.book(coin), updateBook, signal)
    subscribe('trades', adapter.trades(coin), updateTrades, signal)
    subscribe('context', adapter.context(coin), (data) => { if (!signal.aborted) context.value = data }, signal)
  })

  watch([symbol, interval, revision], ([coin, period], [oldCoin, oldPeriod], onCleanup) => {
    if (coin !== oldCoin || period !== oldPeriod) {
      candles.value = []
      liveCandle.value = undefined
    }
    if (!coin) return
    const controller = new AbortController()
    const { signal } = controller
    const received = new Map<number, Candle>()
    const buffer = () => [...received.values()]
    onCleanup(() => controller.abort())
    run('candleHistory', adapter.candleHistory(coin, period, signal), signal, (data) => {
      candles.value = mergeCandles(data, buffer())
    })
    subscribe('candleStream', adapter.candle(coin, period), (data) => {
      if (signal.aborted) return
      received.set(data.t, data)
      if (received.size > 300) received.delete(received.keys().next().value!)
      liveCandle.value = data
    }, signal)
  })

  function retry() {
    refreshMarkets()
    revision.value++
  }

  watch(revision, (_, __, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    subscribe('mids', adapter.mids, (data) => { if (!controller.signal.aborted) mids.value = data }, controller.signal)
    subscribe('contexts', adapter.contexts, (data) => { if (!controller.signal.aborted) contexts.value = data }, controller.signal)
  })

  const detach = adapter.onOpen(() => { if (started.value) retry() })
  function start() {
    if (started.value) return
    started.value = true
    retry()
  }

  onScopeDispose(() => { detach(); scope.abort(); adapter.close() })
  return { markets, market, symbol, interval, mids, markPrices, activeContext, price, book, trades, candles, liveCandle, errors, start, retry, status: adapter.status }
})
