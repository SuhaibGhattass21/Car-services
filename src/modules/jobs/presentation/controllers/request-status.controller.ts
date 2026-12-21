import { Controller, Get, Headers, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import type { Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RequestStatusService } from '../../application/services/request-status.service'

/** A customer's session or a guest's request capability. */
@Controller('requests')
export class RequestStatusController {
  constructor(private readonly statuses: RequestStatusService) {}
  @Get(':id/status')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request id', correlation)
      const { version, ...s } = await this.statuses.read(req.actor, capability, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${version}"`)
      return s
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
