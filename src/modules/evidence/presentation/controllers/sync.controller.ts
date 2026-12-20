import { Body, Controller, Headers, HttpCode, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { SyncService } from '../../application/services/sync.service'
import { syncOf } from '../../domain/rules/sync.rules'

@Controller('sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}
  @Post('field')
  @HttpCode(200)
  async field(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let events
      try {
        events = syncOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the events to replay', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.sync.run(actor, events, { key, correlation })
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
