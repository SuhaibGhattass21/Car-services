import 'reflect-metadata'
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import helmet from 'helmet'
import { Connections } from './platform/connections'
import { HealthModule } from './modules/health/health.module'
import { DomainErrorFilter } from './shared/error.filter'
import { PlatformModule } from './platform/platform.module'
import { CatalogController } from './modules/catalog/presentation/controller'
import { ListLookups } from './modules/catalog/application/list-lookups'
import { IdentityController } from './modules/identity/presentation/controller'
import { StaffSignIn } from './modules/identity/application/staff-login'
import {
  ActivateStaff,
  UnavailableSender,
  type CodeSender,
} from './modules/identity/application/activate-staff'
import { IssueChallenge } from './modules/identity/application/issue-challenge'
import { PostgresChallenges } from './modules/identity/infrastructure/postgres-challenges'
import { sessionMiddleware } from './modules/identity/presentation/session-middleware'
import { PostgresSessions } from './modules/identity/infrastructure/postgres-sessions'
import { ReadMe } from './modules/identity/application/me'
import { PostgresProfiles } from './modules/identity/infrastructure/postgres-profiles'
import { Logout } from './modules/identity/application/logout'
import { PostgresRevocations } from './modules/identity/infrastructure/postgres-revocations'
import { VerifyCustomer } from './modules/identity/application/verify-customer'
import { PostgresCustomerVerification } from './modules/identity/infrastructure/postgres-customer-verification'
import { Refresh } from './modules/identity/application/refresh'
import { PostgresRotations } from './modules/identity/infrastructure/postgres-rotations'
import { ListSessions } from './modules/identity/application/list-sessions'
import { PostgresSessionDirectory } from './modules/identity/infrastructure/postgres-session-directory'
import { RevokeSession } from './modules/identity/application/revoke-session'
import { PostgresSessionRevocations } from './modules/identity/infrastructure/postgres-session-revocations'
import { Recover } from './modules/identity/application/recover'
import { PostgresRecoveries } from './modules/identity/infrastructure/postgres-recoveries'
import { ResetPassword } from './modules/identity/application/reset-password'
import { PostgresResets } from './modules/identity/infrastructure/postgres-resets'
import { EnrollMfa } from './modules/identity/application/enroll-mfa'
import { PostgresMfaEnrollments } from './modules/identity/infrastructure/postgres-mfa-enrollments'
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
import { AnswersController } from './modules/catalog/presentation/answers-controller'
import { AnswerService } from './modules/catalog/application/answers'
import { PostgresAnswers } from './modules/catalog/infrastructure/postgres-answers'
import { BundleItemsController } from './modules/catalog/presentation/bundle-items-controller'
import { BundleItemService } from './modules/catalog/application/bundle-items'
import { PostgresBundleItems } from './modules/catalog/infrastructure/postgres-bundle-items'
import { EmergencyFormController } from './modules/catalog/presentation/emergency-form-controller'
import { EmergencyFormService } from './modules/catalog/application/emergency-form'
import { PostgresEmergencyForms } from './modules/catalog/infrastructure/postgres-emergency-form'
import { FormsController } from './modules/catalog/presentation/forms-controller'
import { FormService } from './modules/catalog/application/forms'
import { PostgresForms } from './modules/catalog/infrastructure/postgres-forms'
import { LookupAdminController } from './modules/catalog/presentation/lookup-admin-controller'
import { LookupAdminService } from './modules/catalog/application/lookup-admin'
import { PostgresLookupAdmin } from './modules/catalog/infrastructure/postgres-lookup-admin'
import { PoliciesController } from './modules/catalog/presentation/policies-controller'
import { PolicyService } from './modules/catalog/application/policies'
import { PostgresPolicies } from './modules/catalog/infrastructure/postgres-policies'
import { QuestionAdminController } from './modules/catalog/presentation/question-admin-controller'
import { QuestionAdminService } from './modules/catalog/application/question-admin'
import { PostgresQuestionAdmin } from './modules/catalog/infrastructure/postgres-question-admin'
import { ReferenceController } from './modules/catalog/presentation/reference-controller'
import { ServiceAdminController } from './modules/catalog/presentation/service-admin-controller'
import { ServiceAdminService } from './modules/catalog/application/service-admin'
import { PostgresServices } from './modules/catalog/infrastructure/postgres-services'
import { SubmissionsController } from './modules/catalog/presentation/submissions-controller'
import { SubmissionService } from './modules/catalog/application/submissions'
import { PostgresSubmissions } from './modules/catalog/infrastructure/postgres-submissions'
import { TemplatesController } from './modules/catalog/presentation/templates-controller'
import { TemplateService } from './modules/catalog/application/templates'
import { PostgresTemplates } from './modules/catalog/infrastructure/postgres-templates'
import { TasksController } from './modules/workflow/presentation/tasks-controller'
import { TaskService } from './modules/workflow/application/tasks'
import { PostgresTasks } from './modules/workflow/infrastructure/postgres-tasks'
import { ApprovalsController } from './modules/workflow/presentation/approvals-controller'
import { ApprovalService } from './modules/workflow/application/approvals'
import { PostgresApprovals } from './modules/workflow/infrastructure/postgres-approvals'
import { ExceptionRecordsController } from './modules/workflow/presentation/exception-records-controller'
import { ExceptionRecordService } from './modules/workflow/application/exception-records'
import { RecordsController } from './modules/workflow/presentation/records-controller'
import { RecordService } from './modules/workflow/application/records'
import { PostgresRecords } from './modules/workflow/infrastructure/postgres-records'
import { TransitionsController } from './modules/workflow/presentation/transitions-controller'
import { TransitionService } from './modules/workflow/application/transitions'
import { PostgresTransitions } from './modules/workflow/infrastructure/postgres-transitions'
import { AttachmentsController } from './modules/evidence/presentation/attachments-controller'
import { AttachmentService } from './modules/evidence/application/attachments'
import { PostgresAttachments } from './modules/evidence/infrastructure/postgres-attachments'
import { AuditEventsController } from './modules/evidence/presentation/audit-events-controller'
import { AuditEventService } from './modules/evidence/application/audit-events'
import { PostgresAuditEvents } from './modules/evidence/infrastructure/postgres-audit-events'
import { FilesController } from './modules/evidence/presentation/files-controller'
import { FileService } from './modules/evidence/application/files'
import { UnavailableStorage, type ObjectStorage } from './modules/evidence/application/storage'
import { PostgresFiles } from './modules/evidence/infrastructure/postgres-files'
import { RecordVersionsController } from './modules/evidence/presentation/record-versions-controller'
import { RecordVersionService } from './modules/evidence/application/record-versions'
import { PostgresRecordVersions } from './modules/evidence/infrastructure/postgres-record-versions'
import { SyncController } from './modules/evidence/presentation/sync-controller'
import { SyncService } from './modules/evidence/application/sync'
import { PostgresSyncs } from './modules/evidence/infrastructure/postgres-sync'
import { VehiclesController } from './modules/customers/presentation/vehicles-controller'
import { VehicleService } from './modules/customers/application/vehicles'
import { PostgresVehicles } from './modules/customers/infrastructure/postgres-vehicles'
import { CustomersController } from './modules/customers/presentation/customers-controller'
import { CustomerService } from './modules/customers/application/customers'
import { PostgresCustomers } from './modules/customers/infrastructure/postgres-customers'
import { InteractionsController } from './modules/customers/presentation/interactions-controller'
import { InteractionService } from './modules/customers/application/interactions'
import { PostgresInteractions } from './modules/customers/infrastructure/postgres-interactions'
import { DeletionController } from './modules/customers/presentation/deletion-controller'
import { DeletionService } from './modules/customers/application/deletion'
import { PostgresDeletions } from './modules/customers/infrastructure/postgres-deletion'
import { PhoneController } from './modules/customers/presentation/phone-controller'
import { ChangePhone } from './modules/customers/application/phone-change'
import { PostgresPhoneChanges } from './modules/customers/infrastructure/postgres-phone-change'
import { ProfileController } from './modules/customers/presentation/profile-controller'
import { ProfileService } from './modules/customers/application/profile'
import { PostgresCustomerProfiles } from './modules/customers/infrastructure/postgres-profile'
import { RepresentationsController } from './modules/customers/presentation/representations-controller'
import { RepresentationService } from './modules/customers/application/representations'
import { PostgresRepresentations } from './modules/customers/infrastructure/postgres-representations'
import { MyVehiclesController } from './modules/customers/presentation/my-vehicles-controller'
import { MyVehicleService } from './modules/customers/application/my-vehicles'
import { PostgresMyVehicles } from './modules/customers/infrastructure/postgres-my-vehicles'
import { OwnershipsController } from './modules/customers/presentation/ownerships-controller'
import { OwnershipService } from './modules/customers/application/ownerships'
import { PostgresOwnerships } from './modules/customers/infrastructure/postgres-ownerships'
import { ReferencesController } from './modules/customers/presentation/references-controller'
import { ReferenceMergeService } from './modules/customers/application/reference-merge'
import { PostgresReferenceMerges } from './modules/customers/infrastructure/postgres-reference-merge'
import { DelegationController } from './modules/customers/presentation/delegation-controller'
import { RepresentativeService } from './modules/customers/application/delegation'
import { PostgresRepresentatives } from './modules/customers/infrastructure/postgres-delegation'
import { RequestDelegationController } from './modules/customers/presentation/request-delegation-controller'
import { RequestDelegationService } from './modules/customers/application/request-delegation'
import { PostgresRequestDelegations } from './modules/customers/infrastructure/postgres-request-delegation'
import { EmergencyController } from './modules/jobs/presentation/emergency-controller'
import { EmergencyService } from './modules/jobs/application/emergency'
import { PostgresEmergencies } from './modules/jobs/infrastructure/postgres-emergencies'
import { AppointmentsController } from './modules/jobs/presentation/appointments-controller'
import { AppointmentService } from './modules/jobs/application/appointments'
import { PostgresAppointments } from './modules/jobs/infrastructure/postgres-appointments'
import { CallCenterController } from './modules/jobs/presentation/call-center-controller'
import { CallCenterService } from './modules/jobs/application/call-center'
import { PostgresCallCenter } from './modules/jobs/infrastructure/postgres-call-center'
import { FeeComponentsController } from './modules/jobs/presentation/fee-components-controller'
import { FeeComponentService } from './modules/jobs/application/fee-components'
import { PostgresFeeComponents } from './modules/jobs/infrastructure/postgres-fee-components'
import { FeeOffersController } from './modules/jobs/presentation/fee-offers-controller'
import { FeeOfferService } from './modules/jobs/application/fee-offers'
import { PostgresFeeOffers } from './modules/jobs/infrastructure/postgres-fee-offers'
import { JobHoldsController } from './modules/jobs/presentation/job-holds-controller'
import { JobHoldService } from './modules/jobs/application/job-holds'
import { PostgresJobHolds } from './modules/jobs/infrastructure/postgres-job-holds'
import { JobsController } from './modules/jobs/presentation/jobs-controller'
import { JobService } from './modules/jobs/application/jobs'
import { PostgresJobs } from './modules/jobs/infrastructure/postgres-jobs'
import { JobCloseController } from './modules/jobs/presentation/job-close-controller'
import { JobCloseService } from './modules/jobs/application/job-close'
import { PostgresJobClosures } from './modules/jobs/infrastructure/postgres-job-close'
import { JobDocumentsController } from './modules/jobs/presentation/job-documents-controller'
import { JobDocumentService } from './modules/jobs/application/job-documents'
import { PostgresJobDocuments } from './modules/jobs/infrastructure/postgres-job-documents'
import { JobHoldOpenController } from './modules/jobs/presentation/job-hold-open-controller'
import { JobHoldOpenService } from './modules/jobs/application/job-hold-open'
import { PostgresJobHoldOpener } from './modules/jobs/infrastructure/postgres-job-hold-open'
import { JobLinkedController } from './modules/jobs/presentation/job-linked-controller'
import { LinkedRequestService } from './modules/jobs/application/job-linked'
import { PostgresLinkedRequests } from './modules/jobs/infrastructure/postgres-linked-requests'
import { JobReclassifyController } from './modules/jobs/presentation/job-reclassify-controller'
import { ReclassifyService } from './modules/jobs/application/job-reclassify'
import { PostgresReclassifier } from './modules/jobs/infrastructure/postgres-reclassify'
import { JobReopenController } from './modules/jobs/presentation/job-reopen-controller'
import { JobReopenService } from './modules/jobs/application/job-reopen'
import { PostgresJobReopener } from './modules/jobs/infrastructure/postgres-job-reopen'
import { ServiceReportController } from './modules/jobs/presentation/job-service-report-controller'
import { ServiceReportService } from './modules/jobs/application/job-service-report'
import { PostgresServiceReports } from './modules/jobs/infrastructure/postgres-service-report'
import { JobTerminateController } from './modules/jobs/presentation/job-terminate-controller'
import { JobTerminateService } from './modules/jobs/application/job-terminate'
import { PostgresJobTerminations } from './modules/jobs/infrastructure/postgres-job-terminate'
import { JobWorkOrdersController } from './modules/jobs/presentation/job-work-orders-controller'
import { WorkOrderService } from './modules/jobs/application/job-work-orders'
import { PostgresWorkOrders } from './modules/jobs/infrastructure/postgres-work-orders'
import { MyJobsController } from './modules/jobs/presentation/my-jobs-controller'
import { MyJobService } from './modules/jobs/application/my-jobs'
import { PostgresMyJobs } from './modules/jobs/infrastructure/postgres-my-jobs'
import { MyRequestsController } from './modules/jobs/presentation/my-requests-controller'
import { MyRequestService } from './modules/jobs/application/my-requests'
import { PostgresMyRequests } from './modules/jobs/infrastructure/postgres-my-requests'
import { RequestItemsController } from './modules/jobs/presentation/request-items-controller'
import { RequestItemService } from './modules/jobs/application/request-items'
import { PostgresRequestItems } from './modules/jobs/infrastructure/postgres-request-items'
import { RequestsController } from './modules/jobs/presentation/requests-controller'
import { RequestService } from './modules/jobs/application/requests'
import { PostgresRequests } from './modules/jobs/infrastructure/postgres-requests'
import { RequestAppointmentController } from './modules/jobs/presentation/request-appointment-controller'
import { RequestAppointmentService } from './modules/jobs/application/request-appointment'
import { PostgresRequestAppointments } from './modules/jobs/infrastructure/postgres-request-appointment'
import { RequestAppointmentsController } from './modules/jobs/presentation/request-appointments-controller'
import { RequestAppointmentRecorder } from './modules/jobs/application/request-appointments'
import { PostgresRequestAppointmentRecorder } from './modules/jobs/infrastructure/postgres-request-appointments'
import { AddressesController } from './modules/customers/presentation/addresses-controller'
import { AddressService } from './modules/customers/application/addresses'
import { PostgresAddresses } from './modules/customers/infrastructure/postgres-addresses'
import { PostgresExceptionRecords } from './modules/workflow/infrastructure/postgres-exception-records'
import { OfferingsController } from './modules/catalog/presentation/offerings-controller'
import { OfferingService } from './modules/catalog/application/offerings'
import { PostgresOfferings } from './modules/catalog/infrastructure/postgres-offerings'
import { EligibilitiesController } from './modules/catalog/presentation/eligibilities-controller'
import { EligibilityService } from './modules/catalog/application/eligibilities'
import { PostgresEligibilities } from './modules/catalog/infrastructure/postgres-eligibilities'
import { DepartmentsController } from './modules/identity/presentation/departments-controller'
import { DepartmentService } from './modules/identity/application/departments'
import { PostgresDepartments } from './modules/identity/infrastructure/postgres-departments'
import { PostgresAuthorizer } from './modules/identity/infrastructure/postgres-authorizer'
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
import { PostgresBoundChallenges } from './modules/identity/infrastructure/postgres-bound-challenges'
import { SignedCapabilities, type Capabilities } from './modules/identity/application/capabilities'
import { ActivateFactor } from './modules/identity/application/activate-factor'
import { PostgresFactors } from './modules/identity/infrastructure/postgres-factors'
import { PostgresActivations } from './modules/identity/infrastructure/postgres-activations'
import { PostgresStaffAuth } from './modules/identity/infrastructure/postgres-staff-auth'
import { PostgresDirectory } from './modules/catalog/infrastructure/postgres-directory'
// No SMS provider is activated. Delivery fails closed until an adapter is supplied.
let codeSender: CodeSender = new UnavailableSender()
let invitationSender: InvitationSender = new UnavailableInvitations()
const signed = new SignedCapabilities()
let capabilities: Capabilities = signed
let storage: ObjectStorage = new UnavailableStorage()
@Module({
  imports: [PlatformModule, HealthModule],
  controllers: [
    CatalogController,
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
    AnswersController,
    BundleItemsController,
    OfferingsController,
    ExceptionRecordsController,
    RecordsController,
    TransitionsController,
    AttachmentsController,
    AuditEventsController,
    FilesController,
    RecordVersionsController,
    SyncController,
    VehiclesController,
    AddressesController,
    CustomersController,
    InteractionsController,
    DeletionController,
    PhoneController,
    ProfileController,
    RepresentationsController,
    MyVehiclesController,
    OwnershipsController,
    ReferencesController,
    DelegationController,
    EmergencyController,
    AppointmentsController,
    CallCenterController,
    FeeComponentsController,
    FeeOffersController,
    JobHoldsController,
    JobsController,
    JobCloseController,
    JobDocumentsController,
    ServiceReportController,
    JobTerminateController,
    JobWorkOrdersController,
    MyJobsController,
    MyRequestsController,
    RequestItemsController,
    RequestsController,
    RequestAppointmentController,
    RequestAppointmentsController,
    JobHoldOpenController,
    JobLinkedController,
    JobReclassifyController,
    JobReopenController,
    RequestDelegationController,
    ApprovalsController,
    TasksController,
    TemplatesController,
    SubmissionsController,
    ServiceAdminController,
    ReferenceController,
    QuestionAdminController,
    PoliciesController,
    LookupAdminController,
    FormsController,
    EmergencyFormController,
    EligibilitiesController,
    RolesController,
    GrantRulesController,
    StaffRolesController,
    IdentitiesController,
  ],
  providers: [
    {
      provide: ListLookups,
      inject: [Connections],
      useFactory: (c: Connections) => new ListLookups(new PostgresDirectory(c.db)),
    },
    {
      provide: ActivateStaff,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateStaff(new PostgresActivations(c.db), codeSender),
    },
    {
      provide: ActivateFactor,
      inject: [Connections],
      useFactory: (c: Connections) => new ActivateFactor(new PostgresFactors(c.db)),
    },
    {
      provide: IssueChallenge,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new IssueChallenge(
          new PostgresChallenges(c.db, c.redis),
          codeSender,
          new PostgresBoundChallenges(c.db),
          capabilities,
        ),
    },
    {
      provide: ReadMe,
      inject: [Connections],
      useFactory: (c: Connections) => new ReadMe(new PostgresProfiles(c.db)),
    },
    {
      provide: Logout,
      inject: [Connections],
      useFactory: (c: Connections) => new Logout(new PostgresRevocations(c.db)),
    },
    {
      provide: VerifyCustomer,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new VerifyCustomer(
          new PostgresCustomerVerification(c.db),
          Number(process.env.SESSION_TTL_MINUTES || 480),
        ),
    },
    {
      provide: Refresh,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new Refresh(new PostgresRotations(c.db), Number(process.env.SESSION_TTL_MINUTES || 480)),
    },
    {
      provide: ListSessions,
      inject: [Connections],
      useFactory: (c: Connections) => new ListSessions(new PostgresSessionDirectory(c.db)),
    },
    {
      provide: RevokeSession,
      inject: [Connections],
      useFactory: (c: Connections) => new RevokeSession(new PostgresSessionRevocations(c.db)),
    },
    {
      provide: Recover,
      inject: [Connections],
      useFactory: (c: Connections) => new Recover(new PostgresRecoveries(c.db, c.redis), codeSender),
    },
    {
      provide: ResetPassword,
      inject: [Connections],
      useFactory: (c: Connections) => new ResetPassword(new PostgresResets(c.db, c.redis)),
    },
    {
      provide: EnrollMfa,
      inject: [Connections],
      useFactory: (c: Connections) => new EnrollMfa(new PostgresMfaEnrollments(c.db, c.redis)),
    },
    {
      provide: EligibilityService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new EligibilityService(new PostgresEligibilities(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: EmergencyFormService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new EmergencyFormService(new PostgresEmergencyForms(c.db), capabilities),
    },
    {
      provide: FormService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new FormService(new PostgresForms(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: LookupAdminService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new LookupAdminService(new PostgresLookupAdmin(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: PolicyService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new PolicyService(new PostgresPolicies(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: QuestionAdminService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new QuestionAdminService(new PostgresQuestionAdmin(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ServiceAdminService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ServiceAdminService(new PostgresServices(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: SubmissionService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new SubmissionService(new PostgresSubmissions(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: TemplateService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TemplateService(new PostgresTemplates(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: TaskService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TaskService(new PostgresTasks(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ApprovalService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ApprovalService(new PostgresApprovals(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ExceptionRecordService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ExceptionRecordService(new PostgresExceptionRecords(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RecordService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RecordService(new PostgresRecords(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: TransitionService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TransitionService(new PostgresTransitions(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: AttachmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AttachmentService(new PostgresAttachments(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: AuditEventService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AuditEventService(new PostgresAuditEvents(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: FileService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new FileService(new PostgresFiles(c.db), new PostgresAuthorizer(c.db), capabilities, storage),
    },
    {
      provide: RecordVersionService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RecordVersionService(new PostgresRecordVersions(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: SyncService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new SyncService(new PostgresSyncs(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: VehicleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new VehicleService(new PostgresVehicles(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: CustomerService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new CustomerService(new PostgresCustomers(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: InteractionService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new InteractionService(new PostgresInteractions(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: DeletionService,
      inject: [Connections],
      useFactory: (c: Connections) => new DeletionService(new PostgresDeletions(c.db)),
    },
    {
      provide: ChangePhone,
      inject: [Connections],
      useFactory: (c: Connections) => new ChangePhone(new PostgresPhoneChanges(c.db)),
    },
    {
      provide: ProfileService,
      inject: [Connections],
      useFactory: (c: Connections) => new ProfileService(new PostgresCustomerProfiles(c.db)),
    },
    {
      provide: RepresentationService,
      inject: [Connections],
      useFactory: (c: Connections) => new RepresentationService(new PostgresRepresentations(c.db)),
    },
    {
      provide: MyVehicleService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyVehicleService(new PostgresMyVehicles(c.db)),
    },
    {
      provide: OwnershipService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new OwnershipService(new PostgresOwnerships(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ReferenceMergeService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ReferenceMergeService(new PostgresReferenceMerges(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RepresentativeService,
      inject: [Connections],
      useFactory: (c: Connections) => new RepresentativeService(new PostgresRepresentatives(c.db)),
    },
    {
      provide: RequestDelegationService,
      inject: [Connections],
      useFactory: (c: Connections) => new RequestDelegationService(new PostgresRequestDelegations(c.db)),
    },
    {
      provide: EmergencyService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new EmergencyService(new PostgresEmergencies(c.db, c.redis), codeSender, capabilities, signed),
    },
    {
      provide: AppointmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AppointmentService(new PostgresAppointments(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: CallCenterService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new CallCenterService(new PostgresCallCenter(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: FeeComponentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new FeeComponentService(new PostgresFeeComponents(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: FeeOfferService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new FeeOfferService(new PostgresFeeOffers(c.db), new PostgresAuthorizer(c.db), capabilities),
    },
    {
      provide: JobHoldService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobHoldService(new PostgresJobHolds(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: JobService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobService(new PostgresJobs(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: JobCloseService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobCloseService(new PostgresJobClosures(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: JobDocumentService,
      inject: [Connections],
      useFactory: (c: Connections) => new JobDocumentService(new PostgresJobDocuments(c.db)),
    },
    {
      provide: JobHoldOpenService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobHoldOpenService(new PostgresJobHoldOpener(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: LinkedRequestService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new LinkedRequestService(new PostgresLinkedRequests(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ReclassifyService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ReclassifyService(new PostgresReclassifier(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: JobReopenService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobReopenService(new PostgresJobReopener(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ServiceReportService,
      inject: [Connections],
      useFactory: (c: Connections) => new ServiceReportService(new PostgresServiceReports(c.db)),
    },
    {
      provide: JobTerminateService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new JobTerminateService(new PostgresJobTerminations(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: WorkOrderService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new WorkOrderService(new PostgresWorkOrders(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: MyJobService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyJobService(new PostgresMyJobs(c.db)),
    },
    {
      provide: MyRequestService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyRequestService(new PostgresMyRequests(c.db)),
    },
    {
      provide: RequestItemService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestItemService(new PostgresRequestItems(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RequestService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestService(new PostgresRequests(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RequestAppointmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestAppointmentService(new PostgresRequestAppointments(c.db)),
    },
    {
      provide: RequestAppointmentRecorder,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestAppointmentRecorder(
          new PostgresRequestAppointmentRecorder(c.db),
          new PostgresAuthorizer(c.db),
        ),
    },
    {
      provide: AddressService,
      inject: [Connections],
      useFactory: (c: Connections) => new AddressService(new PostgresAddresses(c.db)),
    },
    {
      provide: OfferingService,
      inject: [Connections],
      useFactory: (c: Connections) => new OfferingService(new PostgresOfferings(c.db)),
    },
    {
      provide: BundleItemService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new BundleItemService(new PostgresBundleItems(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: AnswerService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AnswerService(new PostgresAnswers(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: TrainingRecordService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TrainingRecordService(new PostgresTrainings(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: ShiftService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new ShiftService(new PostgresShifts(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: LeaveService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new LeaveService(new PostgresLeaveRequests(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: EvaluationService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new EvaluationService(new PostgresEvaluations(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: DelegationService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new DelegationService(new PostgresDelegations(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: TrainingService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new TrainingService(new PostgresTraining(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RosterService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RosterService(new PostgresRoster(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: AttendanceService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new AttendanceService(new PostgresAttendance(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: StaffService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffService(new PostgresStaff(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: DepartmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new DepartmentService(new PostgresDepartments(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: RoleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RoleService(new PostgresRoles(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: GrantRuleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new GrantRuleService(new PostgresGrantRules(c.db), new PostgresAuthorizer(c.db), isOperation),
    },
    {
      provide: StaffRoleService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffRoleService(new PostgresStaffRoles(c.db), new PostgresAuthorizer(c.db)),
    },
    {
      provide: IdentityService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new IdentityService(
          new PostgresIdentities(c.db),
          new PostgresAuthorizer(c.db),
          invitationSender,
        ),
    },
    {
      provide: StaffSignIn,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new StaffSignIn(
          new PostgresStaffAuth(c.db, c.redis),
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
  app.use(sessionMiddleware(new PostgresSessions(app.get(Connections).db), origins))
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
