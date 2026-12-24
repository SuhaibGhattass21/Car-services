import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ReportService } from '../../application/services/report.service'
import { REPORT_PARAMS, reportListing, reportQueryOf } from '../../domain/rules/report.rules'

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportService) {}
  @Get(':report')
  async read(
    @Req() req: { actor?: Actor },
    @Param('report') report: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let q, page
      try {
        const own = Object.fromEntries(REPORT_PARAMS.filter((k) => k in query).map((k) => [k, query[k]]))
        q = reportQueryOf(own)
        page = pageOf(reportListing(report, q), query, REPORT_PARAMS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_QUERY',
            'Give a period of up to a year, and check the other fields',
            correlation,
          )
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.reports.read(actor, report, q, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
