<script setup lang="ts">
import { computed, ref } from 'vue'
import Decimal from 'decimal.js'
import { useMarket } from '../stores/market'
import { formatNumber } from '../format'
import type { Level } from '../exchange/market'

const props = defineProps<{ labels: { book: string; trades: string; price: string; size: string; total: string; time: string; waiting: string; spread: string } }>()
const market = useMarket()
const tab = ref<'book' | 'trades'>('book')
function accumulate(levels?: Level[]) {
  let total = new Decimal(0)
  return (levels ?? []).slice(0, 9).map((level) => ({ ...level, total: total = total.plus(level.sz) }))
}
const bids = computed(() => accumulate(market.book?.levels[0]))
const asks = computed(() => accumulate(market.book?.levels[1]).reverse())
const maxTotal = computed(() => Decimal.max(bids.value.at(-1)?.total ?? 0, asks.value[0]?.total ?? 0))
const spread = computed(() => {
  const bid = bids.value[0]
  const ask = asks.value.at(-1)
  if (bid && ask) return new Decimal(ask.px).minus(bid.px).toFixed()
})
const width = (total: Decimal) => maxTotal.value.gt(0) ? total.div(maxTotal.value).mul(100).toFixed(2) + '%' : '0%'
const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
</script>

<template>
  <section class="panel tape">
    <div class="tabs">
      <button :class="{ active: tab === 'book' }" @click="tab = 'book'">{{ props.labels.book }}</button>
      <button :class="{ active: tab === 'trades' }" @click="tab = 'trades'">{{ props.labels.trades }}</button>
    </div>
    <template v-if="tab === 'book'">
      <div class="tape-head"><span>{{ labels.price }} (USDC)</span><span>{{ labels.size }}</span><span>{{ labels.total }}</span></div>
      <div v-if="!bids.length && !asks.length" class="empty">{{ labels.waiting }}</div>
      <div v-for="row in asks" :key="row.px" class="tape-row ask" :style="{ '--depth': width(row.total) }">
        <span class="down">{{ formatNumber(row.px) }}</span><span>{{ formatNumber(row.sz) }}</span><span>{{ formatNumber(row.total.toFixed()) }}</span>
      </div>
      <div class="spread"><strong>{{ formatNumber(market.price) }}</strong><small>{{ labels.spread }} {{ formatNumber(spread) }}</small></div>
      <div v-for="row in bids" :key="row.px" class="tape-row bid" :style="{ '--depth': width(row.total) }">
        <span class="up">{{ formatNumber(row.px) }}</span><span>{{ formatNumber(row.sz) }}</span><span>{{ formatNumber(row.total.toFixed()) }}</span>
      </div>
    </template>
    <template v-else>
      <div class="tape-head"><span>{{ labels.price }} (USDC)</span><span>{{ labels.size }}</span><span>{{ labels.time }}</span></div>
      <div v-if="!market.trades.length" class="empty">{{ labels.waiting }}</div>
      <div class="trade-scroll">
        <div v-for="trade in market.trades" :key="trade.time + ':' + trade.tid" class="tape-row">
          <span :class="trade.side === 'B' ? 'up' : 'down'">{{ formatNumber(trade.px) }}</span>
          <span>{{ formatNumber(trade.sz) }}</span><span>{{ clock.format(trade.time) }}</span>
        </div>
      </div>
    </template>
  </section>
</template>
