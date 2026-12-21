import 'reflect-metadata'
import { Global, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { HealthModule } from './modules/health/health.module'
import { WorkflowModule } from './modules/workflow/workflow.module'
import { EvidenceModule } from './modules/evidence/evidence.module'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CustomersModule } from './modules/customers/customers.module'
import { JobsModule } from './modules/jobs/jobs.module'
import { STORAGE, type ObjectStorage } from './modules/evidence/application/ports/storage.port'
import { UnavailableStorage } from './modules/evidence/infrastructure/adapters/unavailable-storage.adapter'
import { DomainErrorFilter } from './shared/error.filter'
import { PlatformModule } from './platform/platform.module'
import { IdentityController } from './modules/identity/presentation/controllers/auth.controller'
import { StaffSignIn } from './modules/identity/application/services/staff-login.service'
import { ActivateStaff } from './modules/identity/application/services/activate-staff.service'
import { UnavailableSender } from './modules/identity/infrastructure/adapters/unavailable-sender.adapter'
import { type CodeSender, CODE_SENDER } from './modules/identity/application/ports/code-sender.port'
import { IssueChallenge } from './modules/identity/application/services/issue-challenge.service'
import { ChallengeRepository } from './modules/identity/infrastructure/persistence/challenge.repository'
import { sessionMiddleware } from './modules/identity/presentation/middleware/session.middleware'
import { SessionRepository } from './modules/identity/infrastructure/persistence/session.repository'
import { ReadMe } from './modules/identity/application/services/read-me.service'
import { SessionProfileRepository } from './modules/identity/infrastructure/persistence/profile.repository'
import { Logout } from './modules/identity/application/services/logout.service'
import { RevocationRepository } from './modules/identity/infrastructure/persistence/revocation.repository'
import { VerifyCustomer } from './modules/identity/application/services/verify-customer.service'
import { CustomerVerificationRepository } from './modules/identity/infrastructure/persistence/customer-verification.repository'
import { Refresh } from './modules/identity/application/services/refresh.service'
import { RotationRepository } from './modules/identity/infrastructure/persistence/rotation.repository'
import { ListSessions } from './modules/identity/application/services/list-sessions.service'
import { SessionDirectoryRepository } from './modules/identity/infrastructure/persistence/session-directory.repository'
import { RevokeSession } from './modules/identity/application/services/revoke-session.service'
import { SessionRevocationRepository } from './modules/identity/infrastructure/persistence/session-revocation.repository'
import { Recover } from './modules/identity/application/services/recover.service'
import { RecoveryRepository } from './modules/identity/infrastructure/persistence/recovery.repository'
import { ResetPassword } from './modules/identity/application/services/reset-password.service'
import { ResetRepository } from './modules/identity/infrastructure/persistence/reset.repository'
import { EnrollMfa } from './modules/identity/application/services/enroll-mfa.service'
import { MfaEnrollmentRepository } from './modules/identity/infrastructure/persistence/mfa-enrollment.repository'
import { StaffController } from './modules/identity/presentation/staff-controller'
import { StaffService } from './modules/identity/application/staff'
import { PostgresStaff } from './modules/identity/infrastructure/postgres-staff'
import { AttendanceController } from './modules/identity/presentation/attendance-controller'
import { AttendanceService } from './modules/identity/application/attendance'
import { PostgresAttendance } from './modules/identity/infrastructure/postgres-attendance'
import { DelegationsController } from './modules/identity/presentation/delegations-controller'
import { DelegationService } from './modules/identity/application/delegations'
import { PostgresDelegations } from './modules/identity/infrastructure/postgres-delegations'
import { EvaluationsController } from './modules/identity/presentation/evaluations-controller'
import { EvaluationService } from './modules/identity/application/evaluations'
import { PostgresEvaluations } from './modules/identity/infrastructure/postgres-evaluations'
import { LeaveRequestsController } from './modules/identity/presentation/leave-requests-controller'
import { LeaveService } from './modules/identity/application/leave-requests'
import { PostgresLeaveRequests } from './modules/identity/infrastructure/postgres-leave-requests'
import { MeAttendanceController } from './modules/identity/presentation/me-attendance-controller'
import { MeRosterController } from './modules/identity/presentation/me-roster-controller'
import { RosterService } from './modules/identity/application/roster'
import { PostgresRoster } from './modules/identity/infrastructure/postgres-roster'
import { MeTrainingController } from './modules/identity/presentation/me-training-controller'
import { TrainingService } from './modules/identity/application/training'
import { PostgresTraining } from './modules/identity/infrastructure/postgres-training'
import { ShiftsController } from './modules/identity/presentation/shifts-controller'
import { ShiftService } from './modules/identity/application/shifts'
import { PostgresShifts } from './modules/identity/infrastructure/postgres-shifts'
import { TrainingsController } from './modules/identity/presentation/trainings-controller'
import { TrainingRecordService } from './modules/identity/application/trainings'
import { PostgresTrainings } from './modules/identity/infrastructure/postgres-trainings'
import { DepartmentsController } from './modules/identity/presentation/departments-controller'
import { DepartmentService } from './modules/identity/application/departments'
import { PostgresDepartments } from './modules/identity/infrastructure/postgres-departments'
import { AuthorizerRepository } from './modules/identity/infrastructure/persistence/authorizer.repository'
import { RolesController } from './modules/identity/presentation/roles-controller'
import { RoleService } from './modules/identity/application/roles'
import { PostgresRoles } from './modules/identity/infrastructure/postgres-roles'
import { GrantRulesController } from './modules/identity/presentation/grant-rules-controller'
import { GrantRuleService } from './modules/identity/application/grant-rules'
import { PostgresGrantRules } from './modules/identity/infrastructure/postgres-grant-rules'
import { isOperation } from './platform/operations'
import { StaffRolesController } from './modules/identity/presentation/staff-roles-controller'
import { StaffRoleService } from './modules/identity/application/staff-roles'
import { PostgresStaffRoles } from './modules/identity/infrastructure/postgres-staff-roles'
import { IdentitiesController } from './modules/identity/presentation/identities-controller'
import {
  IdentityService,
  UnavailableInvitations,
  type InvitationSender,
} from './modules/identity/application/identities'
import { PostgresIdentities } from './modules/identity/infrastructure/postgres-identities'
import { BoundChallengeRepository } from './modules/identity/infrastructure/persistence/bound-challenge.repository'
import {
  CAPABILITIES,
  CAPABILITY_ISSUER,
  type Capabilities,
} from './modules/identity/application/ports/capability.port'
import { SignedCapabilities } from './modules/identity/infrastructure/adapters/signed-capabilities.adapter'
import { ActivateFactor } from './modules/identity/application/services/activate-factor.service'
import { FactorRepository } from './modules/identity/infrastructure/persistence/factor.repository'
import { ActivationRepository } from './modules/identity/infrastructure/persistence/activation.repository'
import { StaffAuthRepository } from './modules/identity/infrastructure/persistence/staff-auth.repository'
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
    { provide: CAPABILITY_ISSUER, useFactory: () => signed },
  ],
  exports: [STORAGE, CAPABILITIES, CODE_SENDER, CAPABILITY_ISSUER],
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
  ],
  controllers: [
    IdentityController,
    DepartmentsController,
    StaffController,
    AttendanceController,
    MeAttendanceController,
    MeRosterController,
    MeTrainingController,
    DelegationsController,
    EvaluationsController,
    LeaveRequestsController,
    ShiftsController,
    TrainingsController,
    RolesController,
    GrantRulesController,
    StaffRolesController,
    IdentitiesController,
  ],
  providers: [
    {
      provide: ActivateStaff,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateStaff(new ActivationRepository(c.db), codeSender),
    },
    {
      provide: ActivateFactor,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateFactor(new FactorRepository(c.db)),
    },
    {
      provide: IssueChallenge,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new IssueChallenge(
          new ChallengeRepository(c.db, c.redis),
          codeSender,
          new BoundChallengeRepository(c.db),
          capabilities,
        ),
    },
    {
      provide: ReadMe,
      inject: [Connections],
      useFactory: (c: Connections) => new ReadMe(new SessionProfileRepository(c.db)),
    },
    {
      provide: Logout,
      inject: [Connections],
      useFactory: (c: Connections) => new Logout(new RevocationRepository(c.db)),
    },
    {
      provide: VerifyCustomer,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new VerifyCustomer(
          new CustomerVerificationRepository(c.db),
          Number(process.env.SESSION_TTL_MINUTES || 480),
        ),
    },
    {
      provide: Refresh,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new Refresh(new RotationRepository(c.db), Number(process.env.SESSION_TTL_MINUTES || 480)),
    },
    {
      provide: ListSessions,
      inject: [Connections],
      useFactory: (c: Connections) => new ListSessions(new SessionDirectoryRepository(c.db)),
    },
    {
      provide: RevokeSession,
      inject: [Connections],
      useFactory: (c: Connections) => new RevokeSession(new SessionRevocationRepository(c.db)),
    },
    {
      provide: Recover,
      inject: [Connections],
      useFactory: (c: Connections) => new Recover(new RecoveryRepository(c.db, c.redis), codeSender),
    },
    {
      provide: ResetPassword,
      inject: [Connections],
      useFactory: (c: Connections) => new ResetPassword(new ResetRepository(c.db, c.redis)),
    },
    {
      provide: EnrollMfa,
      inject: [Connections],
      useFactory: (c: Connections) => new EnrollMfa(new MfaEnrollmentRepository(c.db, c.redis)),
    },
    {
      provide: TrainingRecordService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TrainingRecordService(new PostgresTrainings(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: ShiftService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ShiftService(new PostgresShifts(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: LeaveService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new LeaveService(new PostgresLeaveRequests(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: EvaluationService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new EvaluationService(new PostgresEvaluations(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: DelegationService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new DelegationService(new PostgresDelegations(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: TrainingService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TrainingService(new PostgresTraining(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: RosterService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RosterService(new PostgresRoster(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: AttendanceService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AttendanceService(new PostgresAttendance(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: StaffService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffService(new PostgresStaff(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: DepartmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new DepartmentService(new PostgresDepartments(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: RoleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RoleService(new PostgresRoles(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: GrantRuleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new GrantRuleService(new PostgresGrantRules(c.db), new AuthorizerRepository(c.db), isOperation),
    },
    {
      provide: StaffRoleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffRoleService(new PostgresStaffRoles(c.db), new AuthorizerRepository(c.db)),
    },
    {
      provide: IdentityService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new IdentityService(
          new PostgresIdentities(c.db),
          new AuthorizerRepository(c.db),
          invitationSender,
        ),
    },
    {
      provide: StaffSignIn,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffSignIn(
          new StaffAuthRepository(c.db, c.redis),
          Number(process.env.SESSION_TTL_MINUTES || 480),
          codeSender,
        ),
    },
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
