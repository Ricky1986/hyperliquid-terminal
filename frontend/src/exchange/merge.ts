import type { Candle, Trade } from './market'

export function mergeCandles(snapshot: Candle[], updates: Candle[]) {
  const byTime = new Map([...snapshot, ...updates].map((candle) => [candle.t, candle]))
  return [...byTime.values()].sort((a, b) => a.t - b.t).slice(-350)
}

export function mergeTrades(incoming: Trade[], previous: Trade[]) {
  const byId = new Map([...previous, ...incoming].map((trade) => [trade.time + ':' + trade.tid, trade]))
  return [...byId.values()].sort((a, b) => b.time - a.time || b.tid - a.tid).slice(0, 40)
}
