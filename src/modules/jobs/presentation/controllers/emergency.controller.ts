import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { EmergencyService } from '../../application/services/emergency.service'
import { contactOf, evidenceOf, newEmergencyOf, resendOf } from '../../domain/rules/emergency.rules'

const keyOk = (k: string | undefined): k is string => !!k && k.length <= 200
/** Guest intake. No session: the phone code and the request capability are the only credentials. */
@Controller('emergency')
export class EmergencyController {
  constructor(private readonly emergency: EmergencyService) {}
  @Post()
  @HttpCode(200)
  async create(
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        value = newEmergencyOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the emergency fields', correlation)
        throw e
      }
      if (!keyOk(key)) throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.emergency.create(value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/contact')
  @HttpCode(200)
  async contact(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        if (!isUuid(id)) throw new InvalidInput()
        value = contactOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the code fields', correlation)
        throw e
      }
      if (!keyOk(key)) throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.emergency.contact(id.toLowerCase(), value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/resend')
  @HttpCode(200)
  async resend(
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        if (!isUuid(id)) throw new InvalidInput()
        value = resendOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the phone', correlation)
        throw e
      }
      if (!keyOk(key)) throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.emergency.resend(id.toLowerCase(), value, { key, correlation })
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/evidence')
  @HttpCode(200)
  async evidence(
    @Req() _req: unknown,
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-request-capability') capability: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        if (!isUuid(id)) throw new InvalidInput()
        value = evidenceOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the evidence fields', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!keyOk(key) || version === undefined)
        throw bad('INVALID_INPUT', 'Check the Idempotency-Key and If-Match', correlation)
      const out = await this.emergency.evidence(id.toLowerCase(), capability, value.assets, version, {
        key,
        correlation,
      })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
