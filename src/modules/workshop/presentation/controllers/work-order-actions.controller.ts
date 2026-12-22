import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { WorkOrderActionService } from '../../application/services/work-order-action.service'
import { WorkOrderInsightService } from '../../application/services/work-order-insight.service'
import {
  FEEDBACK_FILTERS,
  feedbackFiltersOf,
  feedbackListing,
  newFeedbackOf,
  specificationListing,
  workAssignmentOf,
  workTransitionOf,
} from '../../domain/rules/work-order-action.rules'

type Ctx = { key: string; correlation: string }
/** The workshop-side routes on a work order. The work order itself is read in the jobs module. */
@Controller('work-orders')
export class WorkOrderActionsController {
  constructor(
    private readonly actions: WorkOrderActionService,
    private readonly insight: WorkOrderInsightService,
  ) {}
  /** Runs a versioned command: parses the body, checks id, key and If-Match, and returns the receipt. */
  private async command(
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: (b: unknown) => unknown,
    badMessage: string,
    run: (actor: Actor, id: string, version: number, v: never, ctx: Ctx) => Promise<{ version: number }>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = parse(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', badMessage, correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value as never, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/assign')
  @HttpCode(200)
  assign(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      body,
      key,
      match,
      res,
      workAssignmentOf,
      'Check the workshop and reason',
      (a, i, v, x, c) => this.actions.assign(a, i, v, x, c),
    )
  }
  @Post(':id/feedback')
  @HttpCode(200)
  feedback(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      body,
      key,
      match,
      res,
      newFeedbackOf,
      'Check the workshop, findings, recommendations and evidence',
      (a, i, v, x, c) => this.actions.feedback(a, i, v, x, c),
    )
  }
  @Post(':id/transition')
  @HttpCode(200)
  transition(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.command(
      req,
      id,
      body,
      key,
      match,
      res,
      workTransitionOf,
      'Check the event, evidence and reason',
      (a, i, v, x, c) => this.actions.transition(a, i, v, x, c),
    )
  }
  @Get(':id/feedback')
  async feedbackList(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the work order id', correlation)
      const work = id.toLowerCase()
      let page, filters
      try {
        filters = feedbackFiltersOf(query)
        page = pageOf(feedbackListing(work, filters), query, FEEDBACK_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the feedback filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.insight.feedback(actor, work, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/specification')
  async specification(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the work order id', correlation)
      const work = id.toLowerCase()
      let page
      try {
        page = pageOf(specificationListing(work), query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.insight.specification(actor, work, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
