import type { Ref } from 'vue'

export const intervals = ['1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '8h', '12h', '1d', '3d', '1w', '1M'] as const
export type Interval = typeof intervals[number]

export interface AssetContext {
  markPx: string
  oraclePx: string
  prevDayPx: string
  dayNtlVlm: string
  funding: string
  openInterest: string
  midPx: string | null
}

export interface Market {
  symbol: string
  assetId: number
  sizeDecimals: number
  maxLeverage: number
  crossAllowed: boolean
  context: AssetContext
}

export interface Candle {
  t: number
  o: string
  h: string
  l: string
  c: string
  v: string
}

export interface Trade {
  side: 'A' | 'B'
  px: string
  sz: string
  time: number
  tid: number
}

export interface Book {
  time: number
  levels: [Level[], Level[]]
}

export interface Level { px: string; sz: string; n: number }

export type StreamStatus = 'connecting' | 'online' | 'reconnecting' | 'error'
export type Stream<T> = (listener: (value: T) => void, signal: AbortSignal) => Promise<{ unsubscribe(): Promise<void> }>

export interface MarketAdapter {
  status: Readonly<Ref<StreamStatus>>
  onOpen(handler: () => void): () => void
  markets(signal: AbortSignal): Promise<Market[]>
  candleHistory(symbol: string, interval: Interval, signal: AbortSignal): Promise<Candle[]>
  bookSnapshot(symbol: string, signal: AbortSignal): Promise<Book | null>
  recent(symbol: string, signal: AbortSignal): Promise<Trade[]>
  mids: Stream<Record<string, string>>
  contexts: Stream<AssetContext[]>
  context(symbol: string): Stream<AssetContext>
  book(symbol: string): Stream<Book>
  trades(symbol: string): Stream<Trade[]>
  candle(symbol: string, interval: Interval): Stream<Candle>
  close(): void
}
