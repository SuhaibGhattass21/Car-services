import { Body, Controller, Headers, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { MilestoneService } from '../../application/services/milestone.service'
import { newMilestoneOf } from '../../domain/rules/milestone.rules'

@Controller('jobs')
export class MilestonesController {
  constructor(private readonly milestones: MilestoneService) {}
  @Post(':id/milestones')
  async publish(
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
        value = newMilestoneOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the code, both messages, the estimate and the evidence',
            correlation,
          )
        throw e
      }
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the job id and Idempotency-Key', correlation)
      const out = await this.milestones.publish(actor, randomUUID(), id.toLowerCase(), value, {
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
