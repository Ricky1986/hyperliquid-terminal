<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Decimal from 'decimal.js'
import { useMarket } from '../stores/market'
import { useAccount } from '../stores/account'
import { useTrading } from '../stores/trading'
import { useWallet } from '../stores/wallet'
import { asPercent, formatNumber } from '../format'
import { makeOrder, type Direction, type OrderKind, type TimeInForce } from '../exchange/order'

const props = defineProps<{ lang: 'zh' | 'en' }>()
const zh = computed(() => props.lang === 'zh')
const t = (zhText: string, enText: string) => zh.value ? zhText : enText
const market = useMarket()
const account = useAccount()
const wallet = useWallet()
const trading = useTrading()
const side = ref<Direction>('buy')
const kind = ref<OrderKind>('limit')
const tif = ref<TimeInForce>('Gtc')
const price = ref('')
const triggerLimit = ref('')
const amount = ref('')
const unit = ref<'base' | 'quote'>('base')
const slippage = ref('0.5')
const reduce = ref(false)
const attempted = ref(false)
const submitError = ref('')
const leverage = ref(1)
const mode = ref<'cross' | 'isolated'>('cross')
const trigger = computed(() => kind.value === 'tp' || kind.value === 'sl')
const position = computed(() => account.snapshot?.assetPositions.find(({ position }) => position.coin === market.symbol)?.position)
const active = computed(() => account.active?.coin === market.symbol ? account.active : undefined)
const fee = computed(() => {
  const fees = account.fees
  if (fees) return new Decimal(kind.value === 'limit' && tif.value === 'Alo' ? fees.userAddRate : fees.userCrossRate)
})
const maxSize = computed(() => (reduce.value || trigger.value) && position.value
  ? new Decimal(position.value.szi).abs()
  : new Decimal(active.value?.maxTradeSzs[side.value === 'buy' ? 0 : 1] ?? 0))

watch(() => market.symbol, () => { price.value = ''; triggerLimit.value = ''; amount.value = ''; attempted.value = false })
watch(() => active.value?.leverage, (value) => {
  leverage.value = value?.value ?? 1
  mode.value = value?.type ?? (market.market?.crossAllowed === false ? 'isolated' : 'cross')
}, { immediate: true })
watch(kind, () => {
  if (!trigger.value) return
  reduce.value = true
  if (position.value) side.value = new Decimal(position.value.szi).gt(0) ? 'sell' : 'buy'
})

function selectFraction(percent: number) {
  const asset = market.market
  if (!asset || maxSize.value.lte(0)) return
  unit.value = 'base'
  amount.value = maxSize.value.mul(percent / 100).toDecimalPlaces(asset.sizeDecimals, Decimal.ROUND_DOWN).toFixed()
}

function prepare() {
  const asset = market.market
  if (!asset) throw new Error('market_unavailable')
  const book = market.book
  const best = book && Date.now() - book.time < 10_000 ? book.levels[side.value === 'buy' ? 1 : 0][0]?.px : undefined
  return makeOrder({
    assetId: asset.assetId, sizeDecimals: asset.sizeDecimals, side: side.value, kind: kind.value, tif: tif.value,
    amount: amount.value, amountUnit: unit.value, price: price.value, triggerLimit: triggerLimit.value,
    reference: trigger.value ? market.activeContext?.markPx : best,
    slippage: slippage.value, reduceOnly: reduce.value || trigger.value, positionSize: position.value?.szi,
  })
}

const preview = computed(() => {
  try { return { data: prepare() } }
  catch (reason) { return { error: reason instanceof Error ? reason.message : String(reason) } }
})

