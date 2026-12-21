import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { AppModule } from './app.module'
import { applyRuntimeOptions, type RuntimeOptions } from './runtime.module'
import { sessionMiddleware } from './modules/identity/presentation/middleware/session.middleware'
import { SessionRepository } from './modules/identity/infrastructure/persistence/session.repository'
import { DomainErrorFilter } from './shared/error.filter'

export async function createApp(options: RuntimeOptions = {}) {
  applyRuntimeOptions(options)
  const app = await NestFactory.create(AppModule, { abortOnError: false, logger: false })
  app.use(helmet())
  const origins = (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
  app.use(sessionMiddleware(new SessionRepository(app.get(Connections).db), origins))
  app.setGlobalPrefix('api/v1')
  app.useGlobalFilters(new DomainErrorFilter())
  app.enableShutdownHooks()
  return app
}
if (require.main === module)
  createApp()
    .then((app) => app.listen(Number(process.env.PORT || 3000), '0.0.0.0'))
    .catch(() => {
      console.error('API startup failed. Check configuration, database and Redis.')
      process.exit(1)
    })
