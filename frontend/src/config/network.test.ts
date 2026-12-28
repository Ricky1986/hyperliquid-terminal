import { describe, expect, it } from 'vitest'
import { parseNetwork } from './network'

describe('exchange network', () => {
  it('defaults to Testnet', () => {
    expect(parseNetwork()).toBe('testnet')
    expect(parseNetwork('')).toBe('testnet')
  })

  it('allows an explicit Mainnet selection', () => {
    expect(parseNetwork('mainnet')).toBe('mainnet')
  })

  it('rejects invalid configuration', () => {
    expect(() => parseNetwork('mianet')).toThrow()
  })
})
