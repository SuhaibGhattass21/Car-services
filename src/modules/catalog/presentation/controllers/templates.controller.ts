import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { TemplateService } from '../../application/services/template.service'
import {
  fieldListing,
  reasonOf,
  templateFiltersOf,
  templateListing,
  templateOf,
} from '../../domain/rules/template.rules'

@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplateService) {}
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
        filters = templateFiltersOf(query)
        page = pageOf(templateListing(filters), query, ['state'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the template filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.templates.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/fields')
  async fields(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        if (!isUuid(id)) throw new InvalidInput()
        page = pageOf(fieldListing(id.toLowerCase()), query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the template id and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.templates.fields(actor, id.toLowerCase(), page)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the template id', correlation)
      const d = await this.templates.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${d.version}"`)
      return d
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async create(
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
        value = templateOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the template fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.templates.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async decide(
    action: 'publish' | 'retire',
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        // Activation takes no body. Retiring needs a reason.
        if (action === 'retire') value = reasonOf(body)
        else if (
          body !== undefined &&
          !(typeof body === 'object' && body !== null && Object.keys(body).length === 0)
        )
          throw new InvalidInput()
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the request body', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the template id, Idempotency-Key and If-Match', correlation)
      const out = await this.templates.change(
        actor,
        action,
        id.toLowerCase(),
        version,
        value?.reason ?? null,
        {
          key,
          correlation,
        },
      )
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.decide('publish', req, id, body, key, match, res)
  }
  @Post(':id/retire')
  @HttpCode(200)
  retire(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.decide('retire', req, id, body, key, match, res)
  }
}
