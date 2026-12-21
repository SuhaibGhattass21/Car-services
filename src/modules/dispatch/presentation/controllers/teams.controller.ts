import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { TeamService } from '../../application/services/team.service'
import {
  availabilityOf,
  districtChangeOf,
  memberAddOf,
  newTeamOf,
  TEAM_FILTERS,
  teamFiltersOf,
  teamListing,
} from '../../domain/rules/team.rules'

@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamService) {}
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
        filters = teamFiltersOf(query)
        page = pageOf(teamListing(filters), query, TEAM_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the team filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.teams.list(actor, page, filters)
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
        value = newTeamOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the district, name and skills', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.teams.create(actor, value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the team id', correlation)
      const t = await this.teams.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${t.version}"`)
      return t
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  /** The three changes to one team share their shape: body, key and the team version. */
  private async edit<V>(
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: (b: unknown) => V,
    message: string,
    run: (
      actor: Actor,
      id: string,
      version: number,
      v: V,
      c: { key: string; correlation: string },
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
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/availability')
  @HttpCode(200)
  availability(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.edit(
      req,
      id,
      body,
      key,
      match,
      res,
      availabilityOf,
      'Give a status, and a reason when unavailable',
      (a, i, v, b, c) => this.teams.setAvailability(a, i, v, b, c),
    )
  }
  @Post(':id/district')
  @HttpCode(200)
  district(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.edit(
      req,
      id,
      body,
      key,
      match,
      res,
      districtChangeOf,
      'Give a district and when it starts',
      (a, i, v, b, c) => this.teams.setDistrict(a, i, v, b, c),
    )
  }
  @Post(':id/members')
  @HttpCode(200)
  members(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.edit(
      req,
      id,
      body,
      key,
      match,
      res,
      memberAddOf,
      'Give a staff member and the period',
      (a, i, v, b, c) => this.teams.addMember(a, i, v, b, c),
    )
  }
}
