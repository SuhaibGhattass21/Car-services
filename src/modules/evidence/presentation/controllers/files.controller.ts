import { Body, Controller, Get, Headers, HttpCode, Param, Post, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import type { Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { FileService } from '../../application/services/file.service'
import { fileCompleteOf, fileStartOf } from '../../domain/rules/file.rules'

/** Signed-in customers and staff, or a guest holding a request capability. */
@Controller('files')
export class FilesController {
  constructor(private readonly files: FileService) {}
  @Post('start')
  @HttpCode(200)
  async start(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        value = fileStartOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the file fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.files.start(req.actor, capability?.slice(0, 500), value, {
        key,
        id: randomUUID(),
        correlation,
      })
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/complete')
  @HttpCode(200)
  async complete(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        value = fileCompleteOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the checksum', correlation)
        throw e
      }
      if (!isUuid(id) || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.files.complete(
        req.actor,
        capability?.slice(0, 500),
        id.toLowerCase(),
        value.checksum,
        {
          key,
          correlation,
        },
      )
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/status')
  async status(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the file id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.files.status(req.actor, capability?.slice(0, 500), id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/access')
  async access(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the file id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.files.access(req.actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
