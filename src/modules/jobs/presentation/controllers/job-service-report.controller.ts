import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ServiceReportService } from '../../application/services/service-report.service'

@Controller('jobs')
export class ServiceReportController {
  constructor(private readonly reports: ServiceReportService) {}
  @Get(':id/service-report')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the job id', correlation)
      const report = await this.reports.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return report
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
