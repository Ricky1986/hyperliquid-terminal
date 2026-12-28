export type Network = 'testnet' | 'mainnet'

export function parseNetwork(value?: string): Network {
  if (value === undefined || value === '' || value === 'testnet') return 'testnet'
  if (value === 'mainnet') return 'mainnet'
  throw new Error('VITE_HL_NETWORK must be testnet or mainnet')
}

export const network = parseNetwork(import.meta.env.VITE_HL_NETWORK)
export const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:8080/api'
