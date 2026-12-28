<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Decimal from 'decimal.js'
import { useHistory } from '../stores/history'
import { useAccount } from '../stores/account'
import { useMarket } from '../stores/market'
import { useTrading } from '../stores/trading'
import { asPercent, formatNumber } from '../format'
import { makeOrder, type TimeInForce } from '../exchange/order'
import Positions from './Positions.vue'

const props = defineProps<{ lang: 'zh' | 'en' }>()
const t = (zh: string, en: string) => props.lang === 'zh' ? zh : en
const history = useHistory()
const account = useAccount()
const market = useMarket()
const trading = useTrading()
const tabs = ['positions', 'open', 'orders', 'fills', 'fundings'] as const
const tab = ref<typeof tabs[number]>('positions')
const shown = ref(75)
const names = computed(() => ({
  positions: t('当前持仓', 'Positions'), open: t('当前委托', 'Open orders'), orders: t('历史订单', 'Order history'),
  fills: t('历史成交', 'Fills'), fundings: t('资金费记录', 'Funding'),
}))
const assets = computed(() => new Map(market.markets.map((asset) => [asset.symbol, asset])))
const total = computed(() => tab.value === 'positions' ? 0 : history[tab.value].length)
const count = computed(() => total.value === 0 ? '' : ' ' + total.value)
watch([tab, () => account.address], () => { shown.value = 75 })
const dayTime = computed(() => new Intl.DateTimeFormat(props.lang, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }))
const time = (stamp: number) => dayTime.value.format(stamp)
const side = (value: string) => value === 'B' ? t('买入', 'Buy') : t('卖出', 'Sell')
const empty = computed(() => account.address ? t('暂无记录', 'No records') : t('连接钱包以查看账户记录', 'Connect a wallet to see activity'))
const openRows = computed(() => history.open.slice(0, shown.value).map((order) => {
  const size = Decimal.max(0, new Decimal(order.origSz).minus(order.sz)).toFixed()
  return { order, status: order.isTrigger ? t('等待触发', 'Waiting to trigger') : t('挂单', 'Open'),
    timestamp: order.timestamp, size, execution: history.execution(order.oid, size) }
}))
const historyRows = computed(() => history.orders.slice(0, shown.value).map(({ order, status, statusTimestamp }) => {
  const size = status === 'filled' ? order.origSz : Decimal.max(0, new Decimal(order.origSz).minus(order.sz)).toFixed()
  const execution = history.execution(order.oid, size)
  return { order, size, status, timestamp: statusTimestamp, execution }
}))
const rows = computed(() => tab.value === 'open' ? openRows.value : historyRows.value)
const cancellable = computed(() => history.open.flatMap((order) => {
  const asset = assets.value.get(order.coin)
  return asset ? [{ a: asset.assetId, o: order.oid }] : []
}))

function cancel(oid?: number) {
  const batch = oid === undefined ? cancellable.value : cancellable.value.filter((row) => row.o === oid)
  const prompt = oid === undefined ? t('确认撤销这批委托', 'Confirm canceling these orders') + ' · ' + batch.length : t('确认撤单', 'Confirm cancellation') + ' #' + oid
  void trading.cancel(prompt, batch)
}

