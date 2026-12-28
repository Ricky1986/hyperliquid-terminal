import type { OrderParameters } from '@nktkas/hyperliquid/api/exchange'
import Decimal from 'decimal.js'

export type WireOrder = OrderParameters['orders'][number]
export type TimeInForce = 'Gtc' | 'Ioc' | 'Alo'
export type Direction = 'buy' | 'sell'
export type OrderKind = 'market' | 'limit' | 'tp' | 'sl'

const MinOrder = new Decimal(10)

export class OrderInputError extends Error {}

export function positive(value: string) {
  if (!/^\d{0,20}(?:\.\d{1,18})?$/.test(value) || value === '') throw new OrderInputError('invalid_number')
  const result = new Decimal(value)
  if (result.lte(0)) throw new OrderInputError('invalid_number')
  return result
}

export function priceIsValid(value: Decimal, sizeDecimals: number) {
  return value.gt(0) && (value.isInteger() || (value.sd() <= 5 && value.dp() <= 6 - sizeDecimals))
}

export function checkPrice(value: string, sizeDecimals: number) {
  const result = positive(value)
  if (!priceIsValid(result, sizeDecimals)) throw new OrderInputError('price_precision')
  return result
}

export function marketLimit(reference: string, slippage: string, side: Direction, sizeDecimals: number) {
  const percent = positive(slippage)
  if (percent.gt(5)) throw new OrderInputError('invalid_slippage')
  const isBuy = side === 'buy'
  const quote = positive(reference)
  const bound = quote.mul(new Decimal(1).plus(percent.div(isBuy ? 100 : -100)))
  const rounding = isBuy ? Decimal.ROUND_FLOOR : Decimal.ROUND_CEIL
  const validDecimals = Math.max(0, Math.min(6 - sizeDecimals, 4 - bound.e))
  const limit = bound.toDecimalPlaces(validDecimals, rounding)
  if (!priceIsValid(limit, sizeDecimals) || (isBuy ? limit.lt(quote) : limit.gt(quote))) {
    throw new OrderInputError('slippage_precision')
  }
  return limit
}

export function makeOrder(input: {
  assetId: number
  sizeDecimals: number
  side: Direction
  kind: OrderKind
  tif: TimeInForce
  amount: string
  amountUnit: 'base' | 'quote'
  price: string
  triggerLimit?: string
  reference?: string
  slippage: string
  reduceOnly: boolean
  positionSize?: string
  clientId?: `0x${string}`
}): { order: WireOrder; notional: Decimal; estimatedPrice: Decimal } {
  const { sizeDecimals, side, kind, reduceOnly } = input
  const isBuy = side === 'buy'
  const trigger = kind === 'tp' || kind === 'sl'
  const triggerPrice = trigger ? checkPrice(input.price, sizeDecimals) : undefined
  if (kind === 'market' && !input.reference) throw new OrderInputError('book_unavailable')
  const orderPrice = kind === 'market'
    ? marketLimit(input.reference!, input.slippage, side, sizeDecimals)
    : checkPrice((trigger && input.triggerLimit) || input.price, sizeDecimals)
  const estimatedPrice = kind === 'market' ? positive(input.reference!) : orderPrice
  const amount = positive(input.amount)
  const size = input.amountUnit === 'base' ? amount : amount.div(orderPrice).toDecimalPlaces(sizeDecimals, Decimal.ROUND_DOWN)
  if (size.lte(0) || size.dp() > sizeDecimals) throw new OrderInputError('size_precision')
  if (trigger && !reduceOnly) throw new OrderInputError('invalid_reduce')
  if (reduceOnly) {
    const position = new Decimal(input.positionSize ?? 0)
    if (position.isZero() || (position.isPositive() === isBuy) || size.gt(position.abs())) {
      throw new OrderInputError('invalid_reduce')
    }
    if (triggerPrice) {
      if (!input.reference) throw new OrderInputError('book_unavailable')
      const mark = positive(input.reference)
      const above = kind === 'tp' ? position.isPositive() : position.isNegative()
      if (above ? !triggerPrice.gt(mark) : !triggerPrice.lt(mark)) throw new OrderInputError('trigger_side')
    }
  }
  const notional = size.mul(estimatedPrice)
  // Reduce-only closing orders can be subject to exchange-specific exemptions.
  if (!reduceOnly && notional.lt(MinOrder)) throw new OrderInputError('minimum_notional')
  const type: WireOrder['t'] = trigger && triggerPrice
    ? { trigger: { triggerPx: triggerPrice.toFixed(), tpsl: kind, isMarket: false } }
    : { limit: { tif: kind === 'market' ? 'Ioc' : input.tif } }
  return {
    order: { a: input.assetId, b: isBuy, p: orderPrice.toFixed(), s: size.toFixed(), r: reduceOnly, t: type, c: input.clientId },
    notional,
    estimatedPrice,
  }
}

export function newClientId(): `0x${string}` {
  return `0x${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}
