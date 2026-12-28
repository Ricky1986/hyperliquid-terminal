<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Decimal from 'decimal.js'
import { useMarket } from '../stores/market'
import { useAccount } from '../stores/account'
import { useTrading } from '../stores/trading'
import { info } from '../exchange/hyperliquid'
import { makeOrder, type OrderKind, type WireOrder } from '../exchange/order'
import { asPercent, formatNumber } from '../format'

const props = defineProps<{ lang: 'zh' | 'en' }>()
const t = (zh: string, en: string) => props.lang === 'zh' ? zh : en
const market = useMarket()
const account = useAccount()
const trading = useTrading()
const positions = computed(() => account.snapshot?.assetPositions.map(({ position }) => position) ?? [])
type Position = typeof positions.value[number]
const dialog = ref<HTMLDialogElement>()
const selected = ref('')
const position = computed(() => positions.value.find((row) => row.coin === selected.value))
const amount = ref('')
const kind = ref<OrderKind>('market')
const price = ref('')
const triggerLimit = ref('')
const slippage = ref('0.5')
const error = ref('')
const loading = ref(false)

function open(row: Position, orderKind: OrderKind) {
  selected.value = row.coin
  amount.value = new Decimal(row.szi).abs().toFixed()
  kind.value = orderKind
  price.value = ''
  triggerLimit.value = ''
  error.value = ''
  dialog.value?.showModal()
}
watch(() => account.address, () => dialog.value?.close())

function mark(symbol: string) {
  return symbol === market.symbol ? market.activeContext?.markPx : market.markPrices[symbol]
}

async function closingOrder(row: Position, closingKind: OrderKind, quantity: string) {
  const asset = market.markets.find((meta) => meta.symbol === row.coin)
  if (!asset) throw new Error(t('缺少合约元数据', 'Market metadata unavailable') + ' · ' + row.coin)
  const side = new Decimal(row.szi).gt(0) ? 'sell' : 'buy'
  let reference: string | undefined
  if (closingKind === 'market') {
    const book = await info.l2Book({ coin: row.coin })
    if (book && Date.now() - book.time < 10_000) reference = book.levels[side === 'buy' ? 1 : 0][0]?.px
  } else if (closingKind === 'tp' || closingKind === 'sl') {
    const [meta, contexts] = await info.metaAndAssetCtxs()
    reference = contexts[meta.universe.findIndex((asset) => asset.name === row.coin)]?.markPx
  }
  return makeOrder({
    assetId: asset.assetId, sizeDecimals: asset.sizeDecimals, side, kind: closingKind, tif: 'Gtc',
    amount: quantity, amountUnit: 'base', price: price.value, triggerLimit: triggerLimit.value, reference, slippage: slippage.value,
    reduceOnly: true, positionSize: row.szi,
  }).order
}

