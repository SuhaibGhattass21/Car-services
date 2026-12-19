import { Controller, Get, Headers, Param, Query, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid, pageOf } from '../../identity/domain/paging'
import { bad, problem, type Reply } from '../../identity/presentation/http'
import { EmergencyFormService } from '../application/emergency-form'
import { emergencyListing } from '../domain/emergency-form'

/** Guest. Reached with the request capability issued when the emergency contact was verified. */
@Controller('emergency')
export class EmergencyFormController {
  constructor(private readonly forms: EmergencyFormService) {}
  @Get(':id/questionnaire')
  async questionnaire(
    @Param('id') id: string,
    @Headers('x-request-capability') capability: string | undefined,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let page
      try {
        if (!isUuid(id)) throw new InvalidInput()
        page = pageOf(emergencyListing(id.toLowerCase()), query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the request id and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.forms.questions(id.toLowerCase(), capability?.slice(0, 500), page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
