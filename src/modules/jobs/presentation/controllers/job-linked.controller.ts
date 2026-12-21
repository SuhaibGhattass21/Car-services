import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { LinkedRequestService } from '../../application/services/linked-request.service'
import { linkedOf } from '../../domain/rules/job-linked.rules'

@Controller('jobs')
export class JobLinkedController {
  constructor(private readonly linked: LinkedRequestService) {}
  @Post(':id/linked')
  @HttpCode(200)
  async create(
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
        value = linkedOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the services and reason', correlation)
        throw e
      }
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.linked.create(actor, id.toLowerCase(), value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
