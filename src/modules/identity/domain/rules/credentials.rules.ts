import { InvalidInput } from '../../../../shared/errors'
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
} from 'node:crypto'

export type StaffLogin = { login: string; password: string; second_factor?: string }

export function loginOf(body: unknown): StaffLogin {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['login', 'password', 'second_factor'].includes(k)))
    throw new InvalidInput()
  const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max
  if (!text(b.login, 254) || !text(b.password, 256)) throw new InvalidInput()
  if (
    b.second_factor !== undefined &&
    !(typeof b.second_factor === 'string' && /^\d{6}$/.test(b.second_factor))
  )
    throw new InvalidInput()
  return {
    login: (b.login as string).trim().toLowerCase(),
    password: b.password as string,
    second_factor: b.second_factor as string | undefined,
  }
}

const N = 16384,
  R = 8,
  P = 1
const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) =>
    scrypt(password.normalize('NFKC'), salt, 32, { N, r: R, p: P, maxmem: 64 * 1024 * 1024 }, (e, k) =>
      e ? fail(e) : ok(k),
    ),
  )

/** Stored form: scrypt$N$r$p$salt$hash (base64url). */
export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return [
    'scrypt',
    N,
    R,
    P,
    salt.toString('base64url'),
    (await derive(password, salt)).toString('base64url'),
  ].join('$')
}
const DUMMY = hashPassword('not-a-real-password')
export async function checkPassword(password: string, stored: string | null) {
  const parts = (stored ?? '').split('$')
  const known = parts.length === 6 && parts[0] === 'scrypt' && Number(parts[1]) === N
  const [salt, want] = known
    ? [Buffer.from(parts[4], 'base64url'), Buffer.from(parts[5], 'base64url')]
    : [Buffer.from((await DUMMY).split('$')[4], 'base64url'), Buffer.alloc(32)]
  const got = await derive(password, salt)
  return known && want.length === got.length && timingSafeEqual(got, want)
}

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function unbase32(s: string) {
  let bits = 0,
    value = 0
  const out: number[] = []
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(c)
    if (i < 0) throw new InvalidInput()
    value = (value << 5) | i
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}
const codeAt = (secret: Buffer, step: number) => {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const h = createHmac('sha1', secret).update(counter).digest()
  const o = h[19] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** RFC 6238 TOTP, 30 s step, one step of clock drift. Returns the matched step or null. */
export function matchTotp(secretBase32: string, code: string, now = Date.now()) {
  const secret = unbase32(secretBase32),
    step = Math.floor(now / 30000)
  for (const s of [step, step - 1, step + 1]) {
    const want = Buffer.from(codeAt(secret, s)),
      got = Buffer.from(code)
    if (want.length === got.length && timingSafeEqual(want, got)) return s
  }
  return null
}

const keyOf = (b64: string | undefined) => {
  const k = Buffer.from(b64 ?? '', 'base64')
  if (k.length !== 32) throw Error('MFA key missing or invalid')
  return k
}
export function sealSecret(plain: string, key = process.env.MFA_KEY) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', keyOf(key), iv)
  const body = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
export function openSecret(cipher: string, key = process.env.MFA_KEY) {
  const raw = Buffer.from(cipher, 'base64')
  const d = createDecipheriv('aes-256-gcm', keyOf(key), raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

export const newToken = () => randomBytes(32).toString('base64url')
export const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex')
/** Roles that always need an enrolled second factor. Codes are assumed until reference roles are loaded. */
export const MFA_ROLES = ['super_admin', 'finance_approver']

export const MIN_PASSWORD = 12 // Proposed minimum. Not an approved policy.
export function activationOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['invitation', 'password'].includes(k))) throw new InvalidInput()
  const { invitation, password } = b
  if (typeof invitation !== 'string' || invitation.length < 1 || invitation.length > 200)
    throw new InvalidInput()
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 256)
    throw new InvalidInput()
  return { invitation, password }
}

