<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useBusiness } from '../stores/business'
import { useMarket } from '../stores/market'
import { useWallet } from '../stores/wallet'
import type { Market } from '../exchange/market'
import { asPercent, percentageChange, trend } from '../format'

const props = defineProps<{
  lang: 'zh' | 'en'
  labels: { market: string; markets: string; search: string; change: string; noMatches: string; waiting: string }
}>()
const terminal = useMarket()
const business = useBusiness()
const wallet = useWallet()
const query = ref('')
const onlyFavorites = ref(false)
const filtered = computed(() => {
  const match = query.value.trim().toLowerCase()
  return terminal.markets.filter((item) =>
    (!onlyFavorites.value || business.favorites.has(item.symbol)) && item.symbol.toLowerCase().includes(match))
})
function change(item: Market) {
  return percentageChange(terminal.mids[item.symbol] ?? item.context.midPx, item.context.prevDayPx)
}
const rows = computed(() => filtered.value.map((item) => {
  const value = change(item)
  return { symbol: item.symbol, change: asPercent(value, true), tone: trend(value) }
}))
watch(() => wallet.profile, (value) => { if (!value) onlyFavorites.value = false })
</script>

<template>
  <aside class="panel market-list">
    <div class="panel-heading"><h2>{{ labels.markets }}</h2><small>{{ terminal.markets.length || '' }}</small></div>
    <div class="search"><input v-model="query" type="search" :placeholder="labels.search" :aria-label="labels.search"></div>
    <div v-if="wallet.profile" class="favorites-toggle"><label><input v-model="onlyFavorites" type="checkbox"> {{ props.lang === 'zh' ? '仅显示自选' : 'Favorites only' }}</label></div>
    <div class="list-head"><span>{{ labels.market }}</span><span>{{ labels.change }}</span></div>
    <div class="market-scroll">
      <div v-for="item in rows" :key="item.symbol" class="market-item">
        <button v-if="wallet.profile" class="favorite" :aria-pressed="business.favorites.has(item.symbol)" :aria-label="(props.lang === 'zh' ? '自选 ' : 'Favorite ') + item.symbol" :disabled="business.busy" @click="business.toggle(item.symbol)">{{ business.favorites.has(item.symbol) ? '★' : '☆' }}</button>
        <button class="market-option" :aria-pressed="terminal.symbol === item.symbol" @click="terminal.symbol = item.symbol">
          <span>{{ item.symbol }} <small>/ USDC</small></span><span :class="item.tone">{{ item.change }}</span>
        </button>
      </div>
      <div v-if="!rows.length" class="empty">{{ terminal.markets.length ? labels.noMatches : labels.waiting }}</div>
    </div>
  </aside>
</template>
