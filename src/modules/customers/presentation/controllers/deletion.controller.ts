import { Body, Controller, Get, Headers, HttpCode, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { DeletionService } from '../../application/services/deletion.service'
import { deletionRequestOf } from '../../domain/rules/deletion.rules'

@Controller('me/deletion')
export class DeletionController {
  constructor(private readonly deletion: DeletionService) {}
  @Get()
  async current(@Req() req: { actor?: Actor }, @Res({ passthrough: true }) res: Reply) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      res.setHeader('Cache-Control', 'no-store')
      return await this.deletion.current(actor)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async request(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = deletionRequestOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the reason', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.deletion.request(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
