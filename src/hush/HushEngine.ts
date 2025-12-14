import { add, eq, gt, gte, max, mul, sub } from 'biggystring'
import {
  EdgeAddress,
  EdgeCurrencyEngine,
  EdgeCurrencyEngineOptions,
  EdgeEnginePrivateKeyOptions,
  EdgeMemo,
  EdgeMetadata,
  EdgeSpendInfo,
  EdgeTokenId,
  EdgeTransaction,
  EdgeWalletInfo,
  InsufficientFundsError,
  NoAmountSpecifiedError
} from 'edge-core-js/types'
import type {
  CreateTransferOpts,
  StatusEvent,
  Transaction
} from 'react-native-hush'
import { base16, base64 } from 'rfc4648'

import { CurrencyEngine } from '../common/CurrencyEngine'
import { PluginEnvironment } from '../common/innerPlugin'
import { cleanTxLogs, getOtherParams } from '../common/utils'
import type { HushIo, HushSynchronizer } from './hushIo'
import { HushTools } from './HushTools'
import {
  asSafeHushWalletInfo,
  asHushPrivateKeys,
  asHushWalletOtherData,
  SafeHushWalletInfo,
  HushBalances,
  HushNetworkInfo,
  HushWalletOtherData
} from './hushTypes'

export class HushEngine extends CurrencyEngine<
  HushTools,
  SafeHushWalletInfo
