import { Controller, Get, ServiceUnavailableException } from '@nestjs/common'
import { Connections } from '../../../../platform/connections'
@Controller('health')
export class HealthController {
  constructor(private readonly db: Connections) {}
  @Get('live') live() {
    return { live: true }
  }
  @Get('ready') async ready() {
    if (!(await this.db.ready())) throw new ServiceUnavailableException()
    return { ready: true }
  }
}
