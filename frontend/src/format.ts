import Decimal from 'decimal.js'

export function formatNumber(value: string | number | null | undefined, fraction = 6) {
  if (value == null || value === '') return '—'
  const [whole, decimal] = new Decimal(value).toDecimalPlaces(fraction).toFixed().split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (decimal ? '.' + decimal : '')
}

export function asPercent(value?: Decimal, signed = false, fraction = 2) {
  if (!value) return '—'
  return (signed && value.gt(0) ? '+' : '') + value.mul(100).toFixed(fraction) + '%'
}

export function percentageChange(reference?: string | null, previous?: string) {
  if (!reference || !previous || new Decimal(previous).lte(0)) return
  return new Decimal(reference).div(previous).minus(1)
}

export function trend(value?: Decimal) {
  return value?.gt(0) ? 'up' : value?.lt(0) ? 'down' : ''
}
