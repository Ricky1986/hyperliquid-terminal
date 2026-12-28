import { defineStore } from 'pinia'
import { ref, shallowRef, watch } from 'vue'
import type { Address } from 'viem'
import { appRequest } from '../api/session'
import { useWallet } from './wallet'

interface SavedAccount { network: string; address: Address; label: string }
interface Preferences { locale: 'zh' | 'en'; settings: Record<string, unknown> }
interface Stats {
  coin: string
  feeToken: string
  fillCount: number
  fee: string
  closedPnl: string
  firstTime: number
  latestTime: number
}

export const useBusiness = defineStore('business', () => {
  const wallet = useWallet()
  const preferences = shallowRef<Preferences>()
  const favorites = shallowRef(new Set<string>())
  const accounts = shallowRef<SavedAccount[]>([])
  const stats = shallowRef<Stats[]>([])
  const statsAddress = shallowRef<Address>()
  const syncCount = shallowRef<number>()
  const error = ref('')
  const busy = ref(false)

  async function load() {
    const id = wallet.profile?.user.id
    if (!id) return
    const apply = <T>(request: Promise<T>, update: (data: T) => void) => request.then((data) => {
      if (wallet.profile?.user.id === id) update(data)
    }).catch((reason: unknown) => {
      if (wallet.profile?.user.id === id) error.value = reason instanceof Error ? reason.message : String(reason)
    })
    await Promise.all([
      apply(appRequest<Preferences>('/me/preferences'), (data) => { preferences.value = data }),
      apply(appRequest<{ symbols: string[] }>('/me/favorites'), (data) => { favorites.value = new Set(data.symbols) }),
      apply(appRequest<SavedAccount[]>('/me/accounts'), (data) => { accounts.value = data }),
    ])
  }
  watch(() => wallet.profile?.user.id, () => {
    preferences.value = undefined
    favorites.value = new Set()
    accounts.value = []
    stats.value = []
    statsAddress.value = undefined
    error.value = ''
    void load()
  }, { immediate: true })

  async function run(task: (current: () => boolean) => Promise<void>) {
    const id = wallet.profile?.user.id
    if (busy.value || !id) return
    const current = () => wallet.profile?.user.id === id
    busy.value = true
    error.value = ''
    try { await task(current) }
    catch (reason) { if (current()) error.value = reason instanceof Error ? reason.message : String(reason) }
    finally { busy.value = false }
  }

  async function saveLocale(locale: Preferences['locale']) {
    await run(async (current) => {
      const existing = preferences.value ?? await appRequest<Preferences>('/me/preferences')
      if (!current()) return
      const next = { ...existing, locale }
      await appRequest('/me/preferences', 'PUT', next)
      if (current()) preferences.value = next
    })
  }

  async function toggle(symbol: string) {
    await run(async (current) => {
      const exists = favorites.value.has(symbol)
      await appRequest('/me/favorites/' + encodeURIComponent(symbol), exists ? 'DELETE' : 'PUT')
      if (!current()) return
      const next = new Set(favorites.value)
      if (exists) next.delete(symbol)
      else next.add(symbol)
      favorites.value = next
    })
  }

  async function saveAccount(address: Address, label: string) {
    await run(async (current) => {
      await appRequest('/me/accounts/' + address, 'PUT', { label })
      const data = await appRequest<SavedAccount[]>('/me/accounts')
      if (current()) accounts.value = data
    })
  }

  async function removeAccount(address: Address) {
    await run(async (current) => {
      await appRequest('/me/accounts/' + address, 'DELETE')
      if (!current()) return
      accounts.value = accounts.value.filter((entry) => entry.address.toLowerCase() !== address.toLowerCase())
      if (statsAddress.value?.toLowerCase() === address.toLowerCase()) {
        stats.value = []
        statsAddress.value = undefined
      }
    })
  }

  async function fillStats(address: Address, sync: boolean) {
    await run(async (current) => {
      const path = '/me/accounts/' + address
      if (sync) {
        const result = await appRequest<{ synced: number }>(path + '/fills/sync', 'POST')
        if (current()) syncCount.value = result.synced
      } else syncCount.value = undefined
      const data = await appRequest<Stats[]>(path + '/stats')
      if (!current()) return
      stats.value = data
      statsAddress.value = address
    })
  }

  return { preferences, favorites, accounts, stats, statsAddress, syncCount, error, busy, saveLocale, toggle, saveAccount, removeAccount, fillStats }
})
