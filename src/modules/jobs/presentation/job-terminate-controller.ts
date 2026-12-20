import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, versionOf, type Reply } from '../../identity/presentation/http'
import { JobTerminateService } from '../application/job-terminate'
import { terminationOf } from '../domain/job-terminate'

@Controller('jobs')
export class JobTerminateController {
  constructor(private readonly terminating: JobTerminateService) {}
  @Post(':id/terminate')
  @HttpCode(200)
  async terminate(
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
      let value
      try {
        value = terminationOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Give a reason', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.terminating.terminate(actor, id.toLowerCase(), version, value, {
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
