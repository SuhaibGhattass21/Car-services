import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  HttpCode,
  Post,
  Query,
  Req,
  Res,
  BadRequestException,
  HttpException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { SESSION_COOKIE, CSRF_COOKIE } from '../middleware/session.middleware'
import { requireActor, type Actor } from '../../../../shared/actor'
import { Denied, DomainError, Unauthenticated } from '../../../../shared/errors'
import { problem } from '../../../../shared/http'
import { ReadMe } from '../../application/services/read-me.service'
import { Logout } from '../../application/services/logout.service'
import { ListSessions } from '../../application/services/list-sessions.service'
import { sessionQueryOf } from '../../domain/rules/session-query.rules'
import { ResetPassword } from '../../application/services/reset-password.service'
import { EnrollMfa } from '../../application/services/enroll-mfa.service'
import { Recover } from '../../application/services/recover.service'
import { RevokeSession } from '../../application/services/revoke-session.service'
import { Refresh } from '../../application/services/refresh.service'
import { VerifyCustomer } from '../../application/services/verify-customer.service'
import {
  newToken,
  activationOf,
  challengeOf,
  factorOf,
  loginOf,
  verifyOf,
  recoverOf,
  resetOf,
  mfaEnrollOf,
} from '../../domain/rules/credentials.rules'
import { InvalidInput } from '../../../../shared/errors'
import { StaffSignIn } from '../../application/services/staff-login.service'
import { IssueChallenge } from '../../application/services/issue-challenge.service'
import { ActivateFactor } from '../../application/services/activate-factor.service'
import { ActivateStaff } from '../../application/services/activate-staff.service'

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
type Reply = {
  setHeader(name: string, value: string): void
  cookie(name: string, value: string, options: Record<string, unknown>): void
}
@Controller('auth')
export class IdentityController {
  constructor(
    private readonly signIn: StaffSignIn,
    private readonly activation: ActivateStaff,
    private readonly factor: ActivateFactor,
    private readonly challenges: IssueChallenge,
    private readonly me: ReadMe,
    private readonly logout: Logout,
    private readonly verifier: VerifyCustomer,
    private readonly refresher: Refresh,
    private readonly sessions: ListSessions,
    private readonly revoker: RevokeSession,
    private readonly recovery: Recover,
    private readonly resetter: ResetPassword,
    private readonly enrollment: EnrollMfa,
  ) {}
  @Get('me')
  async current(@Req() req: { actor?: Actor }, @Res({ passthrough: true }) res: Reply) {
    const correlation = randomUUID()
    try {
      const out = await this.me.execute(requireActor(req))
      if (!out) throw new Unauthenticated()
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('logout')
  @HttpCode(200)
  async signOut(
    @Req() req: { actor?: Actor },
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let actor: Actor
    try {
      actor = requireActor(req)
    } catch (e) {
      throw unauthorized(e, correlation)
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.logout.execute(actor, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      if (actor.via === 'cookie') {
        const gone = { secure: true, sameSite: 'strict', path: '/api/v1', expires: new Date(0) }
        res.cookie(SESSION_COOKIE, '', { ...gone, httpOnly: true })
        res.cookie(CSRF_COOKIE, '', { ...gone, httpOnly: false })
      }
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('verify')
  @HttpCode(200)
  async verify(
    @Body() body: unknown,
    @Req() req: { actor?: Actor },
    @Headers('idempotency-key') key: string | undefined,
    @Headers('user-agent') agent: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = verifyOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the verification fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.verifier.execute(input, {
        key,
        device: (agent ?? 'unknown').slice(0, 200),
        correlation,
        current: req.actor,
        withToken: !origin,
      })
      res.setHeader('Cache-Control', 'no-store')
      if (origin) setSessionCookies(res, out.token, out.expires_at)
      return out.withToken
        ? { token: out.token, expires_at: out.expires_at }
        : { expires_at: out.expires_at }
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: { actor?: Actor },
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let actor: Actor
    try {
      actor = requireActor(req)
    } catch (e) {
      throw unauthorized(e, correlation)
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.refresher.execute(actor, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      // Cookie sessions get a new cookie and CSRF value and no token in the body.
      if (actor.via === 'cookie') {
        setSessionCookies(res, out.token, out.expires_at)
        return { expires_at: out.expires_at }
      }
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Get('sessions')
  async mine(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let actor: Actor
    try {
      actor = requireActor(req)
    } catch (e) {
      throw unauthorized(e, correlation)
    }
    let q
    try {
      q = sessionQueryOf(actor.principal, query)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_QUERY',
        message: 'Check the session filters',
        correlation,
      })
    }
    res.setHeader('Cache-Control', 'no-store')
    return this.sessions.execute(q)
  }
  @Post('sessions/:id/revoke')
  @HttpCode(200)
  async revokeSession(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let actor: Actor
    try {
      actor = requireActor(req)
    } catch (e) {
      throw unauthorized(e, correlation)
    }
    // If-Match carries the quoted decimal row version, for example "2".
    const version = /^"(0|[1-9]\d{0,8})"$/.exec(match ?? '')?.[1]
    if (!SESSION_ID.test(id) || version === undefined || !key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the session id, Idempotency-Key and If-Match',
        correlation,
      })
    try {
      const out = await this.revoker.execute(
        actor,
        { id: id.toLowerCase(), version: Number(version) },
        { key, correlation },
      )
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      if (actor.via === 'cookie' && out.id === actor.session) {
        const gone = { secure: true, sameSite: 'strict', path: '/api/v1', expires: new Date(0) }
        res.cookie(SESSION_COOKIE, '', { ...gone, httpOnly: true })
        res.cookie(CSRF_COOKIE, '', { ...gone, httpOnly: false })
      }
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('recover')
  @HttpCode(200)
  async recover(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = recoverOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the recovery fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.recovery.execute(input, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('reset')
  @HttpCode(200)
  async reset(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = resetOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the reset fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.resetter.execute(input, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('mfa/enroll')
  @HttpCode(200)
  async enrollMfa(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let actor: Actor
    try {
      actor = requireActor(req)
    } catch (e) {
      throw unauthorized(e, correlation)
    }
    let input
    try {
      input = mfaEnrollOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the enrollment fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.enrollment.execute(actor, input, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw unauthorized(e, correlation)
    }
  }
  @Post('staff')
  @HttpCode(200)
  async staff(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('user-agent') agent: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = loginOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the sign-in fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.signIn.execute(input, {
        key,
        device: (agent ?? 'unknown').slice(0, 200),
        correlation,
        withToken: !origin,
      })
      res.setHeader('Cache-Control', 'no-store')
      // Browser clients receive the token only as an HttpOnly cookie. Other clients receive it in the body.
      if (origin) setSessionCookies(res, out.token, out.expires_at)
      return out.withToken
        ? { token: out.token, expires_at: out.expires_at }
        : { expires_at: out.expires_at }
    } catch (e) {
      throw refused(e, correlation)
    }
  }
  @Post('activate')
  @HttpCode(200)
  async activate(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = activationOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the activation fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.activation.execute(input, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw refused(e, correlation)
    }
  }
  @Post('activation-factor')
  @HttpCode(200)
  async activationFactor(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = factorOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the enrollment fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.factor.execute(input, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw refused(e, correlation)
    }
  }
  @Post('challenges')
  @HttpCode(200)
  async challenge(
    @Body() body: unknown,
    @Req() req: { actor?: Actor },
    @Headers('idempotency-key') key: string | undefined,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    let input
    try {
      input = challengeOf(body)
    } catch (e) {
      if (!(e instanceof InvalidInput)) throw e
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Check the challenge fields',
        correlation,
      })
    }
    if (!key || key.length > 200)
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: 'Idempotency-Key is required',
        correlation,
      })
    try {
      const out = await this.challenges.execute(input, {
        key,
        actor: req.actor,
        capability: capability?.slice(0, 500),
        correlation,
      })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw refused(e, correlation)
    }
  }
}

/** Maps a missing session and domain denials to Problem bodies. Anything else is rethrown. */
function unauthorized(e: unknown, correlation: string): unknown {
  if (e instanceof Unauthenticated)
    return new HttpException({ code: 'SESSION_REQUIRED', message: 'Sign in again', correlation }, 401)
  return refused(e, correlation)
}
/** Maps a typed refusal to its Problem body. Anything else is rethrown as is. */
function refused(e: unknown, correlation: string): unknown {
  return e instanceof Denied || e instanceof DomainError ? problem(e, correlation) : e
}

/** Browser clients get the token only as an HttpOnly cookie, plus a readable value for the CSRF double submit. */
function setSessionCookies(res: Reply, token: string, expiresAt: string) {
  const opts = { secure: true, sameSite: 'strict', path: '/api/v1', expires: new Date(expiresAt) }
  res.cookie(SESSION_COOKIE, token, { ...opts, httpOnly: true })
  res.cookie(CSRF_COOKIE, newToken(), { ...opts, httpOnly: false })
}
