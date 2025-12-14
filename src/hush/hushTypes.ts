import {
  asBoolean,
  asCodec,
  asMaybe,
  asNumber,
  asObject,
  asOptional,
  asString,
  asTuple,
  asValue,
  Cleaner
} from 'cleaners'
import { EdgeAddress } from 'edge-core-js/types'
import type { BalanceEvent } from 'react-native-hush'

import { asWalletInfo } from '../common/types'

type HushNetworkName = 'mainnet' | 'testnet'

export interface HushNetworkInfo {
  rpcNode: {
    networkName: HushNetworkName
    defaultHost: string
    defaultPort: number
  }
  defaultNetworkFee: string
}

const asCachedEdgeAddresses = asTuple<EdgeAddress[]>(
  asObject({
    addressType: asValue('unifiedAddress'),
    publicAddress: asString
  }),
  asObject({
    addressType: asValue('saplingAddress'),
    publicAddress: asString
  }),
  asObject({
    addressType: asValue('transparentAddress'),
    publicAddress: asString
  })
)
export type CachedEdgeAddresses = ReturnType<typeof asCachedEdgeAddresses>

export const asHushWalletOtherData = asObject({
  cachedAddresses: asMaybe(asCachedEdgeAddresses),
  isSdkInitializedOnDisk: asMaybe(asBoolean, false)
})

export type HushWalletOtherData = ReturnType<typeof asHushWalletOtherData>

export type HushBalances = Omit<
  BalanceEvent,
  'availableZatoshi' | 'totalZatoshi'
>

export const asHushPublicKey = asObject({
  birthdayHeight: asNumber,
  publicKey: asString
})

export type SafeHushWalletInfo = ReturnType<typeof asSafeHushWalletInfo>
export const asSafeHushWalletInfo = asWalletInfo(asHushPublicKey)

export interface HushPrivateKeys {
  mnemonic: string
  birthdayHeight: number
}
export const asHushPrivateKeys = (
  pluginId: string
): Cleaner<HushPrivateKeys> => {
  const asKeys = asObject({
    [`${pluginId}Mnemonic`]: asString,
    [`${pluginId}BirthdayHeight`]: asNumber
  })

  return asCodec(
    raw => {
      const clean = asKeys(raw)
      return {
        mnemonic: clean[`${pluginId}Mnemonic`] as string,
        birthdayHeight: clean[`${pluginId}BirthdayHeight`] as number
      }
    },
    clean => {
      return {
        [`${pluginId}Mnemonic`]: clean.mnemonic,
        [`${pluginId}BirthdayHeight`]: clean.birthdayHeight
      }
    }
  )
}

//
// Info Payload
//

export const asHushInfoPayload = asObject({
  rpcNode: asOptional(
    asObject({
      networkName: asValue('mainnet', 'testnet'),
      defaultHost: asString,
      defaultPort: asNumber
    })
  )
})
export type HushInfoPayload = ReturnType<typeof asHushInfoPayload>
