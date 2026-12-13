import {
  paymentCreateSchema,
  paymentListFilterSchema,
  paymentVoidSchema,
} from '../../shared/schemas';
import { paymentService } from '../services/payment.service';
import { registerProtectedIpc } from './utils';

export function registerFinanceIpcHandlers(): void {
  registerProtectedIpc('payments:list', 'payments.view', paymentListFilterSchema, (filter) =>
    paymentService.list(filter, { redactSupplier: true, customerOnly: true }),
  );
  registerProtectedIpc('payments:create', 'payments.create', paymentCreateSchema, (input, user) =>
    paymentService.create(
      input,
      { id: user.id, name: user.displayName },
      { disallowSupplier: true, redactSupplier: true },
    ),
  );
  registerProtectedIpc('payments:voidPayment', 'payments.void', paymentVoidSchema, (input) =>
    paymentService.voidPayment(input, { redactSupplier: true }),
  );
}
