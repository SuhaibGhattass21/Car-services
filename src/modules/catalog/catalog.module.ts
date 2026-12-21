import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { CAPABILITIES, type Capabilities } from '../identity/application/ports/capability.port'
import { CatalogController } from './presentation/controllers/catalog.controller'
import { ReferenceController } from './presentation/controllers/reference.controller'
import { AnswersController } from './presentation/controllers/answers.controller'
import { BundleItemsController } from './presentation/controllers/bundle-items.controller'
import { EligibilitiesController } from './presentation/controllers/eligibilities.controller'
import { EmergencyFormController } from './presentation/controllers/emergency-form.controller'
import { FormsController } from './presentation/controllers/forms.controller'
import { LookupAdminController } from './presentation/controllers/lookup-admin.controller'
import { OfferingsController } from './presentation/controllers/offerings.controller'
import { PoliciesController } from './presentation/controllers/policies.controller'
import { QuestionAdminController } from './presentation/controllers/question-admin.controller'
import { ServiceAdminController } from './presentation/controllers/service-admin.controller'
import { SubmissionsController } from './presentation/controllers/submissions.controller'
import { TemplatesController } from './presentation/controllers/templates.controller'
import { ListLookups } from './application/services/list-lookups.service'
import { OfferingService } from './application/services/offering.service'
import { EmergencyFormService } from './application/services/emergency-form.service'
import { AnswerService } from './application/services/answer.service'
import { BundleItemService } from './application/services/bundle-item.service'
import { EligibilityService } from './application/services/eligibility.service'
import { FormService } from './application/services/form.service'
import { LookupAdminService } from './application/services/lookup-admin.service'
import { PolicyService } from './application/services/policy.service'
import { QuestionAdminService } from './application/services/question-admin.service'
import { ServiceAdminService } from './application/services/service-admin.service'
import { SubmissionService } from './application/services/submission.service'
import { TemplateService } from './application/services/template.service'
import { DirectoryRepository } from './infrastructure/persistence/directory.repository'
import { OfferingRepository } from './infrastructure/persistence/offering.repository'
import { EmergencyFormRepository } from './infrastructure/persistence/emergency-form.repository'
import { AnswerRepository } from './infrastructure/persistence/answer.repository'
import { BundleItemRepository } from './infrastructure/persistence/bundle-item.repository'
import { EligibilityRepository } from './infrastructure/persistence/eligibility.repository'
import { FormRepository } from './infrastructure/persistence/form.repository'
import { LookupRepository } from './infrastructure/persistence/lookup.repository'
import { PolicyRepository } from './infrastructure/persistence/policy.repository'
import { QuestionRepository } from './infrastructure/persistence/question.repository'
import { ServiceRepository } from './infrastructure/persistence/service.repository'
import { SubmissionRepository } from './infrastructure/persistence/submission.repository'
import { TemplateRepository } from './infrastructure/persistence/template.repository'

/** Reference lookups, the service catalog, templates, policies and forms. Entities: see domain/entities. */
@Module({
  controllers: [
    CatalogController,
    ReferenceController,
    AnswersController,
    BundleItemsController,
    EligibilitiesController,
    EmergencyFormController,
    FormsController,
    LookupAdminController,
    OfferingsController,
    PoliciesController,
    QuestionAdminController,
    ServiceAdminController,
    SubmissionsController,
    TemplatesController,
  ],
  providers: [
    {
      provide: ListLookups,
      inject: [Connections],
      useFactory: (c: Connections) => new ListLookups(new DirectoryRepository(c.db)),
    },
    {
      provide: OfferingService,
      inject: [Connections],
      useFactory: (c: Connections) => new OfferingService(new OfferingRepository(c.db)),
    },
    {
      provide: EmergencyFormService,
      inject: [Connections, CAPABILITIES],
      useFactory: (c: Connections, caps: Capabilities) =>
        new EmergencyFormService(new EmergencyFormRepository(c.db), caps),
    },
    {
      provide: AnswerService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new AnswerService(new AnswerRepository(c.db), a),
    },
    {
      provide: BundleItemService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new BundleItemService(new BundleItemRepository(c.db), a),
    },
    {
      provide: EligibilityService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new EligibilityService(new EligibilityRepository(c.db), a),
    },
    {
      provide: FormService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new FormService(new FormRepository(c.db), a),
    },
    {
      provide: LookupAdminService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new LookupAdminService(new LookupRepository(c.db), a),
    },
    {
      provide: PolicyService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new PolicyService(new PolicyRepository(c.db), a),
    },
    {
      provide: QuestionAdminService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new QuestionAdminService(new QuestionRepository(c.db), a),
    },
    {
      provide: ServiceAdminService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new ServiceAdminService(new ServiceRepository(c.db), a),
    },
    {
      provide: SubmissionService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new SubmissionService(new SubmissionRepository(c.db), a),
    },
    {
      provide: TemplateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new TemplateService(new TemplateRepository(c.db), a),
    },
  ],
})
export class CatalogModule {}
