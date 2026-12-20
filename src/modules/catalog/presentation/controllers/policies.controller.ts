import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { PolicyService } from '../../application/services/policy.service'
import { decisionOf, policyFiltersOf, policyListing, policyOf } from '../../domain/rules/policy.rules'

@Controller('policies')
export class PoliciesController {
  constructor(private readonly policies: PolicyService) {}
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
        filters = policyFiltersOf(query)
        page = pageOf(policyListing(filters), query, ['approved_by', 'state'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the policy filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.policies.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the policy id', correlation)
      const d = await this.policies.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${d.version}"`)
      return d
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
        value = policyOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the policy fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.policies.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async decide(
    action: 'approve' | 'retire',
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
        value = decisionOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'A reason is required', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the policy id, Idempotency-Key and If-Match', correlation)
      const out = await this.policies.decide(actor, action, id.toLowerCase(), version, value, {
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
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.decide('approve', req, id, body, key, match, res)
  }
  @Post(':id/retire')
  @HttpCode(200)
  retire(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.decide('retire', req, id, body, key, match, res)
  }
}
