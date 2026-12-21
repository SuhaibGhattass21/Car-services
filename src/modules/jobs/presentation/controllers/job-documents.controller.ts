import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { JobDocumentService } from '../../application/services/job-document.service'

@Controller('jobs')
export class JobDocumentsController {
  constructor(private readonly documents: JobDocumentService) {}
  @Get(':id/documents')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the job id', correlation)
      const docs = await this.documents.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return docs
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
