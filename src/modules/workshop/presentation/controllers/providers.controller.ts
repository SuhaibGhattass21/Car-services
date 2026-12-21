import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ProviderService } from '../../application/services/provider.service'
import {
  newProviderOf,
  PROVIDER_FILTERS,
  providerFiltersOf,
  providerListing,
} from '../../domain/rules/provider.rules'

@Controller('providers')
export class ProvidersController {
  constructor(private readonly providers: ProviderService) {}
  /** A single-provider read: validates the id and sets the no-store header. */
  private async one<T>(
    req: { actor?: Actor },
    id: string,
    res: Reply,
    read: (actor: Actor, id: string) => Promise<T>,
    etag = false,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the provider id', correlation)
      const out = await read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      if (etag) res.setHeader('ETag', `"${(out as { version: number }).version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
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
        filters = providerFiltersOf(query)
        page = pageOf(providerListing(filters), query, PROVIDER_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the provider filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.providers.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async add(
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
        value = newProviderOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the provider name, kind, phone, contacts and capabilities',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.providers.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  read(@Req() req: { actor?: Actor }, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.providers.read(a, i), true)
  }
  @Get(':id/commercial')
  commercial(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.one(req, id, res, (a, i) => this.providers.commercial(a, i))
  }
}
