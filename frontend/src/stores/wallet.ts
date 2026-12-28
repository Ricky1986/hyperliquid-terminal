import { defineStore } from 'pinia'
import { computed, onScopeDispose, shallowRef } from 'vue'
import { zeroAddress, type Address, type EIP1193Provider, type PrivateKeyAccount } from 'viem'
import * as auth from '../api/session'
import { info } from '../exchange/hyperliquid'
import { createActionClient } from '../exchange/actions'
import { asAddress, createSigner, getProvider, signingChain } from '../wallet/provider'

const agentName = 'HL-Terminal'
const same = (left?: string, right?: string) => Boolean(left && right && left.toLowerCase() === right.toLowerCase())

export const useWallet = defineStore('wallet', () => {
  const address = shallowRef<Address>()
  const chainId = shallowRef<number>()
  const profile = shallowRef<auth.Profile>()
  const busy = shallowRef(false)
  const error = shallowRef('')
  const agentAddress = shallowRef<Address>()
  const agentStatus = shallowRef<'none' | 'pending' | 'active' | 'unknown' | 'remote'>('none')
  const agentExpires = shallowRef<number | null>()
  const wrongChain = computed(() => Boolean(address.value) && chainId.value !== signingChain.id)
  let provider: EIP1193Provider | undefined
  let agent: PrivateKeyAccount | undefined
  let generation = 0

  function clearAgent() {
    agent = undefined
    agentAddress.value = undefined
    agentExpires.value = undefined
    agentStatus.value = 'none'
  }

  function accountsChanged(accounts: string[]) {
    const next = asAddress(accounts[0])
    if (same(address.value, next) || (!address.value && !next)) return
    generation++
    address.value = next
    clearAgent()
    if (next) void refreshAgent().catch(() => {})
  }
  function chainChanged(value: string) {
    chainId.value = Number(value)
    generation++
  }
  function clearProvider() {
    if (provider) {
      provider.removeListener('accountsChanged', accountsChanged)
      provider.removeListener('chainChanged', chainChanged)
      provider.removeListener('disconnect', clearProvider)
      provider = undefined
    }
    generation++
    address.value = undefined
    chainId.value = undefined
    clearAgent()
  }

  async function action(run: () => Promise<void>) {
    if (busy.value) return
    busy.value = true
    error.value = ''
    try { await run() } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
    finally { busy.value = false }
  }

  async function connect() {
    await action(async () => {
      const current = getProvider()
      const accounts = await current.request({ method: 'eth_requestAccounts' })
      if (!asAddress(accounts[0])) throw new Error('wallet_missing_account')
      const currentChain = Number(await current.request({ method: 'eth_chainId' }))
      if (provider !== current) {
        clearProvider()
        provider = current
        current.on('accountsChanged', accountsChanged)
        current.on('chainChanged', chainChanged)
        current.on('disconnect', clearProvider)
      }
      chainId.value = currentChain
      accountsChanged(accounts)
    })
  }

  async function switchChain() {
    await action(async () => {
      if (!provider) throw new Error('wallet_missing')
      await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x' + signingChain.id.toString(16) }] })
    })
  }

  async function hydrate() {
    try {
      await auth.verifyBackendNetwork()
      profile.value = await auth.profile()
    } catch (reason) {
      if (!(reason instanceof auth.ApiError && reason.status === 401)) error.value = reason instanceof Error ? reason.message : String(reason)
    }
  }

  async function login(bind = false) {
    await action(async () => {
      const current = address.value
      if (!current || !provider) throw new Error('wallet_missing')
      const version = generation
      const signer = createSigner(provider, current)
      await auth.verifyBackendNetwork()
      const proof = await auth.challenge(current, bind)
      if (version !== generation) throw new Error('wallet_changed')
      const signature = await signer.signMessage({ message: proof.message })
      if (version !== generation) throw new Error('wallet_changed')
      await auth.submitProof(proof.id, signature, bind)
      profile.value = await auth.profile()
    })
  }

  async function logout() {
    await action(async () => { await auth.logout(); profile.value = undefined })
  }

  async function rename(name: string) {
    await action(async () => { await auth.rename(name); profile.value = await auth.profile() })
  }

  async function refreshAgent() {
    const current = address.value
    if (!current) return
    const entries = await info.extraAgents({ user: current })
    if (!same(current, address.value)) return
    const remote = entries.find((entry) => entry.name === agentName && (entry.validUntil === null || entry.validUntil > Date.now()))
    agentAddress.value = remote?.address ?? agent?.address
    agentExpires.value = remote?.validUntil
    agentStatus.value = remote ? same(remote.address, agent?.address) ? 'active' : 'remote' : agent ? 'pending' : 'none'
  }

  function masterClient() {
    if (!provider || !address.value) throw new Error('wallet_missing')
    if (wrongChain.value) throw new Error('wallet_wrong_chain')
    return createActionClient(createSigner(provider, address.value))
  }

  async function approveAgent() {
    await action(async () => {
      const client = masterClient()
      const version = generation
      if (!agent || agentStatus.value === 'active') {
        const { privateKeyToAccount, generatePrivateKey } = await import('viem/accounts')
        if (version !== generation) throw new Error('wallet_changed')
        agent = privateKeyToAccount(generatePrivateKey())
      }
      agentAddress.value = agent.address
      agentStatus.value = 'pending'
      try {
        await client.approveAgent({ agentAddress: agent.address, agentName })
        if (version === generation) await refreshAgent()
      } catch (reason) {
        if (version === generation) agentStatus.value = 'unknown'
        throw reason
      }
    })
  }

  async function revokeAgent() {
    await action(async () => {
      const client = masterClient()
      const version = generation
      await client.approveAgent({ agentAddress: zeroAddress, agentName })
      if (version !== generation) return
      clearAgent()
      await refreshAgent()
    })
  }

  function tradeClient(owner: Address) {
    if (!same(address.value, owner)) throw new Error('wallet_address_mismatch')
    if (wrongChain.value) throw new Error('wallet_wrong_chain')
    if (agent && agentStatus.value === 'active' && (agentExpires.value === null || (agentExpires.value ?? 0) > Date.now())) {
      return createActionClient(agent)
    }
    return masterClient()
  }

  onScopeDispose(clearProvider)
  return { address, chainId, profile, busy, error, wrongChain, agentAddress, agentStatus, agentExpires,
    connect, disconnect: clearProvider, switchChain, hydrate, login, logout, rename,
    approveAgent, revokeAgent, refreshAgent, tradeClient, masterClient }
})
