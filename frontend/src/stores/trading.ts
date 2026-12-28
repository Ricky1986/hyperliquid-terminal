import type { ExchangeClient } from '@nktkas/hyperliquid'
import { HttpRequestError } from '@nktkas/hyperliquid'
import { ApiRequestError, type OrderParameters, type OrderResponse } from '@nktkas/hyperliquid/api/exchange'
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import Decimal from 'decimal.js'
import type { Address } from 'viem'
import { network } from '../config/network'
import { info } from '../exchange/hyperliquid'
import { newClientId, type WireOrder } from '../exchange/order'
import { useAccount } from './account'
import { useWallet } from './wallet'

type OrderClient = Pick<ExchangeClient, 'order' | 'cancel' | 'batchModify' | 'updateLeverage'>
type ActionOptions = { vaultAddress?: Address; expiresAfter: number }
type TradeResult = OrderResponse['response']['data']['statuses'][number]
type CancelResult = 'success' | { error: string }
type Notice = { kind: 'order'; statuses: TradeResult[]; orders: WireOrder[] }
  | { kind: 'cancel'; statuses: CancelResult[] }
  | { kind: 'leverage' }
  | { kind: 'error'; message: string }
  | { kind: 'reconciled'; statuses: string[] }

export const useTrading = defineStore('trading', () => {
  const account = useAccount()
  const wallet = useWallet()
  const busy = ref(false)
  const notice = shallowRef<Notice>()
  const unresolved = shallowRef<{ user: Address; ids: `0x${string}`[]; until: number }>()
  const revision = ref(0)

  async function submit(
    prompt: string, orders: WireOrder[],
    send: (client: OrderClient, options: ActionOptions, orders: WireOrder[]) => Promise<Notice>,
  ) {
    if (busy.value) return false
    if (unresolved.value && orders.length) {
      notice.value = { kind: 'error', message: 'order_unknown' }
      return false
    }
    const owner = wallet.address
    const user = account.address
    if (!owner || !user || !account.canTrade) {
      notice.value = { kind: 'error', message: 'wallet_address_mismatch' }
      return false
    }
    if (!window.confirm(prompt + '\n' + network + ' · ' + user)) return false
    busy.value = true
    notice.value = undefined
    const withIds = orders.map((order) => ({ ...order, c: newClientId() }))
    const until = Date.now() + 90_000
    try {
      const client = wallet.tradeClient(owner)
      const options = { vaultAddress: user.toLowerCase() === owner.toLowerCase() ? undefined : user, expiresAfter: until }
      notice.value = await send(client, options, withIds)
    } catch (reason) {
      if (reason instanceof HttpRequestError && withIds.length && (!reason.response || reason.response.status >= 500)) {
        unresolved.value = { user, ids: withIds.map((order) => order.c), until }
      }
      notice.value = { kind: 'error', message: reason instanceof Error ? reason.message : String(reason) }
    } finally {
      revision.value++
      account.refreshActive()
      busy.value = false
    }
    return true
  }

  async function order(prompt: string, orders: WireOrder[], grouping: OrderParameters['grouping'] = 'na') {
    return submit(prompt, orders, async (client, options, withIds) => {
      try {
        const { response } = await client.order({ orders: withIds, grouping }, options)
        return { kind: 'order', statuses: response.data.statuses, orders: withIds }
      } catch (reason) {
        if (reason instanceof ApiRequestError) {
          const returned = reason.response as { response?: { type?: string; data?: { statuses?: TradeResult[] } } }
          const statuses = returned.response?.data?.statuses
          if (returned.response?.type === 'order' && Array.isArray(statuses)) return { kind: 'order', statuses, orders: withIds }
        }
        throw reason
      }
    })
  }

  async function cancel(prompt: string, cancels: { a: number; o: number }[]) {
    if (!cancels.length) return
    await submit(prompt, [], async (client, options) => {
      try {
        const { response } = await client.cancel({ cancels }, options)
        return { kind: 'cancel', statuses: response.data.statuses }
      } catch (reason) {
        if (reason instanceof ApiRequestError) {
          const returned = reason.response as { response?: { type?: string; data?: { statuses?: CancelResult[] } } }
          const statuses = returned.response?.data?.statuses
          if (returned.response?.type === 'cancel' && Array.isArray(statuses)) return { kind: 'cancel', statuses }
        }
        throw reason
      }
    })
  }

  async function modify(prompt: string, oid: number, order: WireOrder) {
    return submit(prompt, [order], async (client, options, [updated]) => {
      const { response } = await client.batchModify({ modifies: [{ oid, order: updated }] }, options)
      return { kind: 'order', statuses: response.data.statuses, orders: [updated] }
    })
  }

  async function leverage(prompt: string, asset: number, isCross: boolean, value: number) {
    await submit(prompt, [], async (client, options) => {
      await client.updateLeverage({ asset, isCross, leverage: value }, options)
      return { kind: 'leverage' }
    })
  }

  async function reconcile() {
    const pending = unresolved.value
    if (!pending || busy.value) return
    busy.value = true
    try {
      const results = await Promise.all(pending.ids.map((oid) => info.orderStatus({ oid, user: pending.user })))
      if (results.some((result) => result.status !== 'order') && Date.now() <= pending.until + 5_000) {
        notice.value = { kind: 'error', message: 'order_unknown' }
        return
      }
      notice.value = { kind: 'reconciled', statuses: results.map((result) => result.status === 'order' ? result.order.status : result.status) }
      unresolved.value = undefined
      revision.value++
    } catch (reason) {
      notice.value = { kind: 'error', message: reason instanceof Error ? reason.message : String(reason) }
    } finally { busy.value = false }
  }

  function isPartial(status: TradeResult, order?: WireOrder) {
    return Boolean(order && typeof status === 'object' && 'filled' in status && new Decimal(status.filled.totalSz).lt(order.s))
  }

  return { busy, notice, unresolved, revision, order, cancel, modify, leverage, reconcile, isPartial }
})
