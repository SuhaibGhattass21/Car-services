import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { AppModule } from './app.module'
import { applyRuntimeOptions, type RuntimeOptions } from './runtime.module'
import { sessionMiddleware } from './modules/identity/presentation/middleware/session.middleware'
import { SessionRepository } from './modules/identity/infrastructure/persistence/session.repository'
import { DomainErrorFilter } from './shared/error.filter'
import { UnhandledErrorFilter } from './shared/unhandled-error.filter'
import { assertSettings, rateLimit, rateLimitOf, trustProxyOf } from './platform/hardening'

/** Largest JSON body the API reads. Files never pass through it: they go to storage by signed link. */
const BODY_LIMIT = '256kb'

export async function createApp(options: RuntimeOptions = {}) {
  applyRuntimeOptions(options)
  assertSettings()
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    abortOnError: false,
    logger: false,
    bodyParser: false,
  })
  // Believe a forwarded client address only from the proxies we are told stand in front of us.
  app.set('trust proxy', trustProxyOf())
  app.use(helmet())
  app.useBodyParser('json', { limit: BODY_LIMIT })
  const limit = rateLimitOf()
  if (limit.perMinute || limit.authPerMinute) app.use(rateLimit(app.get(Connections).redis, limit))
  const origins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
  app.use(sessionMiddleware(new SessionRepository(app.get(Connections).db), origins))
  app.setGlobalPrefix('api/v1')
  app.useGlobalFilters(new UnhandledErrorFilter(app.getHttpAdapter()), new DomainErrorFilter())
  app.enableShutdownHooks()
  return app
}
if (require.main === module)
  createApp()
    .then((app) => app.listen(Number(process.env.PORT || 3003), '0.0.0.0'))
    .catch(() => {
      console.error('API startup failed. Check configuration, database and Redis.')
      process.exit(1)
    })
