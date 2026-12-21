import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { RepresentativeService } from '../../application/services/representative.service'
import { preauthorizationOf } from '../../domain/rules/delegation.rules'

@Controller('representatives')
export class DelegationController {
  constructor(private readonly delegation: RepresentativeService) {}
  @Post('prepare')
  @HttpCode(200)
  async prepare(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = preauthorizationOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the representative fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.delegation.prepare(actor, value, { key, id: randomUUID() })
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/revoke')
  @HttpCode(200)
  async revoke(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      // This operation takes no body.
      if (
        body !== undefined &&
        !(typeof body === 'object' && body !== null && Object.keys(body).length === 0)
      )
        throw bad('INVALID_INPUT', 'This operation takes no body', correlation)
      const version = versionOf(match)
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.delegation.revoke(actor, id.toLowerCase(), version, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
