import { randomUUID } from 'node:crypto'
import { Catch, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common'
import { DomainError, KIND_STATUS } from './errors'

/** Turns a `DomainError` into the Problem body. Other errors keep their existing handling. */
@Catch(DomainError)
export class DomainErrorFilter implements ExceptionFilter {
  catch(e: DomainError, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(KIND_STATUS[e.kind])
      .json({ code: e.code, message: e.message, correlation: randomUUID() })
  }
}
