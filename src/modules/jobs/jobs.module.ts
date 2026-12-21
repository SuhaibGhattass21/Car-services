import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CODE_SENDER, type CodeSender } from '../identity/application/ports/code-sender.port'
import {
  CAPABILITIES,
  CAPABILITY_ISSUER,
  type CapabilityIssuer,
  type Capabilities,
} from '../identity/application/ports/capability.port'
import { AppointmentsController } from './presentation/controllers/appointments.controller'
import { CallCenterController } from './presentation/controllers/call-center.controller'
import { EmergencyController } from './presentation/controllers/emergency.controller'
import { FeeComponentsController } from './presentation/controllers/fee-components.controller'
import { FeeOffersController } from './presentation/controllers/fee-offers.controller'
import { JobCloseController } from './presentation/controllers/job-close.controller'
import { JobDocumentsController } from './presentation/controllers/job-documents.controller'
import { JobHoldOpenController } from './presentation/controllers/job-hold-open.controller'
import { JobHoldsController } from './presentation/controllers/job-holds.controller'
import { JobLinkedController } from './presentation/controllers/job-linked.controller'
import { JobReclassifyController } from './presentation/controllers/job-reclassify.controller'
import { JobReopenController } from './presentation/controllers/job-reopen.controller'
import { ServiceReportController } from './presentation/controllers/job-service-report.controller'
import { JobTerminateController } from './presentation/controllers/job-terminate.controller'
import { JobWorkOrdersController } from './presentation/controllers/job-work-orders.controller'
import { JobsController } from './presentation/controllers/jobs.controller'
import { MyJobsController } from './presentation/controllers/my-jobs.controller'
import { MyRequestsController } from './presentation/controllers/my-requests.controller'
import { RequestAppointmentController } from './presentation/controllers/request-appointment.controller'
import { RequestClassifyController } from './presentation/controllers/request-classify.controller'
import { RequestClassifyService } from './application/services/classify-request.service'
import { RequestClassifyRepository } from './infrastructure/persistence/request-classify.repository'
import { RequestConfirmController } from './presentation/controllers/request-confirm.controller'
import { RequestConfirmService } from './application/services/confirm-request.service'
import { RequestConfirmRepository } from './infrastructure/persistence/request-confirm.repository'
import { RequestConversionController } from './presentation/controllers/request-conversion.controller'
import { RequestConversionService } from './application/services/request-conversion.service'
import { RequestConversionRepository } from './infrastructure/persistence/request-conversion.repository'
import { OfferCreateController } from './presentation/controllers/offer-create.controller'
import { CreateOfferService } from './application/services/create-offer.service'
import { OfferCreateRepository } from './infrastructure/persistence/offer-create.repository'
import { PaymentProofController } from './presentation/controllers/payment-proof.controller'
import { PaymentProofService } from './application/services/payment-proof.service'
import { PaymentProofRepository } from './infrastructure/persistence/payment-proof.repository'
import { RequestStatusController } from './presentation/controllers/request-status.controller'
import { RequestStatusService } from './application/services/request-status.service'
import { RequestStatusRepository } from './infrastructure/persistence/request-status.repository'
import { RequestTriageController } from './presentation/controllers/request-triage.controller'
import { RequestTriageService } from './application/services/triage-request.service'
import { RequestTriageRepository } from './infrastructure/persistence/request-triage.repository'
import { VerifyContactController } from './presentation/controllers/verify-contact.controller'
import { VerifyContactService } from './application/services/verify-contact.service'
import { ContactVerifyRepository } from './infrastructure/persistence/contact-verify.repository'
import { TriagesController } from './presentation/controllers/triages.controller'
import { TriageService } from './application/services/triage.service'
import { TriageRepository } from './infrastructure/persistence/triage.repository'
import { WorkOrdersController } from './presentation/controllers/work-orders.controller'
import { WorkOrderReadService } from './application/services/work-order-read.service'
import { WorkOrderReadRepository } from './infrastructure/persistence/work-order-read.repository'
import { RequestDecideController } from './presentation/controllers/request-decide.controller'
import { RequestDecideService } from './application/services/decide-request.service'
import { RequestDecideRepository } from './infrastructure/persistence/request-decide.repository'
import { RequestItemListController } from './presentation/controllers/request-item-list.controller'
import { ItemsOfRequestService } from './application/services/items-of-request.service'
import { ItemsOfRequestRepository } from './infrastructure/persistence/items-of-request.repository'
import { RequestOfferController } from './presentation/controllers/request-offer.controller'
import { RequestOfferService } from './application/services/request-offer.service'
import { RequestOfferRepository } from './infrastructure/persistence/request-offer.repository'
import { RequestCancelController } from './presentation/controllers/request-cancel.controller'
import { RequestCancelService } from './application/services/cancel-request.service'
import { RequestCancelRepository } from './infrastructure/persistence/request-cancel.repository'
import { RequestAppointmentsController } from './presentation/controllers/request-appointments.controller'
import { RequestItemsController } from './presentation/controllers/request-items.controller'
import { RequestsController } from './presentation/controllers/requests.controller'
import { EmergencyService } from './application/services/emergency.service'
import { AppointmentService } from './application/services/appointment.service'
import { CallCenterService } from './application/services/call-center.service'
import { FeeComponentService } from './application/services/fee-component.service'
import { FeeOfferService } from './application/services/fee-offer.service'
import { JobHoldService } from './application/services/job-hold.service'
import { JobService } from './application/services/job.service'
import { JobCloseService } from './application/services/close-job.service'
import { JobDocumentService } from './application/services/job-document.service'
import { JobHoldOpenService } from './application/services/open-job-hold.service'
import { LinkedRequestService } from './application/services/linked-request.service'
import { ReclassifyService } from './application/services/reclassify-job.service'
import { JobReopenService } from './application/services/reopen-job.service'
import { ServiceReportService } from './application/services/service-report.service'
import { JobTerminateService } from './application/services/terminate-job.service'
import { WorkOrderService } from './application/services/work-order.service'
import { MyJobService } from './application/services/my-job.service'
import { MyRequestService } from './application/services/my-request.service'
import { RequestItemService } from './application/services/request-item.service'
import { RequestService } from './application/services/request.service'
import { RequestAppointmentService } from './application/services/request-appointment.service'
import { RequestAppointmentRecorder } from './application/services/record-request-appointment.service'
import { EmergencyRepository } from './infrastructure/persistence/emergency.repository'
import { AppointmentRepository } from './infrastructure/persistence/appointment.repository'
import { CallCenterRepository } from './infrastructure/persistence/call-center.repository'
import { FeeComponentRepository } from './infrastructure/persistence/fee-component.repository'
import { FeeOfferRepository } from './infrastructure/persistence/fee-offer.repository'
import { JobHoldRepository } from './infrastructure/persistence/job-hold.repository'
import { JobRepository } from './infrastructure/persistence/job.repository'
import { JobClosureRepository } from './infrastructure/persistence/job-closure.repository'
import { JobDocumentRepository } from './infrastructure/persistence/job-document.repository'
import { JobHoldOpenRepository } from './infrastructure/persistence/job-hold-open.repository'
import { LinkedRequestRepository } from './infrastructure/persistence/linked-request.repository'
import { ReclassifyRepository } from './infrastructure/persistence/reclassify.repository'
import { JobReopenRepository } from './infrastructure/persistence/job-reopen.repository'
import { ServiceReportRepository } from './infrastructure/persistence/service-report.repository'
import { JobTerminationRepository } from './infrastructure/persistence/job-termination.repository'
import { WorkOrderRepository } from './infrastructure/persistence/work-order.repository'
import { MyJobRepository } from './infrastructure/persistence/my-job.repository'
import { MyRequestRepository } from './infrastructure/persistence/my-request.repository'
import { RequestItemRepository } from './infrastructure/persistence/request-item.repository'
import { RequestRepository } from './infrastructure/persistence/request.repository'
import { RequestAppointmentRepository } from './infrastructure/persistence/request-appointment.repository'
import { RequestAppointmentRecorderRepository } from './infrastructure/persistence/request-appointment-recorder.repository'

