import { Controller, Get, Param, Query, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ListLookups } from '../../application/services/list-lookups.service'
import { InvalidQuery, PUBLIC_FAMILIES, queryOf } from '../../domain/rules/lookup.rules'
import { DomainError } from '../../../../shared/errors'
import { bad, problem, type Reply } from '../../../../shared/http'

/** Public. Active options of the families the apps may show. */
@Controller('reference')
export class ReferenceController {
  constructor(private readonly list: ListLookups) {}
  @Get(':family')
  async family(
    @Param('family') family: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      if (!PUBLIC_FAMILIES.includes(family))
        throw new DomainError('not_found', 'NOT_FOUND', 'Unknown family')
      let q
      try {
        // The family comes from the path only. A family in the query would be a second, conflicting source.
        if ('family' in query) throw new InvalidQuery()
        q = queryOf({ ...query, family })
      } catch (e) {
        if (e instanceof InvalidQuery)
          throw bad('INVALID_QUERY', 'Check the reference filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'public, max-age=60')
      return await this.list.execute(q)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
