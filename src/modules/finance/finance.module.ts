import { Module } from '@nestjs/common'
import { Connections } from '../../platform/connections'
import { AUTHORIZER, type Authorizer } from '../../shared/authorizer'
import { ExpenseService } from './application/services/expense.service'
import { ExpenseRepository } from './infrastructure/persistence/expense.repository'
import { ExpensesController } from './presentation/controllers/expenses.controller'

/** Incurred costs and partner payables. */
@Module({
  controllers: [ExpensesController],
  providers: [
    {
      provide: ExpenseService,
      inject: [Connections, AUTHORIZER],
      useFactory: (c: Connections, a: Authorizer) => new ExpenseService(new ExpenseRepository(c.db), a),
    },
  ],
})
export class FinanceModule {}
