import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type PhoneChange = {
  new_phone: string
  old_challenge: string
  old_code: string
  new_challenge: string
  new_code: string
}
const code = (v: unknown) => {
  if (typeof v !== 'string' || v.length < 1 || v.length > 20) throw new InvalidInput()
  return v
}
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function phoneChangeOf(body: unknown): PhoneChange {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['new_phone', 'old_challenge', 'old_code', 'new_challenge', 'new_code']
  if (Object.keys(b).some((k) => !keys.includes(k)) || keys.some((k) => b[k] === undefined))
    throw new InvalidInput()
  if (typeof b.new_phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(b.new_phone))
    throw new InvalidInput()
  const v = {
    new_phone: b.new_phone,
    old_challenge: uuid(b.old_challenge),
    old_code: code(b.old_code),
    new_challenge: uuid(b.new_challenge),
    new_code: code(b.new_code),
  }
  if (v.old_challenge === v.new_challenge) throw new InvalidInput()
  return v
}
