import { z } from 'zod'

import { freezeTagIds } from '@/features/tags/tags-contract'
import { readEndpoint, writeEndpoint } from '@/lib/api/runtime-schema'

const positiveId = z.number().int().positive().safe()
const currencyCode = z.string().regex(/^[A-Z]{3}$/)

export const transactionTypeSchema = z.object({
  transactionTypeKey: positiveId,
  name: z.string().trim().min(1).max(100),
})

export const transactionTypesResponseSchema = z.object({
  transactionTypes: z.array(transactionTypeSchema),
})

export const settlementCurrencySchema = z.object({
  currencyKey: positiveId,
  code: currencyCode,
  description: z.string().max(255).nullish(),
})

export const settlementCurrenciesResponseSchema = z.object({
  currencies: z.array(settlementCurrencySchema),
})

export type TransactionTypeDto = z.infer<typeof transactionTypeSchema>
export type SettlementCurrencyDto = z.infer<typeof settlementCurrencySchema>

export const transactionTypesEndpoint = readEndpoint({
  method: 'GET',
  path: '/v1/account/transaction-types',
  schema: transactionTypesResponseSchema,
})

export const settlementCurrenciesEndpoint = readEndpoint({
  method: 'GET',
  path: '/v1/account/currencies',
  schema: settlementCurrenciesResponseSchema,
})

export type ManualTransactionDraft = Readonly<{
  accountId: number
  destinationAccountId?: number | null
  incomingDescription?: string
  outgoingDescription?: string
  transactionDate: string
  transactionTypeId: number
  settlementAmount: string
  settlementCurrencyId: number
  categoryId?: number | null
  tagIds?: readonly number[]
  description?: string
  notes?: string
}>

export type ManualTransactionPayload = Readonly<{
  transactionDate: string
  destinationAccountId?: number
  incomingDescription?: string
  outgoingDescription?: string
  transactionTypeId: string
  settlementAmount: string
  settlementCurrencyId: string
  categoryId?: string
  tagIds?: readonly number[]
  description?: string
  notes?: string
}>

export type FrozenManualTransaction = Readonly<{
  accountId: number
  payload: ManualTransactionPayload
}>

const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const unsignedPositiveAmount = z.string().trim().regex(/^(?:\d+\.?\d*|\.\d+)$/).refine((value) => {
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0
})

const todayDateOnly = (now: Date): string => {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const parsePastOrPresentDate = (value: string, now: Date): string => {
  const parsed = dateOnly.parse(value)
  const instant = new Date(`${parsed}T12:00:00.000Z`)
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== parsed || parsed > todayDateOnly(now)) {
    throw new Error('Transaction date must be a real, nonfuture date.')
  }
  return instant.toISOString()
}

/** Resolves form values into the exact mixed string/number API body and drops all deferred fields. */
export function freezeManualTransaction(draft: ManualTransactionDraft, now = new Date()): FrozenManualTransaction {
  const accountId = positiveId.parse(draft.accountId)
  const transactionTypeId = positiveId.parse(draft.transactionTypeId)
  const settlementCurrencyId = positiveId.parse(draft.settlementCurrencyId)
  const settlementAmount = unsignedPositiveAmount.parse(draft.settlementAmount)
  const categoryId = draft.destinationAccountId != null || draft.categoryId == null
    ? null
    : positiveId.parse(draft.categoryId)
  const tagIds = freezeTagIds(draft.tagIds ?? [])
  const description = draft.description?.trim() ?? ''
  if (description.length > 500) throw new Error('Description is too long.')
  const notes = draft.notes?.trim() ?? ''
  if (notes.length > 1000) throw new Error('Note is too long.')
  const transfer = draft.destinationAccountId == null ? {} : {
    destinationAccountId: positiveId.parse(draft.destinationAccountId),
    incomingDescription: z.string().trim().min(1).max(500).parse(draft.incomingDescription),
    outgoingDescription: z.string().trim().min(1).max(500).parse(draft.outgoingDescription),
  }
  const isTransfer = 'destinationAccountId' in transfer
  if (isTransfer && transfer.destinationAccountId === accountId) throw new Error('Transfer accounts must be different.')

  return Object.freeze({
    accountId,
    payload: Object.freeze({
      transactionDate: parsePastOrPresentDate(draft.transactionDate, now),
      transactionTypeId: String(transactionTypeId),
      settlementAmount,
      settlementCurrencyId: String(settlementCurrencyId),
      ...transfer,
      ...(!isTransfer && categoryId !== null ? { categoryId: String(categoryId) } : {}),
      // Only when there are tags, so a server without tag support never sees the field.
      ...(tagIds.length > 0 ? { tagIds } : {}),
      ...(description ? { description } : {}),
      ...(notes ? { notes } : {}),
    }),
  })
}

export function createManualTransactionEndpoint(accountId: number) {
  positiveId.parse(accountId)
  return writeEndpoint({
    method: 'POST',
    path: `/v1/account/${accountId}/transaction`,
    schema: z.undefined(),
  })
}

const OUTGOING_TYPES = new Set(['atm', 'card_payment', 'fee', 'fees', 'loan', 'payment', 'transfer_out'])
export const transactionDirection = (typeName: string): 'debit' | 'credit' => (
  OUTGOING_TYPES.has(typeName.toLocaleLowerCase('en-US')) ? 'debit' : 'credit'
)
