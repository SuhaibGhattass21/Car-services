import { randomUUID } from 'node:crypto'
import { BaseExceptionFilter } from '@nestjs/core'
import { Catch, HttpException, type ArgumentsHost } from '@nestjs/common'
import { DomainError } from './errors'
import { DomainErrorFilter } from './error.filter'

type Req = { method?: string; baseUrl?: string; route?: { path?: string } }
/** A fault of the caller raised by the web layer itself, such as a body that is too large or malformed. */
const clientFault = (e: unknown) => {
  const code =
    (e as { statusCode?: unknown; status?: unknown } | null)?.statusCode ??
    (e as { status?: unknown } | null)?.status
  return typeof code === 'number' && code >= 400 && code < 500
}

/**
 * Catches whatever no other filter handles. A known failure keeps its usual answer. An unexpected one is
 * answered with a plain 500 and a correlation id, and is logged by kind and place only: the message of an
 * error can hold data from the request or the database, so it is never written down.
 */
@Catch()
export class UnhandledErrorFilter extends BaseExceptionFilter {
  private readonly domain = new DomainErrorFilter()
  catch(e: unknown, host: ArgumentsHost) {
    if (e instanceof DomainError) return this.domain.catch(e, host)
    if (e instanceof HttpException || clientFault(e)) return super.catch(e, host)
    const http = host.switchToHttp()
    const req = http.getRequest<Req>()
    const correlation = randomUUID()
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'unhandled_error',
        correlation,
        error: e instanceof Error ? e.name : 'NonError',
        method: req.method,
        route: (req.baseUrl ?? '') + (req.route?.path ?? ''),
      }),
    )
    http.getResponse().status(500).json({
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong. Quote the correlation id if you contact support',
      correlation,
    })
  }
}
