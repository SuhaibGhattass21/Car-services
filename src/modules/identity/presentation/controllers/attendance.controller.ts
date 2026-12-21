import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  attendanceFiltersOf,
  attendanceListing,
  correctionOf,
  reviewOf,
} from '../../domain/rules/attendance.rules'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { AttendanceService } from '../../application/services/attendance.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'

@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}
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
        filters = attendanceFiltersOf(query)
        page = pageOf(attendanceListing(filters), query, ['shift', 'reviewer', 'state'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the attendance filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.attendance.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the attendance id', correlation)
      const a = await this.attendance.read(actor, id.toLowerCase())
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
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the attendance fields', correlation)
        throw e
      }
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the attendance id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/check-out')
  @HttpCode(200)
  checkOut(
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
      (a, i, v, _x, c) => this.attendance.checkOut(a, i, v, c),
    )
  }
  @Post(':id/correct')
  @HttpCode(200)
  correct(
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
      () => correctionOf(body),
      (a, i, v, x, c) => this.attendance.correct(a, i, v, x, c),
    )
  }
  @Post(':id/review')
  @HttpCode(200)
  review(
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
      () => reviewOf(body),
      (a, i, v, x, c) => this.attendance.review(a, i, v, x, c),
    )
  }
}
