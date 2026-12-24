import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { SupportCaseService } from '../../application/services/support-case.service'
import {
  CASE_FILTERS,
  caseAssessOf,
  caseCloseOf,
  caseFiltersOf,
  caseListing,
  caseResolveOf,
  newCaseOf,
} from '../../domain/rules/support-case.rules'

@Controller('support-cases')
export class SupportCasesController {
  constructor(private readonly cases: SupportCaseService) {}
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
        filters = caseFiltersOf(query)
        page = pageOf(caseListing(filters), query, CASE_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the case filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.cases.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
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
        value = newCaseOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the kind, subject, summary and evidence', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.cases.create(actor, randomUUID(), value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the case id', correlation)
      const out = await this.cases.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/customer-view')
  async customerView(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the case id', correlation)
      const { version: _v, ...out } = await this.cases.customerView(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async act(
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: (b: unknown) => unknown,
    run: (
      actor: Actor,
      id: string,
      version: number,
      v: never,
      ctx: { key: string; correlation: string },
    ) => Promise<{ version: number }>,
    what: string,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = parse(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', what, correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value as never, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/assess')
  @HttpCode(200)
  assess(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      body,
      key,
      match,
      res,
      caseAssessOf,
      (a, i, v, x, c) => this.cases.assess(a, i, v, x, c),
      'Check the original job, recurrence and notes',
    )
  }
  @Post(':id/resolve')
  @HttpCode(200)
  resolve(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      body,
      key,
      match,
      res,
      caseResolveOf,
      (a, i, v, x: { resolution: string }, c) => this.cases.resolve(a, i, v, x.resolution, c),
      'Check the resolution',
    )
  }
  @Post(':id/close')
  @HttpCode(200)
  close(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      body,
      key,
      match,
      res,
      caseCloseOf,
      (a, i, v, x: { outcome: string }, c) => this.cases.close(a, i, v, x.outcome, c),
      'Check the outcome',
    )
  }
}
