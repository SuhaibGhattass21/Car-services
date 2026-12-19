import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../domain/credentials'
import { departmentOf } from '../domain/department'
import { isUuid, pageOf } from '../domain/paging'
import { DepartmentService } from '../application/departments'
import { requireActor, Unauthenticated, type Actor } from '../application/session'
import { Denied } from '../application/staff-login'

type Reply = { setHeader(name: string, value: string): void }
const problem = (e: unknown, correlation: string): unknown => {
  if (e instanceof Unauthenticated)
    return new HttpException({ code: 'SESSION_REQUIRED', message: 'Sign in again', correlation }, 401)
  if (e instanceof Denied)
    return new HttpException({ code: e.code, message: e.message, correlation }, e.status)
  return e
}
const bad = (code: string, message: string, correlation: string) =>
  new BadRequestException({ code, message, correlation })

@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        page = pageOf('departments', query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the department filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.departments.list(actor, page)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the department id', correlation)
      const d = await this.departments.read(actor, id.toLowerCase())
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
        value = departmentOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the department fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.departments.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
