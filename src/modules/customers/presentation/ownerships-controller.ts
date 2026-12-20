import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid, pageOf } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, type Reply } from '../../identity/presentation/http'
import { OwnershipService } from '../application/ownerships'
import { OWNERSHIP_FILTERS, ownershipFiltersOf, ownershipListing } from '../domain/ownership'

@Controller('ownerships')
export class OwnershipsController {
  constructor(private readonly ownerships: OwnershipService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, filters
      try {
        filters = ownershipFiltersOf(query)
        page = pageOf(ownershipListing(filters), query, OWNERSHIP_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the ownership filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.ownerships.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the ownership id', correlation)
      const o = await this.ownerships.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${o.version}"`)
      return o
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
