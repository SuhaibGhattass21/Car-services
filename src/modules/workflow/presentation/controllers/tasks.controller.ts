import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { TaskService } from '../../application/services/task.service'
import { type TaskAction } from '../../application/ports/task.port'
import {
  cancellationOf,
  decisionOf,
  noBody,
  reassignmentOf,
  resultOf,
  successorOf,
  taskFiltersOf,
  taskListing,
  TASK_FILTERS,
} from '../../domain/rules/task.rules'

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TaskService) {}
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
        filters = taskFiltersOf(query)
        page = pageOf(taskListing(filters), query, [...TASK_FILTERS])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the task filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.tasks.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the task id', correlation)
      const d = await this.tasks.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${d.version}"`)
      return d
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async write(
    action: TaskAction,
    parse: (body: unknown) => Record<string, unknown> | void,
    needsVersion: boolean,
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = parse(body) ?? {}
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the task fields', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || (needsVersion && version === undefined))
        throw bad('INVALID_INPUT', 'Check the task id, Idempotency-Key and If-Match', correlation)
      const out = await this.tasks.write(actor, action, id.toLowerCase(), version, value, {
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
  @Post(':id/claim')
  @HttpCode(200)
  claim(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write('claim', noBody, false, req, id, body, key, match, res)
  }
  @Post(':id/submit')
  @HttpCode(200)
  submit(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write('submit', resultOf, true, req, id, body, key, match, res)
  }
  @Post(':id/route')
  @HttpCode(200)
  route(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write('route', decisionOf, true, req, id, body, key, match, res)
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
    return this.write('cancel', cancellationOf, true, req, id, body, key, match, res)
  }
  @Post(':id/reassign')
  @HttpCode(200)
  reassign(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write('reassign', reassignmentOf, true, req, id, body, key, match, res)
  }
  @Post(':id/parallel')
  @HttpCode(200)
  parallel(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.write('parallel', successorOf, true, req, id, body, key, match, res)
  }
}