async function closeOne() {
  const row = position.value
  const user = account.address
  if (!row || loading.value || trading.busy || !account.canTrade) return
  loading.value = true
  error.value = ''
  const orderKind = kind.value
  try {
    const order = await closingOrder(row, orderKind, amount.value)
    if (user !== account.address) return
    const action = orderKind === 'tp' || orderKind === 'sl' ? orderKind.toUpperCase() : t('确认平仓', 'Confirm close')
    const detail = 'trigger' in order.t ? '\n' + t('触发价', 'Trigger price') + ' ' + order.t.trigger.triggerPx : ''
    const submitted = await trading.order(action + '\n' + row.coin + ' ' + order.s + ' @ ' + order.p + detail, [order])
    if (!submitted) return
    const result = trading.notice
    if (result?.kind === 'error') error.value = result.message
    if (result?.kind === 'order') {
      const status = result.statuses[0]
      if (typeof status === 'object' && 'error' in status) error.value = status.error
      else dialog.value?.close()
    }
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
  finally { loading.value = false }
}

async function closeAll() {
  const user = account.address
  const rows = [...positions.value]
  if (!rows.length || loading.value || trading.busy || !account.canTrade) return
  loading.value = true
  error.value = ''
  try {
    const batch: WireOrder[] = []
    for (const row of rows) {
      batch.push(await closingOrder(row, 'market', new Decimal(row.szi).abs().toFixed()))
    }
    if (user !== account.address) return
    const summary = rows.map((row, i) => row.coin + ' ' + batch[i].s + ' @ ' + batch[i].p).join('\n')
    await trading.order(t('确认市价平掉全部仓位，滑点上限', 'Confirm closing all positions, max slippage') + ' ' + slippage.value + '%\n' + summary, batch)
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
  finally { loading.value = false }
}
</script>

<template>
  <div v-if="positions.length" class="history-tools">
    <button class="action" :disabled="!account.canTrade || loading || trading.busy" @click="closeAll">{{ t('市价全平', 'Market close all') }}</button>
    <small v-if="error && !dialog?.open" class="wallet-error">{{ error }}</small>
  </div>
  <table v-if="positions.length" class="data-table">
    <thead><tr>
      <th>{{ t('合约', 'Market') }}</th><th>{{ t('方向', 'Side') }}</th><th>{{ t('数量', 'Size') }}</th>
      <th>{{ t('开仓价', 'Entry') }}</th><th>{{ t('标记价', 'Mark') }}</th><th>{{ t('强平价', 'Liquidation') }}</th>
      <th>{{ t('杠杆', 'Leverage') }}</th><th>{{ t('保证金', 'Margin') }}</th><th>{{ t('浮动盈亏', 'Unrealized PnL') }}</th><th>{{ t('操作', 'Actions') }}</th>
    </tr></thead>
    <tbody><tr v-for="row in positions" :key="row.coin">
      <td>{{ row.coin }}</td>
      <td :class="new Decimal(row.szi).gt(0) ? 'up' : 'down'">{{ new Decimal(row.szi).gt(0) ? t('多', 'Long') : t('空', 'Short') }}</td>
      <td>{{ formatNumber(new Decimal(row.szi).abs().toFixed()) }}</td><td>{{ formatNumber(row.entryPx) }}</td>
      <td>{{ formatNumber(mark(row.coin)) }}</td><td>{{ formatNumber(row.liquidationPx) }}</td>
      <td>{{ row.leverage.value }}× <small>{{ row.leverage.type === 'cross' ? t('全仓', 'Cross') : t('逐仓', 'Isolated') }}</small></td>
      <td>{{ formatNumber(row.marginUsed, 2) }}</td>
      <td :class="new Decimal(row.unrealizedPnl).gte(0) ? 'up' : 'down'">{{ formatNumber(row.unrealizedPnl, 2) }} ({{ asPercent(new Decimal(row.returnOnEquity), true) }})</td>
      <td class="row-actions">
        <button :disabled="!account.canTrade || trading.busy" @click="open(row, 'market')">{{ t('平仓', 'Close') }}</button>
        <button :disabled="!account.canTrade || trading.busy" @click="open(row, 'tp')">TP / SL</button>
      </td>
    </tr></tbody>
  </table>
  <p v-else class="empty">{{ account.address ? t('暂无持仓', 'No open positions') : t('连接钱包以查看持仓', 'Connect a wallet to see positions') }}</p>
  <dialog ref="dialog" class="wallet-dialog">
    <div class="panel-heading"><h2>{{ position?.coin }} · {{ t('仓位管理', 'Manage position') }}</h2><form method="dialog"><button class="close" :aria-label="t('关闭', 'Close')">×</button></form></div>
    <form class="trade-form" @submit.prevent="closeOne">
      <label>{{ t('订单类型', 'Order type') }}
        <select v-model="kind"><option value="market">{{ t('市价平仓', 'Market close') }}</option><option value="limit">{{ t('限价平仓', 'Limit close') }}</option><option value="tp">{{ t('止盈限价', 'Take profit limit') }}</option><option value="sl">{{ t('止损限价', 'Stop loss limit') }}</option></select>
      </label>
      <label>{{ t('数量', 'Size') }}<input v-model.trim="amount" inputmode="decimal"></label>
      <label v-if="kind === 'market'">{{ t('滑点上限 (%)', 'Max slippage (%)') }}<input v-model.trim="slippage" inputmode="decimal"></label>
      <label v-else>{{ kind === 'limit' ? t('委托价格', 'Limit price') : t('触发价格', 'Trigger price') }}<input v-model.trim="price" inputmode="decimal"></label>
      <label v-if="kind === 'tp' || kind === 'sl'">{{ t('委托价格', 'Limit price') }}<input v-model.trim="triggerLimit" inputmode="decimal" :placeholder="t('默认使用触发价格', 'Defaults to trigger price')"></label>
      <p v-if="error" class="wallet-error" role="status">{{ error }}</p>
      <button class="action primary" :disabled="!position || !account.canTrade || loading || trading.busy">{{ t('确认', 'Review') }}</button>
    </form>
  </dialog>
</template>