const errors: Record<string, [string, string]> = {
  market_unavailable: ['行情尚未加载', 'Market is unavailable'],
  invalid_number: ['请输入大于零的有效数值', 'Enter a valid positive number'],
  price_precision: ['价格不符合该合约的精度', 'Price does not meet the market tick rules'],
  size_precision: ['数量不符合该合约的精度', 'Size does not meet the market lot rules'],
  minimum_notional: ['开仓委托至少需要 10 USDC', 'Opening orders require at least 10 USDC'],
  book_unavailable: ['缺少最新的盘口或标记价格', 'Fresh order book or mark price unavailable'],
  invalid_slippage: ['滑点须大于 0 且不超过 5%', 'Slippage must be greater than 0% and at most 5%'],
  slippage_precision: ['当前精度无法满足滑点上限', 'Market tick cannot satisfy the slippage limit'],
  invalid_reduce: ['只减仓方向或数量超过当前仓位', 'Reduce-only side or size conflicts with the position'],
  trigger_side: ['触发价格在标记价格的错误一侧', 'Trigger price is on the wrong side of mark price'],
  order_unknown: ['交易结果待确认，请先查询订单', 'Order outcome unknown. Check status first.'],
  wallet_address_mismatch: ['请连接有交易权限的账户', 'Connect the wallet authorized to trade this account'],
}
function readable(error?: string) {
  if (!error) return ''
  return errors[error]?.[zh.value ? 0 : 1] ?? error
}
function submit() {
  attempted.value = true
  submitError.value = ''
  if (!account.canTrade) return
  let order
  try { ({ order } = prepare()) }
  catch (reason) { submitError.value = reason instanceof Error ? reason.message : String(reason); return }
  const label = trigger.value ? kind.value.toUpperCase() : side.value.toUpperCase()
  const detail = 'trigger' in order.t ? '\n' + t('触发价', 'Trigger price') + ' ' + order.t.trigger.triggerPx : ''
  void trading.order(t('确认下单', 'Confirm order') + '\n' + label + ' ' + order.s + ' ' + market.symbol + ' @ ' + order.p + detail, [order])
}
function updateLeverage() {
  const asset = market.market
  if (!asset || !Number.isInteger(leverage.value) || leverage.value < 1 || leverage.value > asset.maxLeverage) return
  if (mode.value === 'cross' && !asset.crossAllowed) return
  void trading.leverage(t('确认修改保证金模式和杠杆', 'Confirm margin mode and leverage') + '\n' + market.symbol + ' · ' + mode.value + ' · ' + leverage.value + '×',
    asset.assetId, mode.value === 'cross', leverage.value)
}
</script>

