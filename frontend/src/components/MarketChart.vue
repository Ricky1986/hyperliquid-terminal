<script setup lang="ts">
import { CandlestickSeries, ColorType, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type UTCTimestamp } from 'lightweight-charts'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Decimal from 'decimal.js'
import type { Candle } from '../exchange/market'

const props = defineProps<{ candles: Candle[]; live?: Candle }>()
const root = ref<HTMLElement>()
let chart: IChartApi | undefined
let candles: ISeriesApi<'Candlestick'> | undefined
let volume: ISeriesApi<'Histogram'> | undefined
let newest = 0

const candlePoint = (c: Candle) => ({
  time: (c.t / 1000) as UTCTimestamp, open: Number(c.o), high: Number(c.h), low: Number(c.l), close: Number(c.c),
})
const volumePoint = (c: Candle) => ({
  time: (c.t / 1000) as UTCTimestamp, value: Number(c.v),
  color: new Decimal(c.c).gte(c.o) ? '#36c6a066' : '#f0717966',
})

function renderHistory() {
  if (!candles || !volume) return
  const wasEmpty = newest === 0
  candles.setData(props.candles.map(candlePoint))
  volume.setData(props.candles.map(volumePoint))
  newest = props.candles.at(-1)?.t ?? 0
  updateCandle(props.live)
  if (wasEmpty && props.candles.length) chart?.timeScale().fitContent()
}

function updateCandle(c?: Candle) {
  if (!c || !candles || !volume || c.t < newest) return
  candles.update(candlePoint(c))
  volume.update(volumePoint(c))
  newest = c.t
}

function initialize() {
  if (!root.value) return
  chart = createChart(root.value, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: '#111820' }, textColor: '#96a4b4', attributionLogo: true },
    grid: { vertLines: { color: '#202a35' }, horzLines: { color: '#202a35' } },
    rightPriceScale: { borderColor: '#293440' },
    timeScale: { borderColor: '#293440', timeVisible: true, secondsVisible: false },
  })
  candles = chart.addSeries(CandlestickSeries, {
    upColor: '#43d6a8', downColor: '#f37b83', borderVisible: false, wickUpColor: '#43d6a8', wickDownColor: '#f37b83',
    priceFormat: { type: 'custom', minMove: 0.000001, formatter: (price: number) => price.toLocaleString('en-US', { maximumFractionDigits: 6 }) },
  })
  volume = chart.addSeries(HistogramSeries, { priceScaleId: '', lastValueVisible: false, priceLineVisible: false, priceFormat: { type: 'volume' } })
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } })
  renderHistory()
}

onMounted(initialize)
onBeforeUnmount(() => chart?.remove())
watch(() => props.candles, renderHistory)
watch(() => props.live, updateCandle)
</script>

<template><div ref="root" class="chart-root" /></template>

<style scoped>
.chart-root { width: 100%; height: 100%; min-height: 340px; }
</style>
