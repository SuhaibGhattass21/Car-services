import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../identity/domain/credentials'
import { pageOf } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, type Reply } from '../../identity/presentation/http'
import { MyVehicleService } from '../application/my-vehicles'
import { myVehicleListing } from '../domain/my-vehicle'

@Controller('me/vehicles')
export class MyVehiclesController {
  constructor(private readonly vehicles: MyVehicleService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        page = pageOf(myVehicleListing(), query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging fields', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.vehicles.list(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
