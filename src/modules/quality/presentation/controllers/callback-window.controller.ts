import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { CallbackWindowService } from '../../application/services/callback-window.service'

@Controller('jobs')
export class CallbackWindowController {
  constructor(private readonly windows: CallbackWindowService) {}
  @Get(':id/callback-window')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the job id', correlation)
      const out = await this.windows.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
