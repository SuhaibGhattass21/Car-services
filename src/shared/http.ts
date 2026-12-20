import { BadRequestException, HttpException } from '@nestjs/common'
import { Unauthenticated, Denied, DomainError, KIND_STATUS } from './errors'

export type Reply = { setHeader(name: string, value: string): void }
/** Maps a missing session and domain denials to Problem bodies. Anything else is rethrown as is. */
export const problem = (e: unknown, correlation: string): unknown => {
  if (e instanceof Unauthenticated)
    return new HttpException({ code: 'SESSION_REQUIRED', message: 'Sign in again', correlation }, 401)
  if (e instanceof Denied)
    return new HttpException({ code: e.code, message: e.message, correlation }, e.status)
  if (e instanceof DomainError)
    return new HttpException({ code: e.code, message: e.message, correlation }, KIND_STATUS[e.kind])
  return e
}
export const bad = (code: string, message: string, correlation: string) =>
  new BadRequestException({ code, message, correlation })
/** If-Match carries the quoted decimal row version, for example "2". */
export const versionOf = (header: string | undefined) => {
  const v = /^"(0|[1-9]\d{0,8})"$/.exec(header ?? '')?.[1]
  return v === undefined ? undefined : Number(v)
}
