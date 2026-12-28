import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Address } from 'viem'
import { createAccountAdapter } from '../exchange/account'
import { info } from '../exchange/hyperliquid'
import { useWallet } from './wallet'
import { useMarket } from './market'
import { useBusiness } from './business'

type AccountState = Awaited<ReturnType<typeof info.clearinghouseState>>
type ActiveAsset = Awaited<ReturnType<typeof info.activeAssetData>>

export const useAccount = defineStore('account', () => {
  const wallet = useWallet()
  const market = useMarket()
  const business = useBusiness()
  const selected = shallowRef<Address>()
  const snapshot = shallowRef<AccountState>()
  const active = shallowRef<ActiveAsset>()
  const fees = shallowRef<Awaited<ReturnType<typeof info.userFees>>>()
  const children = shallowRef<Awaited<ReturnType<typeof info.subAccounts>>>()
  const error = ref(false)
  const revision = ref(0)
  const activeRevision = ref(0)
  let adapter: ReturnType<typeof createAccountAdapter> | undefined
  let detach: (() => void) | undefined

  const address = computed(() => selected.value ?? wallet.address)
  const options = computed(() => {
    const values = new Map<string, { address: Address; label: string }>()
    for (const saved of wallet.profile?.wallets ?? []) {
      values.set(saved.address.toLowerCase(), { address: saved.address, label: saved.address })
    }
    if (wallet.address) values.set(wallet.address.toLowerCase(), { address: wallet.address, label: wallet.address })
    for (const child of children.value ?? []) values.set(child.subAccountUser.toLowerCase(), { address: child.subAccountUser, label: child.name })
    for (const saved of business.accounts) values.set(saved.address.toLowerCase(), { address: saved.address, label: saved.label || saved.address })
    return [...values.values()]
  })
  const canTrade = computed(() => {
    if (!address.value || !wallet.address || wallet.wrongChain) return false
    return address.value.toLowerCase() === wallet.address.toLowerCase()
      || (children.value ?? []).some((child) => child.subAccountUser.toLowerCase() === address.value?.toLowerCase())
  })

  watch(() => wallet.address, (owner, _, onCleanup) => {
    selected.value = undefined
    children.value = undefined
    if (!owner) return
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    void info.subAccounts({ user: owner }, controller.signal).then((data) => {
      if (!controller.signal.aborted) children.value = data
    }).catch(() => {})
  }, { immediate: true })

  function getAdapter() {
    if (!adapter) {
      adapter = createAccountAdapter()
      detach = adapter.onOpen(() => { revision.value++ })
    }
    return adapter
  }

  watch([address, revision], ([user], [oldUser], onCleanup) => {
    if (user !== oldUser) { snapshot.value = undefined; fees.value = undefined }
    error.value = false
    if (!user) {
      detach?.()
      adapter?.close()
      adapter = undefined
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    const update = (data: AccountState) => {
      if (!signal.aborted && data.time >= (snapshot.value?.time ?? 0)) snapshot.value = data
    }
    const handleError = () => { if (!signal.aborted) error.value = true }
    void info.clearinghouseState({ user }, signal).then(update).catch(handleError)
    void info.userFees({ user }, signal).then((result) => { if (!signal.aborted) fees.value = result }).catch(handleError)
    void getAdapter().state(user)(update, signal).then((subscription) => {
      const unsubscribe = () => { void subscription.unsubscribe().catch(() => {}) }
      if (signal.aborted) unsubscribe()
      else signal.addEventListener('abort', unsubscribe, { once: true })
    }).catch(handleError)
  }, { immediate: true })

  watch([address, () => market.symbol, revision, activeRevision], ([user, coin], previous, onCleanup) => {
    if (user !== previous[0] || coin !== previous[1]) active.value = undefined
    if (!user || !coin) return
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    let updated = false
    void info.activeAssetData({ user, coin }, signal)
      .then((data) => { if (!signal.aborted && !updated) active.value = data })
      .catch(() => {})
    void getAdapter().active(user, coin)((data) => {
      if (!signal.aborted) { updated = true; active.value = data }
    }, signal).then((subscription) => {
      const unsubscribe = () => { void subscription.unsubscribe().catch(() => {}) }
      if (signal.aborted) unsubscribe()
      else signal.addEventListener('abort', unsubscribe, { once: true })
    })
      .catch(() => {})
  }, { immediate: true })

  onScopeDispose(() => { detach?.(); adapter?.close() })
  function refresh() { revision.value++ }
  function refreshActive() { activeRevision.value++ }
  return { selected, address, options, snapshot, active, fees, error, canTrade, revision, getAdapter, refresh, refreshActive }
})
