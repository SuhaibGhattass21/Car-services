import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { ExpenseService } from './application/services/expense.service'
import { ExpenseRepository } from './infrastructure/persistence/expense.repository'
import { SettlementService } from './application/services/settlement.service'
import { SettlementRepository } from './infrastructure/persistence/settlement.repository'
import { SettlementsController } from './presentation/controllers/settlements.controller'
import { ExpensesController } from './presentation/controllers/expenses.controller'

/** Incurred costs and partner payables. */
@Module({
  controllers: [ExpensesController, SettlementsController],
  providers: [
    {
      provide: SettlementService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) =>
        new SettlementService(new SettlementRepository(c.db), a),
    },
    {
      provide: ExpenseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new ExpenseService(new ExpenseRepository(c.db), a),
    },
  ],
})
export class FinanceModule {}
