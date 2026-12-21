import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import {
  decisionOf,
  leaveFiltersOf,
  leaveListing,
  leaveOf,
  withdrawalOf,
} from '../../domain/rules/leave.rules'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { LeaveService } from '../../application/services/leave-request.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'

@Controller('leave-requests')
export class LeaveRequestsController {
  constructor(private readonly leave: LeaveService) {}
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
        filters = leaveFiltersOf(query)
        page = pageOf(leaveListing(filters), query, ['staff', 'reviewer', 'state'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the leave request filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.leave.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the leave request id', correlation)
      const a = await this.leave.read(actor, id.toLowerCase())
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
          throw bad('INVALID_INPUT', 'Check the leave request fields', correlation)
        throw e
      }
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad(
          'INVALID_INPUT',
          'Check the leave request id, Idempotency-Key and If-Match',
          correlation,
        )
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
        value = leaveOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the leave request fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.leave.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/decide')
  @HttpCode(200)
  decide(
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
      () => decisionOf(body),
      (a, i, v, x, c) => this.leave.decide(a, i, v, x, c),
    )
  }
  @Post(':id/withdraw')
  @HttpCode(200)
  withdraw(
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
      () => withdrawalOf(body),
      (a, i, v, x, c) => this.leave.withdraw(a, i, v, x, c),
    )
  }
}
