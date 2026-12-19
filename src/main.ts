import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { HealthController } from './modules/health/presentation/controller'
import { CatalogController } from './modules/catalog/presentation/controller'
import { ListLookups } from './modules/catalog/application/list-lookups'
import { IdentityController } from './modules/identity/presentation/controller'
import { StaffSignIn } from './modules/identity/application/staff-login'
import { ActivateStaff } from './modules/identity/application/activate-staff'
import { PostgresActivations } from './modules/identity/infrastructure/postgres-activations'
import { PostgresStaffAuth } from './modules/identity/infrastructure/postgres-staff-auth'
import { PostgresDirectory } from './modules/catalog/infrastructure/postgres-directory'
@Module({
  controllers: [HealthController, CatalogController, IdentityController],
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
    {
      provide: ActivateStaff,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateStaff(new PostgresActivations(c.db)),
    },
    {
      provide: StaffSignIn,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffSignIn(
          new PostgresStaffAuth(c.db, c.redis),
          Number(process.env.SESSION_TTL_MINUTES || 480),
        ),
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
