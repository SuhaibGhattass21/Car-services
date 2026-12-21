import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { FieldService } from '../../application/services/field.service'
import { fieldListing, fieldWorkListing } from '../../domain/rules/field.rules'

@Controller('field/assignments')
export class FieldController {
  constructor(private readonly field: FieldService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        page = pageOf(fieldListing, query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.field.list(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/brief')
  async brief(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the assignment id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.field.brief(actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/work')
  async work(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        if (!isUuid(id)) throw new InvalidInput()
        page = pageOf(fieldWorkListing(id.toLowerCase()), query, [])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the assignment id and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.field.work(actor, id.toLowerCase(), page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
