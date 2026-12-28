import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import Decimal from 'decimal.js'
import { info } from '../exchange/hyperliquid'
import type { Stream } from '../exchange/market'
import { useAccount } from './account'
import { useTrading } from './trading'

type Orders = Awaited<ReturnType<typeof info.frontendOpenOrders>>
type History = Awaited<ReturnType<typeof info.historicalOrders>>
type Fills = Awaited<ReturnType<typeof info.userFills>>
type Funding = Pick<Awaited<ReturnType<typeof info.userFunding>>[number]['delta'], 'coin' | 'usdc' | 'szi' | 'fundingRate'> & { time: number }

function merge<T extends { time: number }>(old: T[], fresh: T[], key: (entry: T) => string) {
  return [...new Map([...old, ...fresh].map((entry) => [key(entry), entry])).values()]
    .sort((a, b) => b.time - a.time).slice(0, 2000)
}

export const useHistory = defineStore('history', () => {
  const account = useAccount()
  const trading = useTrading()
  const open = shallowRef<Orders>([])
  const orders = shallowRef<History>([])
  const fills = shallowRef<Fills>([])
  const fundings = shallowRef<Funding[]>([])
  const partial = ref(false)

  watch([() => account.address, () => account.revision, () => trading.revision], ([user], [oldUser], onCleanup) => {
    if (user !== oldUser) {
      open.value = []
      orders.value = []
      fills.value = []
      fundings.value = []
    }
    partial.value = false
    if (!user) return
    const controller = new AbortController()
    const { signal } = controller
    let historyTimer: number | undefined
    let openReceived = false
    onCleanup(() => { controller.abort(); clearTimeout(historyTimer) })

    const fail = () => { if (!signal.aborted) partial.value = true }
    const read = <T>(request: Promise<T>, apply: (data: T) => void) => {
      void request.then((data) => { if (!signal.aborted) apply(data) }).catch(fail)
    }
    const subscribe = <T>(stream: Stream<T>, listener: (event: T) => void) => {
      void stream((event) => { if (!signal.aborted) listener(event) }, signal).then((handle) => {
        const unsubscribe = () => { void handle.unsubscribe().catch(() => {}) }
        if (signal.aborted) unsubscribe()
        else signal.addEventListener('abort', unsubscribe, { once: true })
      }).catch(fail)
    }
    const updateFills = (data: Fills) => { fills.value = merge(fills.value, data, (fill) => fill.time + ':' + fill.coin + ':' + fill.tid) }
    const updateFunding = (data: Funding[]) => { fundings.value = merge(fundings.value, data, (entry) => entry.time + ':' + entry.coin) }
    const readOrders = () => read(info.historicalOrders({ user }, signal), (data) => { orders.value = data })
    read(info.frontendOpenOrders({ user }, signal), (data) => { if (!openReceived) open.value = data })
    readOrders()
    read(info.userFills({ user }, signal), updateFills)
    read(info.userFunding({ user, startTime: Date.now() - 30 * 86400000 }, signal), (data) => updateFunding(data.map(({ time, delta }) => ({ time, ...delta }))))
    const stream = account.getAdapter()
    subscribe(stream.openOrders(user), ({ orders }) => { openReceived = true; open.value = orders })
    subscribe(stream.orderUpdates(user), () => {
      if (historyTimer !== undefined) return
      historyTimer = window.setTimeout(() => { historyTimer = undefined; readOrders() }, 1500)
    })
    subscribe(stream.fills(user), ({ fills }) => updateFills(fills))
    subscribe(stream.fundings(user), ({ fundings }) => updateFunding(fundings))
  }, { immediate: true })

  const aggregate = new Map<number, { amount: Decimal; notional: Decimal; fees: Map<string, Decimal> }>()
  watch(fills, (entries) => {
    aggregate.clear()
    for (const fill of entries) {
      const row = aggregate.get(fill.oid) ?? { amount: new Decimal(0), notional: new Decimal(0), fees: new Map() }
      row.amount = row.amount.plus(fill.sz)
      row.notional = row.notional.plus(new Decimal(fill.sz).mul(fill.px))
      row.fees.set(fill.feeToken, (row.fees.get(fill.feeToken) ?? new Decimal(0)).plus(fill.fee))
      aggregate.set(fill.oid, row)
    }
  }, { flush: 'sync' })
  function execution(oid: number, expected?: string) {
    // Track the fills ref so consumers refresh after the aggregate is rebuilt.
    if (!fills.value.length) return undefined
    const row = aggregate.get(oid)
    if (!row || row.amount.isZero() || (expected !== undefined && !row.amount.eq(expected))) return undefined
    return { avgPx: row.notional.div(row.amount).toFixed(), fees: [...row.fees].map(([token, amount]) => amount.toFixed() + ' ' + token).join(' + ') }
  }

  return { open, orders, fills, fundings, partial, execution }
})
