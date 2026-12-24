import { Controller, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { NotificationService } from '../../application/services/notification.service'

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationService) {}
  @Post(':id/read')
  @HttpCode(200)
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the notification id and Idempotency-Key', correlation)
      const out = await this.notifications.markRead(actor, id.toLowerCase(), { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
