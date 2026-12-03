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
import { registerValidatedIpc } from './utils';

const movementFilterSchema = z
  .object({
    productId: idSchema.optional(),
    limit: z.number().int().positive().max(1000).optional(),
  })
  .optional();

export function registerTransactionIpcHandlers(): void {
  // Inventory
  registerValidatedIpc('inventory:adjustStock', stockAdjustmentSchema, (input) =>
    inventoryService.adjustStock(input),
  );
  registerValidatedIpc('inventory:listMovements', movementFilterSchema, (filter) =>
    inventoryService.listMovements(filter),
  );

  // Sales Invoices
  registerValidatedIpc('invoices:list', invoiceListFilterSchema, (filter) =>
    invoiceService.list(filter),
  );
  registerValidatedIpc('invoices:getById', idSchema, (id) => invoiceService.getById(id));
  registerValidatedIpc('invoices:save', invoiceCreateSchema, (input) => invoiceService.save(input));
  registerValidatedIpc('invoices:cancel', invoiceCancelSchema, (input) =>
    invoiceService.cancel(input),
  );
  registerValidatedIpc('invoices:deleteDraft', idSchema, (id) => invoiceService.deleteDraft(id));
  registerValidatedIpc('invoices:exportPdf', idSchema, (id) => pdfService.exportInvoicePdf(id));
  registerValidatedIpc('invoices:print', idSchema, (id) => pdfService.printInvoice(id));

  // Purchases
  registerValidatedIpc('purchases:list', purchaseListFilterSchema, (filter) =>
    purchaseService.list(filter),
  );
  registerValidatedIpc('purchases:getById', idSchema, (id) => purchaseService.getById(id));
  registerValidatedIpc('purchases:save', purchaseCreateSchema, (input) =>
    purchaseService.save(input),
  );
  registerValidatedIpc('purchases:cancel', purchaseCancelSchema, (input) =>
    purchaseService.cancel(input),
  );
  registerValidatedIpc('purchases:deleteDraft', idSchema, (id) => purchaseService.deleteDraft(id));
}
