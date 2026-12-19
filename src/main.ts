import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { HealthController } from './modules/health/presentation/controller'
import { CatalogController } from './modules/catalog/presentation/controller'
import { ListLookups } from './modules/catalog/application/list-lookups'
import { PostgresDirectory } from './modules/catalog/infrastructure/postgres-directory'
@Module({
  controllers: [HealthController, CatalogController],
  providers: [
    {
      provide: Connections,
      useFactory: async () => {
        const db = new Connections()
        await db.open()
        return db
      },
    },
    {
      provide: ListLookups,
      inject: [Connections],
      useFactory: (c: Connections) => new ListLookups(new PostgresDirectory(c.db)),
    },
  ],
})
class AppModule {}
export async function createApp() {
  const app = await NestFactory.create(AppModule, { abortOnError: false, logger: false })
  app.use(helmet())
  app.setGlobalPrefix('api/v1')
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
