import { EdgeCurrencyInfo } from 'edge-core-js/types'

import { makeOuterPlugin } from '../common/innerPlugin'
import type { HushTools } from './HushTools'
import {
  asHushInfoPayload,
  HushInfoPayload,
  HushNetworkInfo
} from './hushTypes'

const networkInfo: HushNetworkInfo = {
  rpcNode: {
    networkName: 'mainnet',
    defaultHost: 'lite.hush.is', // Public HUSH lightwalletd
    defaultPort: 443
  },
  defaultNetworkFee: '10000' // Same as Zcash (10,000 satoshis)
}

const currencyInfo: EdgeCurrencyInfo = {
  currencyCode: 'HUSH',
  assetDisplayName: 'HUSH',
  chainDisplayName: 'HUSH',
  pluginId: 'hush',
  requiredConfirmations: 10,
  unsafeBroadcastTx: true,
  unsafeSyncNetwork: true,
  walletType: 'wallet:hush',

  // Explorers:
  addressExplorer: 'https://explorer.hush.is/address/%s',
  transactionExplorer: 'https://explorer.hush.is/tx/%s',

  denominations: [
    {
      name: 'HUSH',
      multiplier: '100000000',
      symbol: 'H'
    }
  ],

  // Memo support (same as Zcash ZIP-0302)
  memoOptions: [{ type: 'text', maxLength: 512 }],

  // Deprecated:
  displayName: 'HUSH'
}

export const hush = makeOuterPlugin<
  HushNetworkInfo,
  HushTools,
  HushInfoPayload
>({
  currencyInfo,
  asInfoPayload: asHushInfoPayload,
  networkInfo,

  async getInnerPlugin() {
    return await import(
      /* webpackChunkName: "hush" */
      './HushTools'
    )
  }
})
