import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { LegActionsService } from '../../application/services/leg-actions.service'
import { LegReadService } from '../../application/services/leg-read.service'
import {
  LEG_FILTERS,
  legFiltersOf,
  legListing,
  legTransitionOf,
  newLegOf,
} from '../../domain/rules/leg.rules'

@Controller('legs')
export class LegsController {
  constructor(
    private readonly reads: LegReadService,
    private readonly actions: LegActionsService,
  ) {}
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
        filters = legFiltersOf(query)
        page = pageOf(legListing(filters), query, LEG_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the leg filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.reads.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async plan(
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
        value = newLegOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the leg job, custody, kind, mode, places and time',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.actions.create(actor, value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the leg id', correlation)
      const l = await this.reads.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${l.version}"`)
      return l
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/transition')
  @HttpCode(200)
  async transition(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = legTransitionOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the event, handover and reason', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.actions.transition(actor, id.toLowerCase(), version, value, {
        key,
        correlation,
      })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
