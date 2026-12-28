<script setup lang="ts">
import Decimal from 'decimal.js'
import { computed } from 'vue'
import type { Book, Level } from '../exchange/market'
import { formatNumber } from '../format'

const props = defineProps<{ book?: Book; label: string }>()
function accumulate(levels: Level[]) {
  let amount = new Decimal(0)
  return levels.map((level) => ({ price: new Decimal(level.px), amount: amount = amount.plus(level.sz) }))
}
const graph = computed(() => {
  const bids = accumulate(props.book?.levels[0] ?? []).reverse()
  const asks = accumulate(props.book?.levels[1] ?? [])
  if (!bids.length || !asks.length) return
  const min = bids[0].price
  const max = asks[asks.length - 1].price
  const span = max.minus(min)
  const height = Decimal.max(bids[0].amount, asks[asks.length - 1].amount)
  if (span.lte(0) || height.lte(0)) return
  const x = (px: Decimal) => px.minus(min).div(span).mul(900).plus(20).toNumber()
  const y = (sz: Decimal) => new Decimal(275).minus(sz.div(height).mul(238)).toNumber()
  function area(points: typeof bids) {
    const first = points[0]
    const path = points.slice(1).map((point) => 'H ' + x(point.price) + ' V ' + y(point.amount)).join(' ')
    return 'M ' + x(first.price) + ' 275 V ' + y(first.amount) + ' ' + path + ' V 275 Z'
  }
  return { bid: area(bids), ask: area(asks), min, max, height }
})
</script>

<template>
  <div class="depth-plot">
    <svg v-if="graph" viewBox="0 0 940 320" role="img" :aria-label="label">
      <path v-for="y in [37, 97, 156, 216, 275]" :key="y" :d="'M 20 '+y+' H 920'" stroke="#263441" />
      <path :d="graph.bid" fill="#43d6a824" stroke="#43d6a8" stroke-width="1.5" />
      <path :d="graph.ask" fill="#f37b8324" stroke="#f37b83" stroke-width="1.5" />
      <text x="20" y="304">{{ formatNumber(graph.min.toFixed(), 6) }}</text>
      <text x="920" y="304" text-anchor="end">{{ formatNumber(graph.max.toFixed(), 6) }}</text>
      <text x="920" y="26" text-anchor="end">{{ formatNumber(graph.height.toFixed(), 3) }}</text>
    </svg>
    <p v-else class="empty">{{ label }} · —</p>
  </div>
</template>

<style scoped>
.depth-plot { display: grid; align-items: center; height: 100%; min-height: 340px; }
svg { width: 100%; display: block; }
text { font: 13px ui-monospace, monospace; fill: #96a4b4; }
</style>
