import type {
  Addresses,
  BalanceEvent,
  CreateTransferOpts,
  ErrorEvent,
  InitializerConfig,
  ProposalSuccess,
  ProposeTransferOpts,
  ShieldFundsInfo,
  SpendFailure,
  StatusEvent,
  Synchronizer,
  Tools,
  TransactionEvent,
  UpdateEvent
} from 'react-native-hush'
import { bridgifyObject, emit, onMethod, Subscriber } from 'yaob'

export interface HushEvents {
  balanceChanged: BalanceEvent
  error: ErrorEvent
  statusChanged: StatusEvent
  transactionsChanged: TransactionEvent
  update: UpdateEvent
}

export interface HushSynchronizer {
  on: Subscriber<HushEvents>
  createTransfer: (opts: CreateTransferOpts) => Promise<string | SpendFailure>
  deriveUnifiedAddress: () => Promise<Addresses>
  proposeTransfer: (opts: ProposeTransferOpts) => Promise<ProposalSuccess>
  proposeFulfillingPaymentURI: (paymentUri: string) => Promise<ProposalSuccess>
  rescan: () => Promise<void>
  shieldFunds: (shieldFundsInfo: ShieldFundsInfo) => Promise<string>
  stop: () => Promise<string>
}

export interface HushIo {
  readonly Tools: typeof Tools
  readonly makeSynchronizer: (
    config: InitializerConfig
  ) => Promise<HushSynchronizer>
}

export function makeHushIo(): HushIo {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const rnhush = require('react-native-hush')

  return bridgifyObject<HushIo>({
    Tools: bridgifyObject(rnhush.Tools),

    async makeSynchronizer(config) {
      const realSynchronizer: Synchronizer = await rnhush.makeSynchronizer(
        config
      )

      realSynchronizer.subscribe({
        onBalanceChanged(event: any): void {
          emit(out, 'balanceChanged', event)
        },
        onStatusChanged(status: any): void {
          emit(out, 'statusChanged', status)
        },
        onTransactionsChanged(event: any): void {
          emit(out, 'transactionsChanged', event)
        },
        onUpdate(event: any): void {
          emit(out, 'update', event)
        },
        onError(event: any): void {
          emit(out, 'error', event)
        }
      })

      const out: HushSynchronizer = bridgifyObject({
        on: onMethod,
        deriveUnifiedAddress: async () => {
          return await realSynchronizer.deriveUnifiedAddress()
        },
        rescan: async () => {
          return await realSynchronizer.rescan()
        },
        proposeTransfer: async proposeTransferOpts => {
          return await realSynchronizer.proposeTransfer(proposeTransferOpts)
        },
        proposeFulfillingPaymentURI: async paymentUri => {
          return await realSynchronizer.proposeFulfillingPaymentURI(paymentUri)
        },
        createTransfer: async transferOpts => {
          return await realSynchronizer.createTransfer(transferOpts)
        },
        shieldFunds: async shieldFundsInfo => {
          return await realSynchronizer.shieldFunds(shieldFundsInfo)
        },
        stop: async () => {
          return await realSynchronizer.stop()
        }
      })

      return out
    }
  })
}
