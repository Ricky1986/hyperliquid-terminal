import { SubscriptionClient, WebSocketTransport } from '@nktkas/hyperliquid'
import type { Address } from 'viem'
import type { ActiveAssetDataResponse, ClearinghouseStateResponse } from '@nktkas/hyperliquid/api/info'
import { network } from '../config/network'
import type { Stream } from './market'

export function createAccountAdapter() {
  const socket = new WebSocketTransport({ isTestnet: network === 'testnet' })
  const stream = new SubscriptionClient({ transport: socket })
  return {
    onOpen(handler: () => void) {
      socket.socket.addEventListener('open', handler)
      return () => socket.socket.removeEventListener('open', handler)
    },
    state(user: Address): Stream<ClearinghouseStateResponse> {
      return (listener, signal) =>
        stream.clearinghouseState({ user }, ({ clearinghouseState }) => listener(clearinghouseState), { signal })
    },
    active(user: Address, coin: string): Stream<ActiveAssetDataResponse> {
      return (listener, signal) => stream.activeAssetData({ user, coin }, listener, { signal })
    },
    openOrders: (user: Address) => (listener: Parameters<typeof stream.openOrders>[1], signal: AbortSignal) =>
      stream.openOrders({ user }, listener, { signal }),
    orderUpdates: (user: Address) => (listener: Parameters<typeof stream.orderUpdates>[1], signal: AbortSignal) =>
      stream.orderUpdates({ user }, listener, { signal }),
    fills: (user: Address) => (listener: Parameters<typeof stream.userFills>[1], signal: AbortSignal) =>
      stream.userFills({ user }, listener, { signal }),
    fundings: (user: Address) => (listener: Parameters<typeof stream.userFundings>[1], signal: AbortSignal) =>
      stream.userFundings({ user }, listener, { signal }),
    close: () => socket.close(),
  }
}
