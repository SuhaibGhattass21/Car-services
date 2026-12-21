import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ReclassifyService } from '../../application/services/reclassify-job.service'
import { reclassifyOf } from '../../domain/rules/job-reclassify.rules'

@Controller('jobs')
export class JobReclassifyController {
  constructor(private readonly reclassify: ReclassifyService) {}
  @Post(':id/reclassify')
  @HttpCode(200)
  async run(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = reclassifyOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the item, service and reason', correlation)
        throw e
      }
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.reclassify.reclassify(actor, id.toLowerCase(), value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
