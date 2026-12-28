<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import Decimal from 'decimal.js'
import { network } from '../config/network'
import { useMarket } from '../stores/market'
import { useBusiness } from '../stores/business'
import { useWallet } from '../stores/wallet'
import { intervals } from '../exchange/market'
import { asPercent, formatNumber, percentageChange, trend } from '../format'
import MarketList from '../components/MarketList.vue'
import DepthChart from '../components/DepthChart.vue'
import MarketTape from '../components/MarketTape.vue'
import WalletPanel from '../components/WalletPanel.vue'
import TradePanel from '../components/TradePanel.vue'
import ActivityPanel from '../components/ActivityPanel.vue'

const MarketChart = defineAsyncComponent(() => import('../components/MarketChart.vue'))
const terminal = useMarket()
const business = useBusiness()
const wallet = useWallet()
const lang = ref<'zh' | 'en'>(localStorage.getItem('terminal.locale') === 'en' ? 'en' : 'zh')
const tab = ref<'chart' | 'depth'>('chart')
const labels = {
  zh: {
    markets: '永续合约', search: '搜索交易对', noMatches: '没有匹配的交易对', market: '交易对', last: '最新成交价',
    change: '24h 涨跌', volume: '24h 成交额', mark: '标记价格', oracle: '预言机价格', funding: '资金费率',
    interest: '未平仓量', chart: 'K 线', depth: '深度', book: '订单簿', trades: '最新成交', price: '价格',
    size: '数量', total: '累计', time: '时间', spread: '价差', waiting: '等待行情数据', retry: '重新加载',
    connecting: '正在连接', online: '实时行情', reconnecting: '正在重连', error: '订阅异常', partial: '部分行情加载失败',
  },
  en: {
    markets: 'Perpetuals', search: 'Search markets', noMatches: 'No matching markets', market: 'Market', last: 'Last traded price',
    change: '24h change', volume: '24h volume', mark: 'Mark price', oracle: 'Oracle price', funding: 'Funding rate',
    interest: 'Open interest', chart: 'Candles', depth: 'Depth', book: 'Order book', trades: 'Recent trades', price: 'Price',
    size: 'Size', total: 'Total', time: 'Time', spread: 'Spread', waiting: 'Waiting for market data', retry: 'Reload',
    connecting: 'Connecting', online: 'Live market', reconnecting: 'Reconnecting', error: 'Subscription error', partial: 'Some market data failed to load',
  },
}
const t = computed(() => labels[lang.value])
const context = computed(() => terminal.activeContext)
const hasError = computed(() => Object.values(terminal.errors).some(Boolean) || terminal.status === 'error')
const latest = computed(() => terminal.price)
const selectedChange = computed(() => percentageChange(latest.value, context.value?.prevDayPx))
const metrics = computed(() => [
  { title: t.value.change, value: asPercent(selectedChange.value, true), tone: trend(selectedChange.value) },
  { title: t.value.mark, value: formatNumber(context.value?.markPx) },
  { title: t.value.oracle, value: formatNumber(context.value?.oraclePx) },
  { title: t.value.funding, value: context.value ? asPercent(new Decimal(context.value.funding), false, 5) : '—' },
  { title: t.value.volume, value: formatNumber(context.value?.dayNtlVlm, 2), units: 'USDC' },
  { title: t.value.interest, value: formatNumber(context.value?.openInterest, 4), units: terminal.symbol },
])
watch(lang, (value) => localStorage.setItem('terminal.locale', value))
watch(lang, (value) => { document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en' }, { immediate: true })
watch(() => business.preferences?.locale, (value) => { if (value) lang.value = value })
function switchLocale() {
  lang.value = lang.value === 'zh' ? 'en' : 'zh'
  if (wallet.profile) void business.saveLocale(lang.value)
}
onMounted(terminal.start)
</script>

<template>
  <div class="terminal">
    <header class="topbar">
      <RouterLink to="/" class="brand">
        <span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>
        Hyperliquid <span>Terminal</span>
      </RouterLink>
      <span class="network">{{ network }}</span>
      <div class="top-actions">
        <span class="connection" :class="terminal.status"><i></i>{{ t[terminal.status] }}</span>
        <button class="locale" :disabled="Boolean(wallet.profile && business.busy)" @click="switchLocale">{{ lang === 'zh' ? 'EN' : '中文' }}</button>
        <WalletPanel :lang="lang" />
      </div>
    </header>

    <main class="terminal-layout">
      <MarketList :lang="lang" :labels="t" />

      <div class="workspace">
        <section class="panel ticker">
          <div class="ticker-symbol"><h1>{{ terminal.symbol || '—' }}<small> / USDC</small></h1><span>{{ t.markets }}</span></div>
          <div class="metric last" :class="trend(selectedChange)"><small>{{ t.last }}</small><strong>{{ formatNumber(latest) }}</strong></div>
          <div v-for="metric in metrics" :key="metric.title" class="metric"><small>{{ metric.title }}</small><strong :class="metric.tone">{{ metric.value }} <small>{{ metric.units }}</small></strong></div>
        </section>

        <div v-if="hasError" class="connection-error" role="status"><span>{{ t.partial }}</span><button @click="terminal.retry">{{ t.retry }}</button></div>

        <div class="market-workspace">
          <section class="panel chart-panel">
            <div class="tabs chart-tabs">
              <button :class="{ active: tab === 'chart' }" @click="tab = 'chart'">{{ t.chart }}</button>
              <button :class="{ active: tab === 'depth' }" @click="tab = 'depth'">{{ t.depth }}</button>
              <div v-if="tab === 'chart'" class="intervals">
                <select v-model="terminal.interval" :aria-label="t.chart">
                  <option v-for="period in intervals" :key="period" :value="period">{{ period }}</option>
                </select>
              </div>
            </div>
            <div class="chart-body">
              <MarketChart v-if="tab === 'chart'" :key="terminal.symbol + terminal.interval" :candles="terminal.candles" :live="terminal.liveCandle" />
              <DepthChart v-else :book="terminal.book" :label="t.depth" />
              <div v-if="tab === 'chart' && !terminal.candles.length && !terminal.liveCandle" class="chart-empty">{{ t.waiting }}</div>
            </div>
          </section>
          <MarketTape :labels="t" />
          <TradePanel :lang="lang" />
        </div>
        <ActivityPanel :lang="lang" />
      </div>
    </main>
  </div>
</template>
