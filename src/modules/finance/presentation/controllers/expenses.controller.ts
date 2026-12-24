import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import type { ExpenseAction } from '../../application/ports/expense.port'
import { ExpenseService } from '../../application/services/expense.service'
import {
  EXPENSE_FILTERS,
  expenseFiltersOf,
  expenseListing,
  expenseReasonOf,
  newExpenseOf,
} from '../../domain/rules/expense.rules'

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpenseService) {}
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
        filters = expenseFiltersOf(query)
        page = pageOf(expenseListing(filters), query, EXPENSE_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the expense filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.expenses.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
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
        value = newExpenseOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the attribution, payee, category, amount, dates and evidence',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.expenses.create(actor, randomUUID(), value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the expense id', correlation)
      const out = await this.expenses.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async act(
    action: ExpenseAction,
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
      let reason: string | undefined
      if (action !== 'approve') {
        try {
          reason = expenseReasonOf(body).reason
        } catch (e) {
          if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the reason', correlation)
          throw e
        }
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.expenses.act(actor, id.toLowerCase(), version, action, reason, {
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
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act('approve', req, id, undefined, key, match, res)
  }
  @Post(':id/dispute')
  @HttpCode(200)
  dispute(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act('dispute', req, id, body, key, match, res)
  }
  @Post(':id/void')
  @HttpCode(200)
  void(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act('void', req, id, body, key, match, res)
  }
}
