import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { cancellationOf, shiftFiltersOf, shiftListing, shiftOf } from '../../domain/rules/shift.rules'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { ShiftService } from '../../application/services/shift.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'

@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shifts: ShiftService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, filters
      try {
        filters = shiftFiltersOf(query)
        page = pageOf(shiftListing(filters), query, ['staff', 'state'])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the shift filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.shifts.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the shift id', correlation)
      const a = await this.shifts.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${a.version}"`)
      return a
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  /** Shared shape of the three writes: parse, check the headers, run, and set the ETag. */
  private async write<T>(
    req: { actor?: Actor },
    id: string,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: () => T,
    run: (
      actor: Actor,
      id: string,
      version: number,
      v: T,
      ctx: { key: string; correlation: string },
    ) => Promise<{ version: number }>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      const version = versionOf(match)
      let value
      try {
        value = parse()
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the shift fields', correlation)
        throw e
      }
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the shift id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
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
        value = shiftOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the shift fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.shifts.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write(
      req,
      id,
      key,
      match,
      res,
      () => cancellationOf(body),
      (a, i, v, x, c) => this.shifts.cancel(a, i, v, x, c),
    )
  }
  @Post(':id/check-in')
  @HttpCode(200)
  checkIn(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write(
      req,
      id,
      key,
      match,
      res,
      () => {
        // This operation takes no body.
        if (
          body !== undefined &&
          !(typeof body === 'object' && body !== null && Object.keys(body).length === 0)
        )
          throw new InvalidInput()
      },
      (a, i, v, _x, c) => this.shifts.checkIn(a, i, v, { ...c, attendance: randomUUID() }),
    )
  }
}
