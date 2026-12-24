import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'

export const DEVICE_PLATFORMS = ['ios', 'android']
export type DeviceView = { id: string; platform: string; created_at: string }
export type NewDevice = { platform: string; push_token: string }
export function newDeviceOf(body: unknown): NewDevice {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['platform', 'push_token'].includes(k))) throw new InvalidInput()
  if (typeof b.platform !== 'string' || !DEVICE_PLATFORMS.includes(b.platform)) throw new InvalidInput()
  if (
    typeof b.push_token !== 'string' ||
    b.push_token.length < 8 ||
    b.push_token.length > 4096 ||
    /\s/.test(b.push_token)
  )
    throw new InvalidInput()
  return { platform: b.platform, push_token: b.push_token }
}
export const DEVICE_LISTING = 'devices'

/** A key of its own for push tokens, derived from the platform secret so no new setting is needed. */
const keyOf = (secret = process.env.MFA_KEY) => {
  const root = Buffer.from(secret ?? '', 'base64')
  if (root.length !== 32) throw Error('Platform key missing or invalid')
  return Buffer.from(hkdfSync('sha256', root, Buffer.alloc(0), 'push-token-v1', 32))
}
export function sealToken(plain: string, secret = process.env.MFA_KEY) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', keyOf(secret), iv)
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
export function openToken(cipher: string, secret = process.env.MFA_KEY) {
  const raw = Buffer.from(cipher, 'base64')
  const d = createDecipheriv('aes-256-gcm', keyOf(secret), raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}
