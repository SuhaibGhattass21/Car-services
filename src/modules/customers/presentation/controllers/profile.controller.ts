import { Body, Controller, Get, Headers, HttpCode, Patch, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { ProfileService } from '../../application/services/profile.service'
import { profilePatchOf } from '../../domain/rules/profile.rules'

@Controller('me/profile')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}
  @Get()
  async read(@Req() req: { actor?: Actor }, @Res({ passthrough: true }) res: Reply) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      const { version, ...p } = await this.profile.read(actor)
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${version}"`)
      return p
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Patch()
  @HttpCode(200)
  async patch(
    @Req() req: { actor?: Actor },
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
        value = profilePatchOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the profile fields', correlation)
        throw e
      }
      // The contract does not require If-Match here. When sent, it must be a valid version.
      const version = match === undefined ? undefined : versionOf(match)
      if (!key || key.length > 200 || (match !== undefined && version === undefined))
        throw bad('INVALID_INPUT', 'Check the Idempotency-Key and If-Match', correlation)
      const out = await this.profile.patch(actor, value, version, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