<template>
  <section class="panel trade-panel">
    <div class="panel-heading"><h2>{{ t('交易', 'Trade') }}</h2><small>{{ market.symbol }} / USDC</small></div>
    <form class="trade-form" @submit.prevent="submit">
      <div class="mode-row">
        <select v-model="mode" :aria-label="t('保证金模式', 'Margin mode')">
          <option value="cross" :disabled="market.market?.crossAllowed === false">{{ t('全仓', 'Cross') }}</option>
          <option value="isolated">{{ t('逐仓', 'Isolated') }}</option>
        </select>
        <input v-model.number="leverage" type="number" min="1" :max="market.market?.maxLeverage ?? 1" :aria-label="t('杠杆', 'Leverage')">
        <button type="button" class="action" :disabled="!account.canTrade || trading.busy" @click="updateLeverage">{{ t('设置', 'Apply') }}</button>
      </div>
      <div class="order-sides">
        <button type="button" class="buy" :aria-pressed="side === 'buy'" @click="side = 'buy'">{{ t('买入 / 做多', 'Buy / Long') }}</button>
        <button type="button" class="sell" :aria-pressed="side === 'sell'" @click="side = 'sell'">{{ t('卖出 / 做空', 'Sell / Short') }}</button>
      </div>
      <label>{{ t('订单类型', 'Order type') }}
        <select v-model="kind">
          <option value="limit">{{ t('限价', 'Limit') }}</option><option value="market">{{ t('市价', 'Market') }}</option>
          <option value="tp">{{ t('止盈限价', 'Take profit limit') }}</option><option value="sl">{{ t('止损限价', 'Stop loss limit') }}</option>
        </select>
      </label>
      <label v-if="kind !== 'market'">{{ trigger ? t('触发价格', 'Trigger price') : t('委托价格', 'Limit price') }}
        <input v-model.trim="price" inputmode="decimal" placeholder="0.00">
      </label>
      <label v-else>{{ t('滑点上限 (%)', 'Max slippage (%)') }}
        <input v-model.trim="slippage" inputmode="decimal">
      </label>
      <label v-if="trigger">{{ t('委托价格', 'Limit price') }}
        <input v-model.trim="triggerLimit" inputmode="decimal" :placeholder="t('默认使用触发价格', 'Defaults to trigger price')">
      </label>
      <label>{{ t('委托数量', 'Order amount') }}
        <span class="amount-row"><input v-model.trim="amount" inputmode="decimal" placeholder="0.00">
          <select v-model="unit" :aria-label="t('数量单位', 'Amount unit')"><option value="base">{{ market.symbol || '—' }}</option><option value="quote">USDC</option></select>
        </span>
      </label>
      <div class="fractions">
        <button v-for="pct in [25, 50, 75, 100]" :key="pct" type="button" :disabled="maxSize.lte(0)" @click="selectFraction(pct)">{{ pct }}%</button>
      </div>
      <div class="order-flags">
        <label><input v-model="reduce" type="checkbox" :disabled="trigger"> Reduce Only</label>
        <select v-if="kind === 'limit'" v-model="tif" :aria-label="t('有效方式', 'Time in force')">
          <option value="Gtc">GTC</option><option value="Ioc">IOC</option><option value="Alo">Post Only</option>
        </select>
      </div>
      <dl class="order-estimates">
        <dt>{{ t('可用余额', 'Available to trade') }}</dt><dd>{{ formatNumber(active?.availableToTrade[side === 'buy' ? 0 : 1], 2) }} USDC</dd>
        <dt>{{ t('预估保证金', 'Est. margin') }}</dt><dd>{{ formatNumber(preview.data && active && !reduce && !trigger ? preview.data.notional.div(active.leverage.value).toFixed() : undefined, 2) }} USDC</dd>
        <dt>{{ t('预估手续费', 'Est. fee') }}</dt><dd>{{ formatNumber(preview.data && fee ? preview.data.notional.mul(fee).toFixed() : undefined, 4) }} USDC</dd>
        <dt>{{ t('费率', 'Fee rate') }}</dt><dd>{{ asPercent(fee, false, 5) }}</dd>
        <template v-if="kind === 'market'"><dt>{{ t('保护价格', 'Protection price') }}</dt><dd>{{ formatNumber(preview.data?.order.p) }}</dd></template>
      </dl>
      <p v-if="attempted && (submitError || preview.error)" class="wallet-error" role="status">{{ readable(submitError || preview.error) }}</p>
      <button class="submit-order" :class="side" type="submit" :disabled="trading.busy || !account.canTrade || Boolean(trading.unresolved)">
        {{ !account.canTrade ? t('连接交易钱包', 'Connect trading wallet') : trigger ? t('提交止盈止损', 'Place TP / SL') : side === 'buy' ? t('买入 / 做多', 'Buy / Long') : t('卖出 / 做空', 'Sell / Short') }}
      </button>
      <button v-if="!wallet.address" class="action" type="button" :disabled="wallet.busy" @click="wallet.connect">{{ t('连接钱包', 'Connect wallet') }}</button>
      <button v-else-if="wallet.wrongChain" class="action" type="button" :disabled="wallet.busy" @click="wallet.switchChain">{{ t('切换钱包网络', 'Switch wallet network') }}</button>
      <div v-if="trading.notice" class="trade-notice" role="status">
        <span v-if="trading.notice.kind === 'error'" class="wallet-error">{{ readable(trading.notice.message) }}</span>
        <span v-else-if="trading.notice.kind === 'leverage'">{{ t('杠杆设置已更新', 'Leverage settings updated') }}</span>
        <span v-else-if="trading.notice.kind === 'reconciled'">{{ trading.notice.statuses.join(' · ') }}</span>
        <template v-else-if="trading.notice.kind === 'order'">
          <div v-for="(status, index) in trading.notice.statuses" :key="index">
            <span v-if="typeof status === 'string'">{{ status }}</span>
            <span v-else-if="'error' in status" class="wallet-error">{{ status.error }}</span>
            <span v-else-if="'resting' in status">{{ t('挂单', 'Resting') }} #{{ status.resting.oid }}</span>
            <span v-else>{{ trading.isPartial(status, trading.notice.orders[index]) ? t('部分成交', 'Partially filled') : t('已成交', 'Filled') }} {{ status.filled.totalSz }} @ {{ status.filled.avgPx }}</span>
          </div>
        </template>
        <template v-else>
          <div v-for="(status, index) in trading.notice.statuses" :key="index">{{ typeof status === 'string' ? t('已撤单', 'Canceled') : status.error }}</div>
        </template>
      </div>
      <button v-if="trading.unresolved" class="action" type="button" :disabled="trading.busy" @click="trading.reconcile">{{ t('查询提交结果', 'Check order status') }}</button>
    </form>
  </section>
</template>
