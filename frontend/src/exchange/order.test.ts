import { describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import { makeOrder, marketLimit, priceIsValid } from './order'

describe('order validation', () => {
  const base = {
    assetId: 0, sizeDecimals: 5, side: 'buy', kind: 'limit', tif: 'Gtc', amount: '0.001',
    amountUnit: 'base', price: '110000', slippage: '0.5', reduceOnly: false,
  } as const

  it('accepts integer prices and enforces perpetual tick and lot precision', () => {
    expect(priceIsValid(new Decimal('123456'), 5)).toBe(true)
    expect(priceIsValid(new Decimal('12345.6'), 5)).toBe(false)
    expect(() => makeOrder({ ...base, amount: '0.001001' })).toThrow('size_precision')
  })

  it('bounds both market IOC prices by the requested slippage', () => {
    expect(marketLimit('17.321', '0.5', 'buy', 3).toFixed()).toBe('17.407')
    expect(marketLimit('17.321', '0.5', 'sell', 3).toFixed()).toBe('17.235')
    expect(makeOrder({ ...base, kind: 'market', reference: '110000' }).order.t).toEqual({ limit: { tif: 'Ioc' } })
  })

  it('checks minimum notional and closing direction against a live position', () => {
    expect(() => makeOrder({ ...base, amount: '0.00001' })).toThrow('minimum_notional')
    expect(() => makeOrder({ ...base, reduceOnly: true, positionSize: '0.002' })).toThrow('invalid_reduce')
    expect(makeOrder({ ...base, reduceOnly: true, positionSize: '-0.002' }).order.r).toBe(true)
  })

  it('checks trigger direction using mark price', () => {
    expect(() => makeOrder({ ...base, price: '95000', kind: 'tp', side: 'sell', reduceOnly: true, positionSize: '0.002', reference: '100000' })).toThrow('trigger_side')
    expect(makeOrder({ ...base, price: '95000', triggerLimit: '94000', kind: 'sl', side: 'sell', reduceOnly: true, positionSize: '0.002', reference: '100000' }).order)
      .toMatchObject({ p: '94000', t: { trigger: { tpsl: 'sl', triggerPx: '95000', isMarket: false } } })
  })

  it('rounds quote amounts down to a lot and preserves the post-only flag', () => {
    const { order } = makeOrder({ ...base, amount: '25', amountUnit: 'quote', tif: 'Alo' })
    expect(order.s).toBe('0.00022')
    expect(order.t).toEqual({ limit: { tif: 'Alo' } })
    expect(new Decimal(order.s).mul(order.p).lte(25)).toBe(true)
  })
})
