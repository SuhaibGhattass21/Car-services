import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { JobReleaseService } from '../../application/services/job-release.service'

/** Releasing a finished job. The job itself is read in the jobs module. */
@Controller('jobs')
export class JobReleaseController {
  constructor(private readonly releasing: JobReleaseService) {}
  @Post(':id/release')
  @HttpCode(200)
  async release(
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
      const out = await this.releasing.release(actor, id.toLowerCase(), version, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
