import {
  expenseCreateSchema,
  expenseListFilterSchema,
  expenseVoidSchema,
  paymentCreateSchema,
  paymentListFilterSchema,
  paymentVoidSchema,
} from '../../shared/schemas';
import { expenseService } from '../services/expense.service';
import { paymentService } from '../services/payment.service';
import { registerValidatedIpc } from './utils';

export function registerFinanceIpcHandlers(): void {
  // Payments
  registerValidatedIpc('payments:list', paymentListFilterSchema, (filter) =>
    paymentService.list(filter),
  );
  registerValidatedIpc('payments:create', paymentCreateSchema, (input) =>
    paymentService.create(input),
  );
  registerValidatedIpc('payments:voidPayment', paymentVoidSchema, (input) =>
    paymentService.voidPayment(input),
  );

  // Expenses
  registerValidatedIpc('expenses:list', expenseListFilterSchema, (filter) =>
    expenseService.list(filter),
  );
  registerValidatedIpc('expenses:create', expenseCreateSchema, (input) =>
    expenseService.create(input),
  );
  registerValidatedIpc('expenses:voidExpense', expenseVoidSchema, (input) =>
    expenseService.voidExpense(input),
  );
}
