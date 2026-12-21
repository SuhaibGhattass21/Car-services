import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { DiagnosisActionsService } from '../../application/services/diagnosis-actions.service'
import { DiagnosisReadService } from '../../application/services/diagnosis-read.service'
import {
  DIAGNOSIS_FILTERS,
  diagnosisDecisionOf,
  diagnosisFiltersOf,
  diagnosisListing,
  diagnosisRevisionOf,
  newDiagnosisOf,
} from '../../domain/rules/diagnosis.rules'

@Controller('diagnoses')
export class DiagnosesController {
  constructor(
    private readonly reads: DiagnosisReadService,
    private readonly actions: DiagnosisActionsService,
  ) {}
  /** Runs a single-resource read: validates the id, sets the no-store header and returns the body. */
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the diagnosis id', correlation)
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
        filters = diagnosisFiltersOf(query)
        page = pageOf(diagnosisListing(filters), query, DIAGNOSIS_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the diagnosis filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.reads.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async write(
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
        value = newDiagnosisOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the diagnosis fields', correlation)
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.actions.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  read(@Req() req: { actor?: Actor }, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.reads.read(a, i), true)
  }
  @Get(':id/cost')
  cost(@Req() req: { actor?: Actor }, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.reads.cost(a, i))
  }
  @Get(':id/technical-review')
  review(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.one(req, id, res, (a, i) => this.reads.review(a, i))
  }
  /** Runs a versioned command: parses the body, checks id, key and If-Match, and returns the receipt. */
  private async command(
    req: { actor?: Actor },
    id: string,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: () => unknown,
    badMessage: string,
    run: (
      actor: Actor,
      id: string,
      version: number,
      value: never,
      ctx: { key: string; correlation: string },
    ) => Promise<{ version: number }>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = parse()
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', badMessage, correlation)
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
  @Post(':id/submit')
  @HttpCode(200)
  submit(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const empty = () => {
      // This command takes no body fields.
      if (
        body !== undefined &&
        body !== null &&
        (typeof body !== 'object' || Object.keys(body).length > 0)
      )
        throw new InvalidInput()
      return undefined
    }
    return this.command(
      req,
      id,
      key,
      match,
      res,
      empty,
      'This command takes no body',
      (a, i, v, _x, c) => this.actions.submit(a, i, v, c),
    )
  }
  @Post(':id/decide')
  @HttpCode(200)
  decide(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      key,
      match,
      res,
      () => diagnosisDecisionOf(body),
      'Give a decision, and a reason to return or reassign',
      (a, i, v, x, c) => this.actions.decide(a, i, v, x, c),
    )
  }
  @Post(':id/revise')
  @HttpCode(200)
  revise(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      key,
      match,
      res,
      () => diagnosisRevisionOf(body),
      'Check the form, findings, proposal, labor and reason',
      (a, i, v, x, c) => this.actions.revise(a, i, v, x, c),
    )
  }
}
