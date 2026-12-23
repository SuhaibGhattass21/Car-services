import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { AdjustmentService } from './application/services/adjustment.service'
import { AdjustmentRepository } from './infrastructure/persistence/adjustment.repository'
import { AdjustmentsController } from './presentation/controllers/adjustments.controller'
import { CashBatchService } from './application/services/cash-batch.service'
import { CashBatchRepository } from './infrastructure/persistence/cash-batch.repository'
import { CashBatchesController } from './presentation/controllers/cash-batches.controller'
import { InvoiceLineService } from './application/services/invoice-line.service'
import { InvoiceLineRepository } from './infrastructure/persistence/invoice-line.repository'
import { InvoiceLinesController } from './presentation/controllers/invoice-lines.controller'
import { InvoiceService } from './application/services/invoice.service'
import { InvoiceRepository } from './infrastructure/persistence/invoice.repository'
import { JobInvoicesController } from './presentation/controllers/job-invoices.controller'
import { InvoicesController } from './presentation/controllers/invoices.controller'
import { AllocationService } from './application/services/allocation.service'
import { AllocationRepository } from './infrastructure/persistence/allocation.repository'
import { AllocationsController } from './presentation/controllers/allocations.controller'
import { PaymentCreateService } from './application/services/payment-create.service'
import { PaymentReadService } from './application/services/payment-read.service'
import { PaymentSettleService } from './application/services/payment-settle.service'
import { PaymentCreateRepository } from './infrastructure/persistence/payment-create.repository'
import { PaymentReadRepository } from './infrastructure/persistence/payment-read.repository'
import { PaymentSettleRepository } from './infrastructure/persistence/payment-settle.repository'
import { PaymentSettleController } from './presentation/controllers/payment-settle.controller'
import { PaymentsController } from './presentation/controllers/payments.controller'

/** Customer payments: reported, verified by Finance and allocated to charges. Entities: see domain/entities. */
@Module({
  controllers: [
    PaymentsController,
    PaymentSettleController,
    AdjustmentsController,
    AllocationsController,
    CashBatchesController,
    InvoiceLinesController,
    InvoicesController,
    JobInvoicesController,
  ],
  providers: [
    {
      provide: InvoiceService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new InvoiceService(new InvoiceRepository(c.db), a),
    },
    {
      provide: InvoiceLineService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new InvoiceLineService(new InvoiceLineRepository(c.db), a),
    },
    {
      provide: CashBatchService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new CashBatchService(new CashBatchRepository(c.db), a),
    },
    {
      provide: AllocationService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new AllocationService(new AllocationRepository(c.db), a),
    },
    {
      provide: AdjustmentService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new AdjustmentService(new AdjustmentRepository(c.db), a),
    },
    {
      provide: PaymentReadService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PaymentReadService(new PaymentReadRepository(c.db), a),
    },
    {
      provide: PaymentCreateService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PaymentCreateService(new PaymentCreateRepository(c.db), a),
    },
    {
      provide: PaymentSettleService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new PaymentSettleService(new PaymentSettleRepository(c.db), a),
    },
  ],
})
export class PaymentsModule {}
