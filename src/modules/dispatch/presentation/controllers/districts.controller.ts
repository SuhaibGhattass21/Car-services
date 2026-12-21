import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { DistrictService } from '../../application/services/district.service'
import { districtListing, eligibleListing, newDistrictOf } from '../../domain/rules/district.rules'

@Controller('districts')
export class DistrictsController {
  constructor(private readonly districts: DistrictService) {}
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
        page = pageOf(districtListing, query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.districts.list(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async create(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = newDistrictOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the code, name and boundary polygon', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.districts.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the district id', correlation)
      const d = await this.districts.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${d.version}"`)
      return d
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/eligible')
  async eligible(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page,
        job = ''
      try {
        if (!isUuid(id) || typeof query.job !== 'string' || !isUuid(query.job)) throw new InvalidInput()
        job = query.job.toLowerCase()
        page = pageOf(eligibleListing(id.toLowerCase(), job), query, ['job'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the district id, job and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.districts.eligible(actor, id.toLowerCase(), job, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
