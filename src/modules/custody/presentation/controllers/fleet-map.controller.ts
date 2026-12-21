import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { FleetMapService } from '../../application/services/fleet-map.service'
import { FLEET_MAP_FILTERS, fleetMapFilterOf, fleetMapListing } from '../../domain/rules/fleet-map.rules'

@Controller('fleet/map')
export class FleetMapController {
  constructor(private readonly map: FleetMapService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, filter
      try {
        filter = fleetMapFilterOf(query)
        page = pageOf(fleetMapListing(filter), query, FLEET_MAP_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the map filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.map.list(actor, page, filter)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
