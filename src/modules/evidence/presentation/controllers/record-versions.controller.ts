import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RecordVersionService } from '../../application/services/record-version.service'
import { versionQueryOf } from '../../domain/rules/record-version.rules'

@Controller('records')
export class RecordVersionsController {
  constructor(private readonly versions: RecordVersionService) {}
  @Get(':id/version')
  async version(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let type
      try {
        if (!isUuid(id)) throw new InvalidInput()
        type = versionQueryOf(query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the record id and target_type', correlation)
        throw e
      }
      const out = await this.versions.read(actor, type, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
