import { createWalletClient, custom, getAddress, type Address, type EIP1193Provider } from 'viem'
import { arbitrum, arbitrumSepolia } from 'viem/chains'
import { network } from '../config/network'

export const signingChain = network === 'testnet' ? arbitrumSepolia : arbitrum
export const officialApp = network === 'testnet' ? 'https://app.hyperliquid-testnet.xyz' : 'https://app.hyperliquid.xyz'

export function getProvider(): EIP1193Provider {
  const provider = (window as Window & { ethereum?: EIP1193Provider }).ethereum
  if (!provider?.request) throw new Error('wallet_missing')
  return provider
}

export function asAddress(value?: string): Address | undefined {
  if (!value) return undefined
  try { return getAddress(value) } catch { return undefined }
}

export const createSigner = (provider: EIP1193Provider, account: Address) =>
  createWalletClient({ account, chain: signingChain, transport: custom(provider, { retryCount: 0 }) })
