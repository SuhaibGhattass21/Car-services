import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** Expense categories are the active options of this reference family, so only approved ones are accepted. */
export const EXPENSE_CATEGORY_FAMILY = 'expense_category'
export const EXPENSE_STATES = ['draft', 'approved', 'disputed', 'void']
const MAX_MINOR = 1_000_000_000_000
export type Expense = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job?: string
  purchase?: string
  provider?: string
  payee: string
  category: string
  /** EGP minor units. */
  amount: number
  incurred: string
  due?: string
  document?: string
  evidence?: string
  state: string
}
export const EXPENSE_FILTERS = ['job', 'purchase', 'provider', 'category', 'evidence', 'state']
export type ExpenseFilters = Partial<
  Record<'job' | 'purchase' | 'provider' | 'category' | 'evidence' | 'state', string>
>
export function expenseFiltersOf(q: Record<string, unknown>): ExpenseFilters {
  const f: ExpenseFilters = {}
  for (const k of ['job', 'purchase', 'provider', 'category', 'evidence'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!EXPENSE_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const expenseListing = (f: ExpenseFilters) =>
  'expenses:' + JSON.stringify([f.job, f.purchase, f.provider, f.category, f.evidence, f.state])

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export type NewExpense = {
  job?: string
  purchase?: string
  provider?: string
  payee: string
  category: string
  amount: number
  incurred: string
  due?: string
  document?: string
  evidence?: string
}
export function newExpenseOf(body: unknown): NewExpense {
  const b = obj(body, [
    'job',
    'purchase',
    'provider',
    'payee',
    'category',
    'amount',
    'incurred',
    'due',
    'document',
    'evidence',
  ])
  if (
    typeof b.amount !== 'number' ||
    !Number.isInteger(b.amount) ||
    b.amount < 1 ||
    b.amount > MAX_MINOR
  )
    throw new InvalidInput()
  const v: NewExpense = {
    payee: text(b.payee, 200),
    category: id(b.category),
    amount: b.amount,
    incurred: instant(b.incurred),
  }
  for (const k of ['job', 'purchase', 'provider', 'evidence'] as const)
    if (b[k] !== undefined) v[k] = id(b[k])
  if (b.due !== undefined) v.due = instant(b.due)
  if (v.due && Date.parse(v.due) < Date.parse(v.incurred)) throw new InvalidInput()
  if (b.document !== undefined) v.document = text(b.document, 200)
  return v
}
export const expenseReasonOf = (body: unknown) => ({ reason: text(obj(body, ['reason']).reason, 2000) })
