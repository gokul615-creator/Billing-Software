import { z } from 'zod';
import {
  idSchema,
  invoiceCancelSchema,
  invoiceCreateSchema,
  invoiceListFilterSchema,
  purchaseCancelSchema,
  purchaseCreateSchema,
  purchaseListFilterSchema,
  stockAdjustmentSchema,
} from '../../shared/schemas';
import { inventoryService } from '../services/inventory.service';
import { invoiceService } from '../services/invoice.service';
import { pdfService } from '../services/pdf.service';
import { purchaseService } from '../services/purchase.service';
import { registerProtectedIpc } from './utils';

const movementFilterSchema = z
  .object({
    productId: idSchema.optional(),
    limit: z.number().int().positive().max(1000).optional(),
  })
  .optional();

export function registerTransactionIpcHandlers(): void {
  // Inventory
  registerProtectedIpc('inventory:adjustStock', 'stock.adjust', stockAdjustmentSchema, (input) =>
    inventoryService.adjustStock(input),
  );
  registerProtectedIpc('inventory:listMovements', 'stock.view', movementFilterSchema, (filter) =>
    inventoryService.listMovements(filter),
  );

  // Sales Invoices
  registerProtectedIpc('invoices:list', 'billing.view', invoiceListFilterSchema, (filter) =>
    invoiceService.list(filter),
  );
  registerProtectedIpc('invoices:getById', 'billing.view', idSchema, (id) =>
    invoiceService.getById(id),
  );
  registerProtectedIpc('invoices:save', 'billing.create', invoiceCreateSchema, (input, user) =>
    invoiceService.save(input, { id: user.id, name: user.displayName, role: user.role }),
  );
  registerProtectedIpc('invoices:cancel', 'billing.update', invoiceCancelSchema, (input, user) =>
    invoiceService.cancel(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc('invoices:deleteDraft', 'billing.update', idSchema, (id) =>
    invoiceService.deleteDraft(id),
  );
  registerProtectedIpc('invoices:exportPdf', 'billing.view', idSchema, (id) =>
    pdfService.exportInvoicePdf(id),
  );
  registerProtectedIpc('invoices:print', 'billing.view', idSchema, (id) =>
    pdfService.printInvoice(id),
  );

  // Purchases (supplier details always redacted at IPC boundary)
  registerProtectedIpc('purchases:list', 'purchases.view', purchaseListFilterSchema, (filter) =>
    purchaseService.list(filter, { redactSupplier: true }),
  );
  registerProtectedIpc('purchases:getById', 'purchases.view', idSchema, (id) =>
    purchaseService.getById(id, { redactSupplier: true }),
  );
  registerProtectedIpc(
    'purchases:save',
    'purchases.create',
    purchaseCreateSchema,
    (input, user) =>
      purchaseService.save(
        { ...input, supplierId: undefined },
        { id: user.id, name: user.displayName },
        { redactSupplier: true },
      ),
  );
  registerProtectedIpc(
    'purchases:cancel',
    'purchases.update',
    purchaseCancelSchema,
    (input, user) =>
      purchaseService.cancel(
        input,
        { id: user.id, name: user.displayName },
        { redactSupplier: true },
      ),
  );
  registerProtectedIpc('purchases:deleteDraft', 'purchases.update', idSchema, (id) =>
    purchaseService.deleteDraft(id),
  );
}
