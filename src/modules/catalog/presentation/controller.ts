import { Controller, Get, Query, BadRequestException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ListLookups } from '../application/list-lookups'
import { queryOf, InvalidQuery } from '../domain/lookup'
@Controller('catalog')
export class CatalogController {
  constructor(private readonly list: ListLookups) {}
  @Get('lookups') lookups(@Query() q: Record<string, unknown>) {
    try {
      return this.list.execute(queryOf(q))
    } catch (e) {
      if (e instanceof InvalidQuery)
        throw new BadRequestException({
          code: 'INVALID_QUERY',
          message: 'Check lookup filters',
          correlation: randomUUID(),
        })
      throw e
    }
  }
}
