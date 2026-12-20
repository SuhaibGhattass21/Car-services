import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../identity/domain/paging'
import { requireActor, type Actor } from '../../identity/application/session'
import { bad, problem, type Reply } from '../../identity/presentation/http'
import { ServiceReportService } from '../application/job-service-report'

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
