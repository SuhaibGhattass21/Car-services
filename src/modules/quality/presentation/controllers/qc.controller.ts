import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ReleaseCheckService } from '../../application/services/release-check.service'
import { QcService } from '../../application/services/qc.service'
import { newQcOf, qcListing } from '../../domain/rules/qc.rules'

/** Independent inspections of a work order. The work order itself is read in the jobs module. */
@Controller('work-orders')
export class QcController {
  constructor(private readonly qc: QcService) {}
  @Post(':id/qc')
  @HttpCode(200)
  async record(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = newQcOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the form, method, checklist items, findings and evidence',
            correlation,
          )
        throw e
      }
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.qc.create(actor, id.toLowerCase(), value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/qc-result')
  async results(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the work order id', correlation)
      const work = id.toLowerCase()
      let page
      try {
        page = pageOf(qcListing(work), query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.qc.results(actor, work, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}

/** What stands between a held vehicle and its owner. */
@Controller('custodies')
export class ReleaseCheckController {
  constructor(private readonly checks: ReleaseCheckService) {}
  @Get(':id/release-check')
  async check(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the custody id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.checks.check(actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