/** The authenticator secret is shown to the user as base32, often in groups of four. Spaces and case are ignored. */
export function mfaEnrollOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['enrollment', 'code'].includes(k))) throw new InvalidInput()
  const { enrollment, code } = b
  if (typeof enrollment !== 'string' || enrollment.length > 100) throw new InvalidInput()
  const secret = enrollment.replace(/[\s-]/g, '').toUpperCase()
  if (!/^[A-Z2-7]{16,64}$/.test(secret)) throw new InvalidInput()
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new InvalidInput()
  return { secret, code }
}

export function resetOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['recovery', 'password'].includes(k))) throw new InvalidInput()
  const { recovery, password } = b
  if (typeof recovery !== 'string' || recovery.length < 1 || recovery.length > 200)
    throw new InvalidInput()
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || password.length > 256)
    throw new InvalidInput()
  return { recovery, password }
}

export function recoverOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'login')) throw new InvalidInput()
  if (typeof b.login !== 'string' || b.login.length < 1 || b.login.length > 254) throw new InvalidInput()
  const login = b.login.trim().toLowerCase()
  if (!login) throw new InvalidInput()
  return { login }
}

export function factorOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['enrollment', 'code'].includes(k))) throw new InvalidInput()
  const { enrollment, code } = b
  if (typeof enrollment !== 'string' || enrollment.length < 1 || enrollment.length > 200)
    throw new InvalidInput()
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new InvalidInput()
  return { enrollment, code }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function verifyOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['challenge_id', 'code', 'full_name'].includes(k)))
    throw new InvalidInput()
  const { challenge_id, code, full_name } = b
  if (typeof challenge_id !== 'string' || !UUID.test(challenge_id)) throw new InvalidInput()
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new InvalidInput()
  let name: string | undefined
  if (full_name !== undefined) {
    if (typeof full_name !== 'string') throw new InvalidInput()
    name = full_name.trim()
    if (name.length < 1 || name.length > 120) throw new InvalidInput()
  }
  return { challenge: challenge_id.toLowerCase(), code, fullName: name }
}
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, '0')
/** Keyed digest bound to the challenge id so a stored value cannot be tested offline without the key. */
export const codeDigest = (challenge: string, code: string, key = process.env.MFA_KEY) =>
  createHmac('sha256', keyOf(key))
    .update(challenge + '\n' + code)
    .digest('hex')
/** Keyed tag for a self-contained token. The prefix keeps it apart from code digests made with the same key. */
export const tokenTag = (body: string, key = process.env.MFA_KEY) =>
  createHmac('sha256', keyOf(key))
    .update('token\n' + body)
    .digest('base64url')
export const sameDigest = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export const PUBLIC_PURPOSES = ['login', 'register']
const PURPOSES = ['login', 'register', 'dispatch', 'quote', 'step_up']
export type ChallengeRequest = { phone: string; purpose: string; target?: string; revision?: number }
export function challengeOf(body: unknown): ChallengeRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['phone', 'purpose', 'target', 'revision'].includes(k)))
    throw new InvalidInput()
  const { phone, purpose, target, revision } = b
  if (typeof phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(phone)) throw new InvalidInput()
  if (typeof purpose !== 'string' || !PURPOSES.includes(purpose)) throw new InvalidInput()
  if (
    target !== undefined &&
    !(
      typeof target === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target)
    )
  )
    throw new InvalidInput()
  if (
    revision !== undefined &&
    !(Number.isInteger(revision) && (revision as number) >= 0 && (revision as number) <= 2147483647)
  )
    throw new InvalidInput()
  if (
    (purpose === 'dispatch' || purpose === 'quote') &&
    (target === undefined || revision === undefined)
  )
    throw new InvalidInput()
  // Only dispatch and quote codes are bound to a target and revision.
  if (
    !(purpose === 'dispatch' || purpose === 'quote') &&
    (target !== undefined || revision !== undefined)
  )
    throw new InvalidInput()
  return {
    phone,
    purpose,
    target: target as string | undefined,
    revision: revision as number | undefined,
  }
}
