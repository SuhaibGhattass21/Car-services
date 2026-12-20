import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, versionOf, type Reply } from '../../identity/presentation/http'
import { JobCloseService } from '../application/job-close'

@Controller('jobs')
export class JobCloseController {
  constructor(private readonly closing: JobCloseService) {}
  @Post(':id/close')
  @HttpCode(200)
  async close(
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
      if (
        body !== undefined &&
        !(typeof body === 'object' && body !== null && Object.keys(body).length === 0)
      )
        throw bad('INVALID_INPUT', 'This operation takes no body', correlation)
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.closing.close(actor, id.toLowerCase(), version, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
