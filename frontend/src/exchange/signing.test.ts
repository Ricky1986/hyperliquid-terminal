import { expect, it } from 'vitest'
import { order, type OrderRequest } from '@nktkas/hyperliquid/api/exchange'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { makeOrder, newClientId } from './order'

it('signs the validated IOC order and allocates distinct nonces without a network request', async () => {
  const submitted: OrderRequest[] = []
  const transport = {
    isTestnet: true,
    async request<T>(endpoint: string, body: unknown): Promise<T> {
      expect(endpoint).toBe('exchange')
      submitted.push(body as OrderRequest)
      return { status: 'ok', response: { type: 'order', data: { statuses: ['waitingForFill'] } } } as T
    },
  }
  const wallet = privateKeyToAccount(generatePrivateKey())
  const options = { expiresAfter: Date.now() + 90_000 }
  const prepared = () => makeOrder({
    assetId: 0, sizeDecimals: 5, side: 'sell', kind: 'market', tif: 'Gtc',
    amount: '0.001', amountUnit: 'base', price: '', reference: '100000',
    slippage: '0.5', reduceOnly: true, positionSize: '0.001', clientId: newClientId(),
  }).order
  await Promise.all([
    order({ wallet, transport }, { orders: [prepared()] }, options),
    order({ wallet, transport }, { orders: [prepared()] }, options),
  ])
  expect(submitted).toHaveLength(2)
  expect(new Set(submitted.map((message) => message.nonce)).size).toBe(2)
  expect(new Set(submitted.map((message) => message.action.orders[0].c)).size).toBe(2)
  for (const message of submitted) {
    expect(message.signature.r).toMatch(/^0x[0-9a-f]{64}$/i)
    expect(message.signature.s).toMatch(/^0x[0-9a-f]{64}$/i)
    expect(message.expiresAfter).toBe(options.expiresAfter)
    expect(message.action.orders[0]).toMatchObject({ p: '99500', r: true, t: { limit: { tif: 'Ioc' } } })
  }
})
