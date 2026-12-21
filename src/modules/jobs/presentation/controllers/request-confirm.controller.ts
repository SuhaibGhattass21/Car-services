import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { RequestConfirmService } from '../../application/services/confirm-request.service'

@Controller('requests')
export class RequestConfirmController {
  constructor(private readonly confirmations: RequestConfirmService) {}
  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(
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
      // The operation takes no body. Nothing or an empty object is accepted.
      const empty =
        body === undefined ||
        (typeof body === 'object' &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).length === 0)
      const version = versionOf(match)
      if (!empty || !isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.confirmations.confirm(actor, id.toLowerCase(), version, {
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
