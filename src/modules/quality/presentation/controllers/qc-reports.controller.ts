import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { QcReportService } from '../../application/services/qc-report.service'
import {
  QC_REPORT_FILTERS,
  emptyBody,
  qcDecisionOf,
  qcDisclosureOf,
  qcReportFiltersOf,
  qcReportListing,
} from '../../domain/rules/qc-report.rules'

@Controller('qc-reports')
export class QcReportsController {
  constructor(private readonly reports: QcReportService) {}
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
        filters = qcReportFiltersOf(query)
        page = pageOf(qcReportListing(filters), query, QC_REPORT_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the inspection report filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.reports.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the report id', correlation)
      const out = await this.reports.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  /** Parses the body, checks id and key, runs the command and sets the response headers. */
  private async command<V>(
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    needMatch: boolean,
    res: Reply,
    parse: (b: unknown) => V,
    message: string,
    run: (
      actor: Actor,
      id: string,
      version: number,
      v: V,
      ctx: { key: string; correlation: string },
    ) => Promise<unknown>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value: V
      try {
        value = parse(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', message, correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || (needMatch && version === undefined))
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version ?? 0, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      const v = (out as { version?: number }).version
      if (v !== undefined) res.setHeader('ETag', `"${v}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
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
      body,
      key,
      match,
      true,
      res,
      qcDecisionOf,
      'Check the result',
      (a, i, ver, v, c) => this.reports.decide(a, i, ver, v, c),
    )
  }
  @Post(':id/disclose')
  @HttpCode(200)
  disclose(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      body,
      key,
      undefined,
      false,
      res,
      qcDisclosureOf,
      'Check the findings',
      (a, i, _v, v, c) => this.reports.disclose(a, i, v, c),
    )
  }
  @Post(':id/route')
  @HttpCode(200)
  route(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      body,
      key,
      undefined,
      false,
      res,
      emptyBody,
      'This operation takes no body',
      (a, i, _v, _x, c) => this.reports.route(a, i, c),
    )
  }
}
