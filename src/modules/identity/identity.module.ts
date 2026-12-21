import { Module } from '@nestjs/common'
import { CAPABILITIES, type Capabilities } from './application/ports/capability.port'
import { CODE_SENDER, type CodeSender } from './application/ports/code-sender.port'
import { INVITATION_SENDER, type InvitationSender } from './application/ports/invitation-sender.port'
import { Connections } from '../../platform/connections'
import { IdentityController } from './presentation/controllers/auth.controller'
import { StaffSignIn } from './application/services/staff-login.service'
import { ActivateStaff } from './application/services/activate-staff.service'
import { IssueChallenge } from './application/services/issue-challenge.service'
import { ChallengeRepository } from './infrastructure/persistence/challenge.repository'
import { ReadMe } from './application/services/read-me.service'
import { SessionProfileRepository } from './infrastructure/persistence/profile.repository'
import { Logout } from './application/services/logout.service'
import { RevocationRepository } from './infrastructure/persistence/revocation.repository'
import { VerifyCustomer } from './application/services/verify-customer.service'
import { CustomerVerificationRepository } from './infrastructure/persistence/customer-verification.repository'
import { Refresh } from './application/services/refresh.service'
import { RotationRepository } from './infrastructure/persistence/rotation.repository'
import { ListSessions } from './application/services/list-sessions.service'
import { SessionDirectoryRepository } from './infrastructure/persistence/session-directory.repository'
import { RevokeSession } from './application/services/revoke-session.service'
import { SessionRevocationRepository } from './infrastructure/persistence/session-revocation.repository'
import { Recover } from './application/services/recover.service'
import { RecoveryRepository } from './infrastructure/persistence/recovery.repository'
import { ResetPassword } from './application/services/reset-password.service'
import { ResetRepository } from './infrastructure/persistence/reset.repository'
import { EnrollMfa } from './application/services/enroll-mfa.service'
import { MfaEnrollmentRepository } from './infrastructure/persistence/mfa-enrollment.repository'
import { StaffController } from './presentation/controllers/staff.controller'
import { StaffService } from './application/services/staff.service'
import { PostgresStaff } from './infrastructure/persistence/staff.repository'
import { AttendanceController } from './presentation/controllers/attendance.controller'
import { AttendanceService } from './application/services/attendance.service'
import { PostgresAttendance } from './infrastructure/persistence/attendance.repository'
import { DelegationsController } from './presentation/controllers/delegations.controller'
import { DelegationService } from './application/services/delegation.service'
import { PostgresDelegations } from './infrastructure/persistence/delegation.repository'
import { EvaluationsController } from './presentation/controllers/evaluations.controller'
import { EvaluationService } from './application/services/evaluation.service'
import { PostgresEvaluations } from './infrastructure/persistence/evaluation.repository'
import { LeaveRequestsController } from './presentation/controllers/leave-requests.controller'
import { LeaveService } from './application/services/leave-request.service'
import { PostgresLeaveRequests } from './infrastructure/persistence/leave-request.repository'
import { MeAttendanceController } from './presentation/controllers/me-attendance.controller'
import { MeRosterController } from './presentation/controllers/me-roster.controller'
import { RosterService } from './application/services/roster.service'
import { PostgresRoster } from './infrastructure/persistence/roster.repository'
import { MeTrainingController } from './presentation/controllers/me-training.controller'
import { TrainingService } from './application/services/training.service'
import { PostgresTraining } from './infrastructure/persistence/training.repository'
import { ShiftsController } from './presentation/controllers/shifts.controller'
import { ShiftService } from './application/services/shift.service'
import { PostgresShifts } from './infrastructure/persistence/shift.repository'
import { TrainingsController } from './presentation/controllers/trainings.controller'
import { TrainingRecordService } from './application/services/training-record.service'
import { PostgresTrainings } from './infrastructure/persistence/training-record.repository'
import { DepartmentsController } from './presentation/controllers/departments.controller'
import { DepartmentService } from './application/services/department.service'
import { PostgresDepartments } from './infrastructure/persistence/department.repository'
import { AuthorizerRepository } from './infrastructure/persistence/authorizer.repository'
import { RolesController } from './presentation/controllers/roles.controller'
import { RoleService } from './application/services/role.service'
import { PostgresRoles } from './infrastructure/persistence/role.repository'
import { GrantRulesController } from './presentation/controllers/grant-rules.controller'
import { GrantRuleService } from './application/services/grant-rule.service'
import { PostgresGrantRules } from './infrastructure/persistence/grant-rule.repository'
import { StaffRolesController } from './presentation/controllers/staff-roles.controller'
import { StaffRoleService } from './application/services/staff-role.service'
import { PostgresStaffRoles } from './infrastructure/persistence/staff-role.repository'
import { IdentitiesController } from './presentation/controllers/identities.controller'
import { IdentityService } from './application/services/identity.service'
import { PostgresIdentities } from './infrastructure/persistence/identity.repository'
import { BoundChallengeRepository } from './infrastructure/persistence/bound-challenge.repository'
import { ActivateFactor } from './application/services/activate-factor.service'
import { FactorRepository } from './infrastructure/persistence/factor.repository'
import { ActivationRepository } from './infrastructure/persistence/activation.repository'
import { StaffAuthRepository } from './infrastructure/persistence/staff-auth.repository'
import { isOperation } from '../../platform/operations'

/** Identity: sign-in, sessions and recovery, plus staff, workforce, roles and grants. */
@Module({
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
      inject: [Connections, CODE_SENDER],
      useFactory: (c: Connections, codeSender: CodeSender) =>
        new ActivateStaff(new ActivationRepository(c.db), codeSender),
    },
    {
      provide: ActivateFactor,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateFactor(new FactorRepository(c.db)),
    },
    {
      provide: IssueChallenge,
      inject: [Connections, CODE_SENDER, CAPABILITIES],
      useFactory: (c: Connections, codeSender: CodeSender, capabilities: Capabilities) =>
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
      inject: [Connections, CODE_SENDER],
      useFactory: (c: Connections, codeSender: CodeSender) =>
        new Recover(new RecoveryRepository(c.db, c.redis), codeSender),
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
      inject: [Connections, INVITATION_SENDER],
      useFactory: (c: Connections, invitationSender: InvitationSender) =>
        new IdentityService(
          new PostgresIdentities(c.db),
          new AuthorizerRepository(c.db),
          invitationSender,
        ),
    },
    {
      provide: StaffSignIn,
      inject: [Connections, CODE_SENDER],
      useFactory: (c: Connections, codeSender: CodeSender) =>
        new StaffSignIn(
          new StaffAuthRepository(c.db, c.redis),
          Number(process.env.SESSION_TTL_MINUTES || 480),
          codeSender,
        ),
    },
  ],
})
export class IdentityModule {}
