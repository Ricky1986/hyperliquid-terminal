import type { Address, Hex } from 'viem'
import { apiUrl, network } from '../config/network'

export interface Profile {
  user: { id: number; name: string }
  wallets: { address: Address }[]
}
export interface Challenge { id: string; message: string; expiresAt: string }

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly code: string) { super(code) }
}

export async function appRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(apiUrl + path, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => undefined)
    throw new ApiError(response.status, data?.error?.code ?? 'http_' + response.status)
  }
  return response.status === 204 ? undefined as T : await response.json() as T
}

export async function verifyBackendNetwork() {
  const config = await appRequest<{ network: string }>('/config')
  if (config.network !== network) throw new Error('Backend and exchange network differ')
}

export const profile = () => appRequest<Profile>('/me')
export const rename = (name: string) => appRequest<void>('/me', 'PATCH', { name })
export const logout = () => appRequest<void>('/auth/session', 'DELETE')
export const challenge = (address: Address, bind: boolean) =>
  appRequest<Challenge>(bind ? '/me/wallets/challenge' : '/auth/challenge', 'POST', { address })
export const submitProof = (id: string, signature: Hex, bind: boolean) =>
  appRequest<void>(bind ? '/me/wallets' : '/auth/session', 'POST', { id, signature })