/** Requests, appointments, fee offers, jobs, holds and work orders. Entities: see domain/entities. */
@Module({
  controllers: [
    AppointmentsController,
    CallCenterController,
    EmergencyController,
    FeeComponentsController,
    FeeOffersController,
    JobCloseController,
    JobDocumentsController,
    JobHoldOpenController,
    JobHoldsController,
    JobLinkedController,
    JobReclassifyController,
    JobReopenController,
    ServiceReportController,
    JobTerminateController,
    JobWorkOrdersController,
    JobsController,
    MyJobsController,
    MyRequestsController,
    RequestAppointmentController,
    RequestAppointmentsController,
    RequestCancelController,
    RequestOfferController,
    RequestItemListController,
    RequestDecideController,
    WorkOrdersController,
    TriagesController,
    VerifyContactController,
    RequestTriageController,
    RequestStatusController,
    PaymentProofController,
    OfferCreateController,
    RequestConversionController,
    RequestConfirmController,
    RequestClassifyController,
    RequestItemsController,
    RequestsController,
  ],
  providers: [
    {
      provide: EmergencyService,
      inject: [Connections, CODE_SENDER, CAPABILITIES, CAPABILITY_ISSUER],
      useFactory: (c: Connections, sender: CodeSender, caps: Capabilities, issuer: CapabilityIssuer) =>
        new EmergencyService(new EmergencyRepository(c.db, c.redis), sender, caps, issuer),
    },
    {
      provide: AppointmentService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new AppointmentService(new AppointmentRepository(c.db), a),
    },
    {
      provide: CallCenterService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CallCenterService(new CallCenterRepository(c.db), a),
    },
    {
      provide: FeeComponentService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new FeeComponentService(new FeeComponentRepository(c.db), a),
    },
    {
      provide: FeeOfferService,
      inject: [Connections, AUTHORIZER, CAPABILITIES],
      useFactory: (c: Connections, a: Authorizer, caps: Capabilities) =>
        new FeeOfferService(new FeeOfferRepository(c.db), a, caps),
    },
    {
      provide: JobHoldService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new JobHoldService(new JobHoldRepository(c.db), a),
    },
    {
      provide: JobService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new JobService(new JobRepository(c.db), a),
    },
    {
      provide: JobCloseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobCloseService(new JobClosureRepository(c.db), a),
    },
    {
      provide: JobDocumentService,
      inject: [Connections],
      useFactory: (c: Connections) => new JobDocumentService(new JobDocumentRepository(c.db)),
    },
    {
      provide: JobHoldOpenService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobHoldOpenService(new JobHoldOpenRepository(c.db), a),
    },
    {
      provide: LinkedRequestService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new LinkedRequestService(new LinkedRequestRepository(c.db), a),
    },
    {
      provide: ReclassifyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ReclassifyService(new ReclassifyRepository(c.db), a),
    },
    {
      provide: JobReopenService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobReopenService(new JobReopenRepository(c.db), a),
    },
    {
      provide: ServiceReportService,
      inject: [Connections],
      useFactory: (c: Connections) => new ServiceReportService(new ServiceReportRepository(c.db)),
    },
    {
      provide: JobTerminateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new JobTerminateService(new JobTerminationRepository(c.db), a),
    },
    {
      provide: WorkOrderService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new WorkOrderService(new WorkOrderRepository(c.db), a),
    },
    {
      provide: MyJobService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyJobService(new MyJobRepository(c.db)),
    },
    {
      provide: MyRequestService,
      inject: [Connections],
      useFactory: (c: Connections) => new MyRequestService(new MyRequestRepository(c.db)),
    },
    {
      provide: RequestItemService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestItemService(new RequestItemRepository(c.db), a),
    },
    {
      provide: RequestService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new RequestService(new RequestRepository(c.db), a),
    },
    {
      provide: RequestAppointmentService,
      inject: [Connections],
      useFactory: (c: Connections) =>
        new RequestAppointmentService(new RequestAppointmentRepository(c.db)),
    },
    {
      provide: RequestAppointmentRecorder,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestAppointmentRecorder(new RequestAppointmentRecorderRepository(c.db), a),
    },
    {
      provide: RequestCancelService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestCancelService(new RequestCancelRepository(c.db), a),
    },
    {
      provide: RequestClassifyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestClassifyService(new RequestClassifyRepository(c.db), a),
    },
    {
      provide: RequestConfirmService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestConfirmService(new RequestConfirmRepository(c.db), a),
    },
    {
      provide: RequestConversionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestConversionService(new RequestConversionRepository(c.db), a),
    },
    {
      provide: CreateOfferService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CreateOfferService(new OfferCreateRepository(c.db), a),
    },
    {
      provide: PaymentProofService,
      inject: [Connections, CAPABILITIES],
      useFactory: (c: Connections, caps: Capabilities) =>
        new PaymentProofService(new PaymentProofRepository(c.db), caps),
    },
    {
      provide: RequestStatusService,
      inject: [Connections, CAPABILITIES],
      useFactory: (c: Connections, caps: Capabilities) =>
        new RequestStatusService(new RequestStatusRepository(c.db), caps),
    },
    {
      provide: RequestTriageService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestTriageService(new RequestTriageRepository(c.db), a),
    },
    {
      provide: VerifyContactService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new VerifyContactService(new ContactVerifyRepository(c.db), a),
    },
    {
      provide: TriageService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new TriageService(new TriageRepository(c.db), a),
    },
    {
      provide: WorkOrderReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new WorkOrderReadService(new WorkOrderReadRepository(c.db), a),
    },
    {
      provide: RequestDecideService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new RequestDecideService(new RequestDecideRepository(c.db), a),
    },
    {
      provide: ItemsOfRequestService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ItemsOfRequestService(new ItemsOfRequestRepository(c.db), a),
    },
    {
      provide: RequestOfferService,
      inject: [Connections],
      useFactory: (c: Connections) => new RequestOfferService(new RequestOfferRepository(c.db)),
    },
  ],
})
export class JobsModule {}
