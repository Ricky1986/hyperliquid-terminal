import {
  approveAgent, order, cancel, batchModify, updateLeverage,
  type ApproveAgentParameters, type OrderParameters, type OrderOptions,
  type CancelParameters, type CancelOptions, type BatchModifyParameters, type BatchModifyOptions,
  type UpdateLeverageParameters, type UpdateLeverageOptions, type ExchangeSingleWalletConfig,
} from '@nktkas/hyperliquid/api/exchange'
import { httpTransport } from './hyperliquid'

export function createActionClient(wallet: ExchangeSingleWalletConfig['wallet']) {
  const config = { transport: httpTransport, wallet }
  return {
    approveAgent: (params: ApproveAgentParameters) => approveAgent(config, params),
    order: (params: OrderParameters, options?: OrderOptions) => order(config, params, options),
    cancel: (params: CancelParameters, options?: CancelOptions) => cancel(config, params, options),
    batchModify: (params: BatchModifyParameters, options?: BatchModifyOptions) => batchModify(config, params, options),
    updateLeverage: (params: UpdateLeverageParameters, options?: UpdateLeverageOptions) => updateLeverage(config, params, options),
  }
}
