import { expect, it } from 'vitest'
import type { Candle, Trade } from './market'
import { mergeCandles, mergeTrades } from './merge'

it('merges candles in time order and preserves newer stream values', () => {
  const candle: Candle = { t: 10, o: '3', h: '3', l: '3', c: '3', v: '1' }
  expect(mergeCandles([candle, { ...candle, t: 5 }], [{ ...candle, c: '4' }]).map(({ t, c }) => [t, c]))
    .toEqual([[5, '3'], [10, '4']])
})

it('deduplicates trades across reconnect snapshots using timestamps and IDs', () => {
  const trade: Trade = { time: 10, tid: 4, side: 'B', px: '3', sz: '1' }
  expect(mergeTrades([trade, { ...trade, time: 20 }], [trade]).map(({ time }) => time)).toEqual([20, 10])
})
