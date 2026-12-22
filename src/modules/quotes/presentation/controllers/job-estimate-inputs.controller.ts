import { Body, Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { EstimateInputService } from '../../application/services/estimate-input.service'
import { estimateInputOf } from '../../domain/rules/estimate-input.rules'

@Controller('jobs')
export class JobEstimateInputsController {
  constructor(private readonly inputs: EstimateInputService) {}
  @Post(':id/estimate-inputs')
  @HttpCode(200)
  async send(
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
        value = estimateInputOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Give a work order and a diagnosis or supplier offers', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.inputs.send(actor, id.toLowerCase(), version, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
