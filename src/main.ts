import 'reflect-metadata'
import { Global, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { UnavailableSender } from './modules/identity/infrastructure/adapters/unavailable-sender.adapter'
import { type CodeSender, CODE_SENDER } from './modules/identity/application/ports/code-sender.port'
import { sessionMiddleware } from './modules/identity/presentation/middleware/session.middleware'
import { SessionRepository } from './modules/identity/infrastructure/persistence/session.repository'
import {
  CAPABILITIES,
  CAPABILITY_ISSUER,
  type Capabilities,
} from './modules/identity/application/ports/capability.port'
import { SignedCapabilities } from './modules/identity/infrastructure/adapters/signed-capabilities.adapter'
import {
  INVITATION_SENDER,
  type InvitationSender,
} from './modules/identity/application/ports/invitation-sender.port'
import { UnavailableInvitations } from './modules/identity/infrastructure/adapters/unavailable-invitations.adapter'
import { HealthModule } from './modules/health/health.module'
import { WorkflowModule } from './modules/workflow/workflow.module'
import { EvidenceModule } from './modules/evidence/evidence.module'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CustomersModule } from './modules/customers/customers.module'
import { JobsModule } from './modules/jobs/jobs.module'
import { STORAGE, type ObjectStorage } from './modules/evidence/application/ports/storage.port'
import { UnavailableStorage } from './modules/evidence/infrastructure/adapters/unavailable-storage.adapter'
import { IdentityModule } from './modules/identity/identity.module'
import { DomainErrorFilter } from './shared/error.filter'
import { PlatformModule } from './platform/platform.module'
// No SMS provider is activated. Delivery fails closed until an adapter is supplied.
let codeSender: CodeSender = new UnavailableSender()
let invitationSender: InvitationSender = new UnavailableInvitations()
const signed = new SignedCapabilities()
let capabilities: Capabilities = signed
let storage: ObjectStorage = new UnavailableStorage()
/** Providers whose value createApp may replace (tests pass fakes). Evaluated when the app is created. */
@Global()
@Module({
  providers: [
    { provide: STORAGE, useFactory: () => storage },
    { provide: CAPABILITIES, useFactory: () => capabilities },
    { provide: CODE_SENDER, useFactory: () => codeSender },
    { provide: INVITATION_SENDER, useFactory: () => invitationSender },
    { provide: CAPABILITY_ISSUER, useFactory: () => signed },
  ],
  exports: [STORAGE, CAPABILITIES, CODE_SENDER, CAPABILITY_ISSUER, INVITATION_SENDER],
})
class RuntimeModule {}
@Module({
  imports: [
    PlatformModule,
    RuntimeModule,
    HealthModule,
    WorkflowModule,
    EvidenceModule,
    CatalogModule,
    CustomersModule,
    JobsModule,
    IdentityModule,
  ],
})
class AppModule {}
export async function createApp(
  options: {
    codeSender?: CodeSender
    invitationSender?: InvitationSender
    capabilities?: Capabilities
    storage?: ObjectStorage
  } = {},
) {
  if (options.codeSender) codeSender = options.codeSender
  if (options.invitationSender) invitationSender = options.invitationSender
  if (options.capabilities) capabilities = options.capabilities
  if (options.storage) storage = options.storage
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
