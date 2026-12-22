import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { QuotationService } from '../../application/services/quotation.service'
import {
  acceptOf,
  declineOf,
  FILTER_NAMES,
  quotationFilterOf,
  quotationListing,
  staffActionOf,
  type StaffAction,
} from '../../domain/rules/quotation.rules'

type Req_ = { actor?: Actor }
const WHAT = 'Check the id, Idempotency-Key and If-Match'

@Controller('quotations')
export class QuotationsController {
  constructor(private readonly quotations: QuotationService) {}

  @Get()
  async list(
    @Req() req: Req_,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let filter, page
      try {
        filter = quotationFilterOf(query)
        page = pageOf(quotationListing(filter), query, FILTER_NAMES)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the filters and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.quotations.list(actor, filter, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }

  private async one<T>(req: Req_, id: string, res: Reply, run: (a: Actor, id: string) => Promise<T>) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the quotation id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await run(actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  read(@Req() req: Req_, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.quotations.read(a, i))
  }
  @Get(':id/customer-view')
  view(@Req() req: Req_, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.quotations.customerView(a, i))
  }
  @Get(':id/publication')
  publication(@Req() req: Req_, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.quotations.publication(a, i))
  }

  private async post(
    req: Req_,
    id: string,
    key: string | undefined,
    res: Reply,
    parse: () => void,
    needVersion: string | false | undefined,
    run: (
      a: Actor,
      id: string,
      version: number | undefined,
      key: string,
      correlation: string,
    ) => Promise<{ version: number }>,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      try {
        parse()
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the request body', correlation)
        throw e
      }
      const version = needVersion === false ? undefined : versionOf(needVersion)
      if (!isUuid(id) || !key || key.length > 200 || (needVersion !== false && version === undefined))
        throw bad('INVALID_INPUT', WHAT, correlation)
      const out = await run(actor, id.toLowerCase(), version, key, correlation)
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private staff(
    type: StaffAction['type'],
    req: Req_,
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
  ) {
    let action: StaffAction
    return this.post(
      req,
      id,
      key,
      res,
      () => (action = staffActionOf(type, body)),
      type === 'expire' ? false : match,
      (a, i, v, k, c) => this.quotations.act(a, i, v, action, { key: k, correlation: c }),
    )
  }

  @Post(':id/submit')
  @HttpCode(200)
  submit(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('submit', r, id, b, k, m, res)
  }
  @Post(':id/review')
  @HttpCode(200)
  review(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('review', r, id, b, k, m, res)
  }
  @Post(':id/publish')
  @HttpCode(200)
  publish(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('publish', r, id, b, k, m, res)
  }
  @Post(':id/discount')
  @HttpCode(200)
  discount(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('discount', r, id, b, k, m, res)
  }
  @Post(':id/expire')
  @HttpCode(200)
  expire(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('expire', r, id, b, k, m, res)
  }
  @Post(':id/invalidate')
  @HttpCode(200)
  invalidate(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.staff('invalidate', r, id, b, k, m, res)
  }

  @Post(':id/accept')
  @HttpCode(200)
  accept(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    let v: ReturnType<typeof acceptOf>
    return this.post(
      r,
      id,
      k,
      res,
      () => (v = acceptOf(b)),
      false,
      (a, i, _v, key, c) => this.quotations.accept(a, i, v, { key, correlation: c }),
    )
  }
  @Post(':id/decline')
  @HttpCode(200)
  decline(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    let v: ReturnType<typeof declineOf>
    return this.post(
      r,
      id,
      k,
      res,
      () => (v = declineOf(b)),
      false,
      (a, i, _v, key, c) => this.quotations.decline(a, i, v, { key, correlation: c }),
    )
  }
}
