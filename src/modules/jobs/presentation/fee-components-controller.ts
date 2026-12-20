import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid, pageOf } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, type Reply } from '../../identity/presentation/http'
import { FeeComponentService } from '../application/fee-components'
import {
  FEE_COMPONENT_FILTERS,
  feeComponentFiltersOf,
  feeComponentListing,
} from '../domain/fee-component'

@Controller('fee-components')
export class FeeComponentsController {
  constructor(private readonly feeComponents: FeeComponentService) {}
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
        filters = feeComponentFiltersOf(query)
        page = pageOf(feeComponentListing(filters), query, FEE_COMPONENT_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the fee component filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.feeComponents.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the fee component id', correlation)
      const c = await this.feeComponents.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${c.version}"`)
      return c
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
