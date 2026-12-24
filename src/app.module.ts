import { Module } from '@nestjs/common'
import { PlatformModule } from './platform/platform.module'
import { RuntimeModule } from './runtime.module'
import { HealthModule } from './modules/health/health.module'
import { WorkflowModule } from './modules/workflow/workflow.module'
import { EvidenceModule } from './modules/evidence/evidence.module'
import { CatalogModule } from './modules/catalog/catalog.module'
import { CustomersModule } from './modules/customers/customers.module'
import { JobsModule } from './modules/jobs/jobs.module'
import { DispatchModule } from './modules/dispatch/dispatch.module'
import { CustodyModule } from './modules/custody/custody.module'
import { WorkshopModule } from './modules/workshop/workshop.module'
import { QuotesModule } from './modules/quotes/quotes.module'
import { ProcurementModule } from './modules/procurement/procurement.module'
import { QualityModule } from './modules/quality/quality.module'
import { FinanceModule } from './modules/finance/finance.module'
import { PaymentsModule } from './modules/payments/payments.module'
import { IdentityModule } from './modules/identity/identity.module'

/** Composition root: the global modules first, then one module per feature area. */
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
    FinanceModule,
    PaymentsModule,
    DispatchModule,
    CustodyModule,
    WorkshopModule,
    QuotesModule,
    ProcurementModule,
    QualityModule,
    IdentityModule,
  ],
})
export class AppModule {}
