import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RequestAppointmentService } from '../../application/services/request-appointment.service'

@Controller('requests')
export class RequestAppointmentController {
  constructor(private readonly appointments: RequestAppointmentService) {}
  @Get(':id/appointment')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request id', correlation)
      const a = await this.appointments.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return a
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