> {
  pluginId: string
  networkInfo: HushNetworkInfo
  otherData!: HushWalletOtherData
  synchronizerStatus!: StatusEvent['name']
  availableZatoshi!: string
  balances: HushBalances
  progressRatio!: {
    seenFirstUpdate: boolean
    percent: number
    lastUpdate: number
  }

  makeSynchronizer: HushIo['makeSynchronizer']

  // Synchronizer management
  stopSyncing?: (value: number | PromiseLike<number>) => void
  synchronizer?: HushSynchronizer
  synchronizerPromise: Promise<HushSynchronizer>
  synchronizerResolver!: (synchronizer: HushSynchronizer) => void
  autoshielding: {
    createAutoshieldTx: boolean
    threshold: string
    txid?: string
  }

  constructor(
    env: PluginEnvironment<HushNetworkInfo>,
    tools: HushTools,
    walletInfo: SafeHushWalletInfo,
    opts: EdgeCurrencyEngineOptions,
    makeSynchronizer: HushIo['makeSynchronizer']
  ) {
    super(env, tools, walletInfo, opts)
    const { networkInfo } = env
    this.pluginId = this.currencyInfo.pluginId
    this.networkInfo = networkInfo
    this.makeSynchronizer = makeSynchronizer
    this.synchronizerPromise = new Promise<HushSynchronizer>(resolve => {
      this.synchronizerResolver = resolve
    })
    this.balances = {
      transparentAvailableZatoshi: '0',
      transparentTotalZatoshi: '0',
      saplingAvailableZatoshi: '0',
      saplingTotalZatoshi: '0',
      orchardAvailableZatoshi: '0',
      orchardTotalZatoshi: '0'
    }
    this.autoshielding = {
      createAutoshieldTx: false,
      threshold: mul(this.networkInfo.defaultNetworkFee, '2')
    }
  }

  setOtherData(raw: any): void {
    this.otherData = asHushWalletOtherData(raw)
  }

  initData(): void {
    this.otherData.isSdkInitializedOnDisk = true
    this.walletLocalDataDirty = true

    this.synchronizerStatus = 'DISCONNECTED'
    this.availableZatoshi = '0'
    this.progressRatio = {
      seenFirstUpdate: false,
      percent: 0,
      lastUpdate: 0
    }
  }

  initSubscriptions(): void {
    if (this.synchronizer == null) return
    this.synchronizer.on('update', async payload => {
      const { scanProgress, networkBlockHeight } = payload
      this.onUpdateBlockHeight(networkBlockHeight)
      this.onUpdateProgress(scanProgress)
      await this.checkAutoshielding()
    })
    this.synchronizer.on('statusChanged', async payload => {
      this.synchronizerStatus = payload.name
    })
    this.synchronizer.on('balanceChanged', async payload => {
      const {
        transparentAvailableZatoshi,
        transparentTotalZatoshi,
        saplingAvailableZatoshi,
        saplingTotalZatoshi,
        orchardAvailableZatoshi,
        orchardTotalZatoshi
      } = payload

      this.availableZatoshi = add(
        saplingAvailableZatoshi,
        orchardAvailableZatoshi
      )
      this.balances = {
        transparentAvailableZatoshi,
        transparentTotalZatoshi,
        saplingAvailableZatoshi,
        saplingTotalZatoshi,
        orchardAvailableZatoshi,
        orchardTotalZatoshi
      }

      const total = add(
        add(transparentTotalZatoshi, saplingTotalZatoshi),
        orchardTotalZatoshi
      )

      this.updateBalance(null, total)
      await this.checkAutoshielding()
    })
    this.synchronizer.on('transactionsChanged', async payload => {
      const { transactions } = payload
      transactions.forEach((tx: any) => {
        if (
          tx.rawTransactionId === this.autoshielding.txid &&
          tx.minedHeight > 0
        ) {
          this.autoshielding.txid = undefined
          this.autoshielding.createAutoshieldTx = false
        }

        this.processTransaction(tx)
      })
      this.sendTransactionEvents()
    })
    this.synchronizer.on('error', async payload => {
      this.log.warn(`Synchronizer error: ${payload.message}`)
      if (payload.level === 'critical') {
        await this.killEngine()
        await this.startEngine()
      }
    })
  }

  onUpdateBlockHeight(networkBlockHeight: number): void {
    if (this.walletLocalData.blockHeight !== networkBlockHeight) {
      this.walletLocalData.blockHeight = networkBlockHeight
      this.walletLocalDataDirty = true
      this.currencyEngineCallbacks.onBlockHeightChanged(
        this.walletLocalData.blockHeight
      )
    }
  }

  onUpdateProgress(scanProgress: number): void {
    if (!this.progressRatio.seenFirstUpdate) {
      this.progressRatio.seenFirstUpdate = true
      if (scanProgress !== 100) return
    }

    this.tokenCheckBalanceStatus.set(null, scanProgress / 100)
    this.tokenCheckTransactionsStatus.set(null, scanProgress / 100)

    if (
      scanProgress > this.progressRatio.percent &&
      (scanProgress === 100 ||
        Date.now() - this.progressRatio.lastUpdate > 1000)
    ) {
      this.progressRatio.percent = scanProgress
      this.progressRatio.lastUpdate = Date.now()
      this.log.warn(`Scan and download progress: ${Math.floor(scanProgress)}%`)
      this.updateOnAddressesChecked()
    }
  }

  updateBalance(tokenId: EdgeTokenId, balance: string): void {
    const currentBalance = this.getBalance({ tokenId })
    if (currentBalance == null || !eq(balance, currentBalance)) {
      this.updateBalance(tokenId, balance)
      this.walletLocalDataDirty = true
      this.warn(`${tokenId}: token Address balance: ${balance}`)
      this.currencyEngineCallbacks.onTokenBalanceChanged(tokenId, balance)
    }
    this.tokenCheckBalanceStatus.set(tokenId, 1)
  }

  isSynced(): boolean {
    return this.synchronizerStatus === 'SYNCED'
  }

  processTransaction(tx: Transaction): void {
    const {
      rawTransactionId,
      raw,
      blockTimeInSeconds,
      minedHeight,
      value,
      fee,
      toAddress,
      isShielding,
      isExpired,
      memos
    } = tx
    let netNativeAmount = value
    const networkFee = fee ?? this.networkInfo.defaultNetworkFee
    if (toAddress != null) {
      netNativeAmount = `-${add(netNativeAmount, networkFee)}`
    }

    const edgeMemos: EdgeMemo[] = memos
      .filter((text: string) => text !== '')
      .map((text: string) => ({
        memoName: 'memo',
        type: 'text',
        value: text
      }))

    let metadata: EdgeMetadata | undefined
    if (isShielding) {
      metadata = { notes: 'Shielding' }
      netNativeAmount = `-${networkFee}`
    }

    let confirmations: EdgeTransaction['confirmations'] | undefined
    if (isExpired) {
      confirmations = 'failed'
    }

    const date =
      minedHeight === 0
        ? Math.max(blockTimeInSeconds, Date.now() / 1000)
        : blockTimeInSeconds

    const edgeTransaction: EdgeTransaction = {
      blockHeight: minedHeight,
      confirmations,
      currencyCode: this.currencyInfo.currencyCode,
      date,
      isSend: netNativeAmount.startsWith('-'),
      memos: edgeMemos,
      metadata,
      nativeAmount: netNativeAmount,
      networkFee,
      networkFees: [],
      otherParams: {},
      ourReceiveAddresses: [],
      signedTx: raw ?? '',
      tokenId: null,
      txid: rawTransactionId,
      walletId: this.walletId
    }
    this.addTransaction(null, edgeTransaction)
  }

  async checkAutoshielding(): Promise<void> {
    if (
      this.isSynced() &&
      !this.autoshielding.createAutoshieldTx &&
      gt(
        this.balances.transparentAvailableZatoshi,
        this.autoshielding.threshold
      )
    ) {
      this.autoshielding.createAutoshieldTx = true
      await this.restartSyncNetwork()
    }
  }

  async syncNetwork(opts: EdgeEnginePrivateKeyOptions): Promise<number> {
    if (!this.engineOn) return 1000

    const hushPrivateKeys = asHushPrivateKeys(this.currencyInfo.pluginId)(
      opts?.privateKeys
    )

    if (this.synchronizer == null) {
      const { rpcNode } = this.networkInfo

      this.synchronizerPromise = this.makeSynchronizer({
        mnemonicSeed: hushPrivateKeys.mnemonic,
        birthdayHeight: hushPrivateKeys.birthdayHeight,
        alias: base16.stringify(base64.parse(this.walletId)),
        newWallet: !this.otherData.isSdkInitializedOnDisk,
        ...rpcNode
      })
      this.synchronizer = await this.synchronizerPromise
      this.synchronizerResolver(this.synchronizer)
      this.initData()
      this.initSubscriptions()
    }

    if (this.synchronizer != null && this.autoshielding.createAutoshieldTx) {
      return await new Promise(resolve => {
        this.log.warn('Autoshield transaction broadcasting...')
        this.synchronizer
          ?.shieldFunds({
            seed: hushPrivateKeys.mnemonic,
            memo: '',
            threshold: this.autoshielding.threshold
          })
          .then(txid => {
            this.log.warn('Autoshield success', txid)
            this.autoshielding.txid = txid
          })
          .catch(e => {
            this.autoshielding.createAutoshieldTx = false
            this.log.error('Autoshield failed: ', e)
          })
          .finally(() => {
            this.stopSyncing = resolve
          })
      })
    }

    return await new Promise(resolve => {
      this.stopSyncing = resolve
    })
  }

  async killEngine(): Promise<void> {
    this.synchronizerPromise = new Promise<HushSynchronizer>(resolve => {
      this.synchronizerResolver = resolve
    })
    await super.killEngine()
    await this.restartSyncNetwork()
    await this.synchronizer?.stop()
    this.synchronizer = undefined
  }

  async restartSyncNetwork(): Promise<void> {
    if (this.stopSyncing != null) {
      await this.stopSyncing(1000)
      this.stopSyncing = undefined
    }
  }

  async clearBlockchainCache(): Promise<void> {
    await super.clearBlockchainCache()
  }

  async resyncBlockchain(): Promise<void> {
    await super.killEngine()
    await this.clearBlockchainCache()
    await this.startEngine()
    await this.synchronizer
      ?.rescan()
      .catch((e: any) => this.warn('resyncBlockchain failed: ', e))
    this.initData()
    this.synchronizerStatus = 'SYNCING'
  }

  async getMaxSpendable(edgeSpendInfo: EdgeSpendInfo): Promise<string> {
    const { memos = [], spendTargets } = edgeSpendInfo
    const { publicAddress } = spendTargets[0]

    if (publicAddress == null) {
      throw new Error('makeSpend Missing publicAddress')
    }
    const synchronizer = await this.synchronizerPromise
    try {
      await synchronizer.proposeTransfer({
        toAddress: publicAddress,
        zatoshi: this.availableZatoshi,
        memo: memos[0]?.value ?? ''
      })
    } catch (e) {
      const networkFee = extractFeeFromProposeTransferErrorString(String(e))
      return max(sub(this.availableZatoshi, networkFee), '0')
    }
    return this.availableZatoshi
  }

  async makeSpend(edgeSpendInfoIn: EdgeSpendInfo): Promise<EdgeTransaction> {
    const { edgeSpendInfo, currencyCode } = this.makeSpendCheck(edgeSpendInfoIn)
    const { memos = [], tokenId } = edgeSpendInfo
    const spendTarget = edgeSpendInfo.spendTargets[0]
    const { publicAddress, nativeAmount } = spendTarget

    if (publicAddress == null)
      throw new Error('makeSpend Missing publicAddress')
    if (nativeAmount == null) throw new NoAmountSpecifiedError()

    if (gte(nativeAmount, this.availableZatoshi)) {
      throw new InsufficientFundsError({ tokenId })
    }

    if (eq(nativeAmount, '0')) throw new NoAmountSpecifiedError()

    const synchronizer = await this.synchronizerPromise
    const zip321Uri: string | undefined = (edgeSpendInfo.otherParams as any)
      ?.zip321Uri
    if (zip321Uri != null) {
      this.log(`[HUSH propose] zip321Uri ${zip321Uri}`)
    }

    const proposal =
      zip321Uri != null
        ? await synchronizer.proposeFulfillingPaymentURI(zip321Uri)
        : await synchronizer.proposeTransfer({
            toAddress: publicAddress,
            zatoshi: nativeAmount,
            memo: memos[0]?.value ?? ''
          })

    const networkFee = proposal.totalFee
    this.log(
      '[HUSH propose] proposal result ' + JSON.stringify(proposal, null, 2)
    )

    const totalTxAmount = add(nativeAmount, networkFee)

    if (gt(totalTxAmount, this.availableZatoshi)) {
      throw new InsufficientFundsError({ tokenId })
    }

    const txNativeAmount = mul(totalTxAmount, '-1')

    const edgeTransaction: EdgeTransaction = {
      blockHeight: 0,
      currencyCode,
      date: 0,
      isSend: true,
      memos,
      nativeAmount: txNativeAmount,
      networkFee,
      networkFees: [],
      otherParams: {
        proposalBase64: proposal.proposalBase64
      },
      ourReceiveAddresses: [],
      signedTx: '',
      tokenId,
      txid: '',
      walletId: this.walletId
    }

    return edgeTransaction
  }

  async signTx(edgeTransaction: EdgeTransaction): Promise<EdgeTransaction> {
    return edgeTransaction
  }

  async broadcastTx(
    edgeTransaction: EdgeTransaction,
    opts?: EdgeEnginePrivateKeyOptions
  ): Promise<EdgeTransaction> {
    const { proposalBase64 } = getOtherParams(edgeTransaction)
    if (proposalBase64 == null) {
      throw new Error('Missing proposalBase64 from makeSpend')
    }
    const hushPrivateKeys = asHushPrivateKeys(this.pluginId)(
      opts?.privateKeys
    )

    const txParams: CreateTransferOpts = {
      proposalBase64,
      mnemonicSeed: hushPrivateKeys.mnemonic
    }

    try {
      const synchronizer = await this.synchronizerPromise
      const txid = await synchronizer.createTransfer(txParams)
      if (typeof txid !== 'string') {
        throw new Error(txid.errorMessage)
      }
      edgeTransaction.txid = txid
      edgeTransaction.date = Date.now() / 1000
      this.warn(`SUCCESS broadcastTx\n${cleanTxLogs(edgeTransaction)}`)
    } catch (e: any) {
      this.warn('FAILURE broadcastTx failed: ', e)
      throw e
    }
    return edgeTransaction
  }

  async getAddresses(): Promise<EdgeAddress[]> {
    const getSynchronizerAddresses = async (): Promise<EdgeAddress[]> => {
      const synchronizer = await this.synchronizerPromise
      const { saplingAddress, transparentAddress, unifiedAddress } =
        await synchronizer.deriveUnifiedAddress()
      const addresses: EdgeAddress[] = [
        {
          addressType: 'unifiedAddress',
          publicAddress: unifiedAddress
        },
        {
          addressType: 'saplingAddress',
          publicAddress: saplingAddress
        },
        {
          addressType: 'transparentAddress',
          publicAddress: transparentAddress
        }
      ]

      this.otherData.cachedAddresses = addresses
      this.walletLocalDataDirty = true

      return addresses
    }

    if (this.otherData.cachedAddresses == null) {
      return await getSynchronizerAddresses()
    } else {
      getSynchronizerAddresses().catch(e => {
        throw e
      })
      return this.otherData.cachedAddresses
    }
  }
}

export async function makeCurrencyEngine(
  env: PluginEnvironment<HushNetworkInfo>,
  tools: HushTools,
  walletInfo: EdgeWalletInfo,
  opts: EdgeCurrencyEngineOptions
): Promise<EdgeCurrencyEngine> {
  const safeWalletInfo = asSafeHushWalletInfo(walletInfo)
  const hushIo =
    (env.nativeIo.hush as HushIo) ??
    env.nativeIo['edge-currency-accountbased']?.hush
  if (hushIo == null) {
    throw new Error('Need hush native IO')
  }

  const engine = new HushEngine(
    env,
    tools,
    safeWalletInfo,
    opts,
    hushIo.makeSynchronizer
  )

  await engine.loadEngine()

  return engine
}

const extractFeeFromProposeTransferErrorString = (str: string): string => {
  const regex = /(\d+)/g
  const matches = str.match(regex)

  if (matches == null || matches.length !== 2) {
    throw new Error('Error parsing proposeTransfer error string')
  }
  const balance = parseInt(matches[0]).toString()
  const fee = sub(parseInt(matches[1]).toString(), balance)
  return fee
}
