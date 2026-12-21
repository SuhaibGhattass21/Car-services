import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { AppointmentService } from '../../application/services/appointment.service'
import {
  appointmentFiltersOf,
  appointmentListing,
  confirmationOf,
  rescheduleOf,
} from '../../domain/rules/appointment.rules'

@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentService) {}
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
        filters = appointmentFiltersOf(query)
        page = pageOf(appointmentListing(filters), query, ['request', 'assigned', 'state'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the appointment filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.appointments.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the appointment id', correlation)
      const a = await this.appointments.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${a.version}"`)
      return a
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/confirm')
  @HttpCode(200)
  async confirm(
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
      body,
      confirmationOf,
      'Check the confirmation fields',
      (a, actor, v, version, ctx) => a.confirm(actor, id.toLowerCase(), v, version, ctx),
    )
  }
  @Post(':id/reschedule')
  @HttpCode(200)
  async reschedule(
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
      body,
      rescheduleOf,
      'Check the new time and reason',
      (a, actor, v, version, ctx) => a.reschedule(actor, id.toLowerCase(), v, version, ctx),
    )
  }
  @Post(':id/complete')
  @HttpCode(200)
  async complete(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    // This operation takes no body.
    return this.write(
      req,
      id,
      key,
      match,
      res,
      body,
      (b) => {
        if (b !== undefined && !(typeof b === 'object' && b !== null && Object.keys(b).length === 0))
          throw new InvalidInput()
        return {}
      },
      'This operation takes no body',
      (a, actor, _v, version, ctx) => a.complete(actor, id.toLowerCase(), version, ctx),
    )
  }
  private async write<V>(
    req: { actor?: Actor },
    id: string,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    body: unknown,
    parse: (b: unknown) => V,
    message: string,
    run: (
      a: AppointmentService,
      actor: Actor,
      v: V,
      version: number,
      ctx: { key: string; correlation: string },
    ) => Promise<{ version: number }>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value: V
      try {
        value = parse(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', message, correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(this.appointments, actor, value, version, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
