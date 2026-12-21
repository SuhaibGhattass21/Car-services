import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { AttendanceService } from '../../application/services/attendance.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'

@Controller('me/attendance')
export class MeAttendanceController {
  constructor(private readonly attendance: AttendanceService) {}
  @Get()
  async mine(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        page = pageOf('me-attendance', query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the paging parameters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.attendance.mine(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
