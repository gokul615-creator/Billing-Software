import { z } from 'zod';
import {
  bulkPriceImportApplySchema,
  bulkPriceRupeeChangeSchema,
  businessSettingsUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  customerCreateSchema,
  customerListFilterSchema,
  customerUpdateSchema,
  exportHeldBackCsvSchema,
  idSchema,
  productCreateSchema,
  productImportApplySchema,
  productListFilterSchema,
  productUpdateSchema,
  supplierCreateSchema,
  supplierUpdateSchema,
} from '../../shared/schemas';
import { categoryService } from '../services/category.service';
import { customerService } from '../services/customer.service';
import { priceImportService } from '../services/price-import.service';
import { productImportService } from '../services/product-import.service';
import { productService } from '../services/product.service';
import { settingsService } from '../services/settings.service';
import { AppServiceError, registerProtectedIpc } from './utils';

const toggleActiveSchema = z.object({
  id: idSchema,
  isActive: z.boolean(),
});

const optionalSearchSchema = z.string().trim().optional();

export function registerMasterIpcHandlers(): void {
  // Settings: read permitted for billing context; update strictly Admin only
  registerProtectedIpc('settings:get', 'billing.view', null, () => settingsService.get());
  registerProtectedIpc('settings:update', 'settings.manage', businessSettingsUpdateSchema, (input) =>
    settingsService.update(input),
  );

  // Categories
  registerProtectedIpc('categories:list', 'categories.view', null, () => categoryService.list());
  registerProtectedIpc('categories:create', 'categories.manage', categoryCreateSchema, (input) =>
    categoryService.create(input),
  );
  registerProtectedIpc('categories:update', 'categories.manage', categoryUpdateSchema, (input) =>
    categoryService.update(input),
  );
  registerProtectedIpc('categories:delete', 'categories.manage', idSchema, (id) =>
    categoryService.delete(id),
  );

  // Products
  registerProtectedIpc('products:list', 'products.view', productListFilterSchema, (filter) =>
    productService.list(filter),
  );
  registerProtectedIpc('products:getById', 'products.view', idSchema, (id) =>
    productService.getById(id),
  );
  registerProtectedIpc('products:create', 'products.create', productCreateSchema, (input, user) =>
    productService.create(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc('products:update', 'products.update', productUpdateSchema, (input, user) =>
    productService.update(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc(
    'products:toggleActive',
    'products.delete',
    toggleActiveSchema,
    ({ id, isActive }) => productService.toggleActive(id, isActive),
  );
  registerProtectedIpc('products:delete', 'products.delete', idSchema, (id) =>
    productService.delete(id),
  );
  registerProtectedIpc(
    'products:previewBulkImport',
    'products.bulkPriceUpdate',
    z.string().trim().optional(),
    (filePath) => priceImportService.previewBulkImport(filePath),
  );
  registerProtectedIpc(
    'products:applyBulkImport',
    'products.bulkPriceUpdate',
    bulkPriceImportApplySchema,
    (input, user) =>
      priceImportService.applyBulkImport(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc(
    'products:applyRupeePriceChange',
    'products.bulkPriceUpdate',
    bulkPriceRupeeChangeSchema,
    (input, user) =>
      productService.applyRupeePriceChange(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc(
    'products:downloadImportTemplate',
    'products.bulkPriceUpdate',
    z.enum(['csv', 'xlsx']).optional().default('csv'),
    (format) => productImportService.downloadImportTemplate(format),
  );
  registerProtectedIpc(
    'products:previewProductImport',
    'products.bulkPriceUpdate',
    z.string().trim().optional(),
    (filePath) => productImportService.previewProductImport(filePath),
  );
  registerProtectedIpc(
    'products:applyProductImport',
    'products.bulkPriceUpdate',
    productImportApplySchema,
    (input, user) =>
      productImportService.applyProductImport(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc(
    'products:exportHeldBackCsv',
    'products.bulkPriceUpdate',
    exportHeldBackCsvSchema,
    (input) => productImportService.exportHeldBackCsv(input),
  );

  // Customers
  registerProtectedIpc('customers:list', 'customers.view', customerListFilterSchema, (filter) =>
    customerService.list(filter),
  );
  registerProtectedIpc('customers:getById', 'customers.view', idSchema, (id) =>
    customerService.getById(id),
  );
  registerProtectedIpc('customers:create', 'customers.create', customerCreateSchema, (input, user) =>
    customerService.create(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc('customers:update', 'customers.update', customerUpdateSchema, (input, user) =>
    customerService.update(input, { id: user.id, name: user.displayName }),
  );
  registerProtectedIpc(
    'customers:toggleActive',
    'customers.delete',
    toggleActiveSchema,
    ({ id, isActive }) => customerService.toggleActive(id, isActive),
  );
  registerProtectedIpc('customers:delete', 'customers.delete', idSchema, (id) =>
    customerService.delete(id),
  );
  registerProtectedIpc('customers:ensureWalkInRetail', 'customers.create', null, (_, user) =>
    customerService.ensureWalkInRetail({ id: user.id, name: user.displayName }),
  );

  // Suppliers: explicitly blocked across all roles to protect private supplier details
  const supplierBlocked = async (): Promise<never> => {
    throw new AppServiceError('FORBIDDEN', 'Supplier information is private and disabled.');
  };
  registerProtectedIpc('suppliers:list', 'suppliers.view', optionalSearchSchema, supplierBlocked);
  registerProtectedIpc('suppliers:getById', 'suppliers.view', idSchema, supplierBlocked);
  registerProtectedIpc('suppliers:create', 'suppliers.manage', supplierCreateSchema, supplierBlocked);
  registerProtectedIpc('suppliers:update', 'suppliers.manage', supplierUpdateSchema, supplierBlocked);
  registerProtectedIpc(
    'suppliers:toggleActive',
    'suppliers.manage',
    toggleActiveSchema,
    supplierBlocked,
  );
  registerProtectedIpc('suppliers:delete', 'suppliers.manage', idSchema, supplierBlocked);
}
