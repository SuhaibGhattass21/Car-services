import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Res,
  BadRequestException,
  HttpException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { SESSION_COOKIE, CSRF_COOKIE } from './session-middleware'
import {
  InvalidInput,
  newToken,
  activationOf,
  challengeOf,
  factorOf,
  loginOf,
} from '../domain/credentials'
import { Denied, StaffSignIn } from '../application/staff-login'
import { IssueChallenge } from '../application/issue-challenge'
import { ActivateFactor } from '../application/activate-factor'
import { ActivateStaff } from '../application/activate-staff'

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
  ) {}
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
      if (origin) {
        const opts = {
          secure: true,
          sameSite: 'strict',
          path: '/api/v1',
          expires: new Date(out.expires_at),
        }
        res.cookie(SESSION_COOKIE, out.token, { ...opts, httpOnly: true })
        // Readable by the page so it can echo the value in X-CSRF-Token (double submit).
        res.cookie(CSRF_COOKIE, newToken(), { ...opts, httpOnly: false })
      }
      return out.withToken
        ? { token: out.token, expires_at: out.expires_at }
        : { expires_at: out.expires_at }
    } catch (e) {
      if (e instanceof Denied)
        throw new HttpException({ code: e.code, message: e.message, correlation }, e.status)
      throw e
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
      if (e instanceof Denied)
        throw new HttpException({ code: e.code, message: e.message, correlation }, e.status)
      throw e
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
      if (e instanceof Denied)
        throw new HttpException({ code: e.code, message: e.message, correlation }, e.status)
      throw e
    }
  }
  @Post('challenges')
  @HttpCode(200)
  async challenge(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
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
      const out = await this.challenges.execute(input, { key })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      if (e instanceof Denied)
        throw new HttpException({ code: e.code, message: e.message, correlation }, e.status)
      throw e
    }
  }
}