const dialog = ref<HTMLDialogElement>()
const modifying = ref<number>()
const price = ref('')
const size = ref('')
const error = ref('')
type OpenOrder = typeof history.open[number]
function editable(order: OpenOrder) {
  return !order.isTrigger && order.children.length === 0 && assets.value.has(order.coin) && ['Gtc', 'Alo'].includes(order.tif ?? '')
}
function edit(order: OpenOrder) {
  modifying.value = order.oid
  price.value = order.limitPx
  size.value = order.sz
  error.value = ''
  dialog.value?.showModal()
}
watch(() => account.address, () => dialog.value?.close())
async function modify() {
  const previous = history.open.find((order) => order.oid === modifying.value)
  if (!previous || !editable(previous)) { error.value = t('该订单已发生变化', 'This order has changed'); return }
  const asset = assets.value.get(previous.coin)
  if (!asset) return
  const position = account.snapshot?.assetPositions.find(({ position }) => position.coin === previous.coin)?.position
  try {
    const { order } = makeOrder({
      assetId: asset.assetId, sizeDecimals: asset.sizeDecimals, side: previous.side === 'B' ? 'buy' : 'sell',
      kind: 'limit', tif: previous.tif as TimeInForce, amount: size.value, amountUnit: 'base',
      price: price.value, slippage: '0.5', reduceOnly: previous.reduceOnly, positionSize: position?.szi,
    })
    const submitted = await trading.modify(t('确认修改委托', 'Confirm order change') + ' #' + previous.oid + '\n' + order.s + ' ' + previous.coin + ' @ ' + order.p, previous.oid, order)
    if (!submitted) return
    if (trading.notice?.kind === 'order') dialog.value?.close()
    else if (trading.notice?.kind === 'error') error.value = trading.notice.message
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
}
</script>

<template>
  <section class="panel activity">
    <div class="tabs">
      <button v-for="name in tabs" :key="name" :class="{ active: tab === name }" @click="tab = name">{{ names[name] }}{{ name === tab ? count : '' }}</button>
    </div>
    <div v-if="history.partial" class="history-tools" role="status">{{ t('部分账户记录加载失败', 'Some account records failed to load') }} <button class="action" @click="account.refresh">{{ t('重试', 'Retry') }}</button></div>
    <Positions v-if="tab === 'positions'" :lang="lang" />
    <template v-else-if="tab === 'open' || tab === 'orders'">
      <div v-if="tab === 'open' && cancellable.length" class="history-tools">
        <button class="action" :disabled="!account.canTrade || trading.busy" @click="cancel()">{{ t('批量撤单', 'Cancel orders') }} ({{ cancellable.length }})</button>
      </div>
      <table v-if="rows.length" class="data-table">
        <thead><tr>
          <th>{{ t('时间', 'Time') }}</th><th>{{ t('合约', 'Market') }}</th><th>{{ t('类型', 'Type') }}</th><th>{{ t('方向', 'Side') }}</th>
          <th>{{ t('委托价', 'Price') }}</th><th>{{ t('已成交 / 委托', 'Filled / Size') }}</th><th>{{ t('成交均价', 'Average fill') }}</th>
          <th>{{ t('手续费', 'Fee') }}</th><th>{{ t('状态', 'Status') }}</th><th v-if="tab === 'open'">{{ t('操作', 'Actions') }}</th>
        </tr></thead>
        <tbody><tr v-for="item in rows" :key="item.order.oid">
          <td>{{ time(item.timestamp) }}</td><td>{{ item.order.coin }}</td><td>{{ item.order.orderType }}</td><td :class="item.order.side === 'B' ? 'up' : 'down'">{{ side(item.order.side) }}</td>
          <td>{{ formatNumber(item.order.limitPx) }}</td><td>{{ formatNumber(item.size) }} / {{ formatNumber(item.order.origSz) }}</td>
          <td>{{ formatNumber(item.execution?.avgPx) }}</td><td>{{ item.execution?.fees ?? '—' }}</td><td>{{ item.status }}</td>
          <td v-if="tab === 'open'" class="row-actions">
            <button v-if="editable(item.order)" :disabled="!account.canTrade || trading.busy" @click="edit(item.order)">{{ t('修改', 'Edit') }}</button>
            <button v-if="assets.has(item.order.coin)" :disabled="!account.canTrade || trading.busy" @click="cancel(item.order.oid)">{{ t('撤单', 'Cancel') }}</button>
          </td>
        </tr></tbody>
      </table>
      <p v-else class="empty">{{ empty }}</p>
    </template>
    <template v-else-if="tab === 'fills'">
      <table v-if="history.fills.length" class="data-table">
        <thead><tr><th>{{ t('时间', 'Time') }}</th><th>{{ t('合约', 'Market') }}</th><th>{{ t('方向', 'Side') }}</th><th>{{ t('成交价', 'Price') }}</th><th>{{ t('数量', 'Size') }}</th><th>{{ t('手续费', 'Fee') }}</th><th>{{ t('已实现盈亏', 'Realized PnL') }}</th><th>{{ t('订单号', 'Order ID') }}</th></tr></thead>
        <tbody><tr v-for="fill in history.fills.slice(0, shown)" :key="fill.time + ':' + fill.coin + ':' + fill.tid">
          <td>{{ time(fill.time) }}</td><td>{{ fill.coin }}</td><td :class="fill.side === 'B' ? 'up' : 'down'">{{ side(fill.side) }}</td>
          <td>{{ formatNumber(fill.px) }}</td><td>{{ formatNumber(fill.sz) }}</td><td>{{ formatNumber(fill.fee) }} {{ fill.feeToken }}</td><td>{{ formatNumber(fill.closedPnl) }}</td><td>{{ fill.oid }}</td>
        </tr></tbody>
      </table><p v-else class="empty">{{ empty }}</p>
    </template>
    <template v-else>
      <table v-if="history.fundings.length" class="data-table">
        <thead><tr><th>{{ t('时间', 'Time') }}</th><th>{{ t('合约', 'Market') }}</th><th>{{ t('金额', 'Amount') }}</th><th>{{ t('持仓', 'Position') }}</th><th>{{ t('费率', 'Rate') }}</th></tr></thead>
        <tbody><tr v-for="entry in history.fundings.slice(0, shown)" :key="entry.time + ':' + entry.coin">
          <td>{{ time(entry.time) }}</td><td>{{ entry.coin }}</td><td>{{ formatNumber(entry.usdc) }} USDC</td><td>{{ formatNumber(entry.szi) }}</td><td>{{ asPercent(new Decimal(entry.fundingRate), false, 5) }}</td>
        </tr></tbody>
      </table><p v-else class="empty">{{ empty }} · {{ t('最近 30 天', 'Last 30 days') }}</p>
    </template>
    <div v-if="shown < total" class="history-tools"><button class="action" @click="shown += 75">{{ t('显示更多', 'Show more') }}</button></div>
    <dialog ref="dialog" class="wallet-dialog">
      <div class="panel-heading"><h2>{{ t('修改委托', 'Edit order') }} #{{ modifying }}</h2><form method="dialog"><button class="close" :aria-label="t('关闭', 'Close')">×</button></form></div>
      <form class="trade-form" @submit.prevent="modify">
        <label>{{ t('价格', 'Price') }}<input v-model.trim="price" inputmode="decimal"></label>
        <label>{{ t('数量', 'Size') }}<input v-model.trim="size" inputmode="decimal"></label>
        <p v-if="error" class="wallet-error">{{ error }}</p>
        <button class="action primary" :disabled="!account.canTrade || trading.busy">{{ t('确认', 'Review') }}</button>
      </form>
    </dialog>
  </section>
</template>
