import { z } from 'zod';
import {
  businessSettingsUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  customerCreateSchema,
  customerUpdateSchema,
  idSchema,
  productCreateSchema,
  productListFilterSchema,
  productUpdateSchema,
  supplierCreateSchema,
  supplierUpdateSchema,
} from '../../shared/schemas';
import { categoryService } from '../services/category.service';
import { customerService } from '../services/customer.service';
import { productService } from '../services/product.service';
import { settingsService } from '../services/settings.service';
import { supplierService } from '../services/supplier.service';
import { registerValidatedIpc } from './utils';

const toggleActiveSchema = z.object({
  id: idSchema,
  isActive: z.boolean(),
});

const optionalSearchSchema = z.string().trim().optional();

export function registerMasterIpcHandlers(): void {
  // Settings
  registerValidatedIpc('settings:get', null, () => settingsService.get());
  registerValidatedIpc('settings:update', businessSettingsUpdateSchema, (input) =>
    settingsService.update(input),
  );

  // Categories
  registerValidatedIpc('categories:list', null, () => categoryService.list());
  registerValidatedIpc('categories:create', categoryCreateSchema, (input) =>
    categoryService.create(input),
  );
  registerValidatedIpc('categories:update', categoryUpdateSchema, (input) =>
    categoryService.update(input),
  );

  // Products
  registerValidatedIpc('products:list', productListFilterSchema, (filter) =>
    productService.list(filter),
  );
  registerValidatedIpc('products:getById', idSchema, (id) => productService.getById(id));
  registerValidatedIpc('products:create', productCreateSchema, (input) =>
    productService.create(input),
  );
  registerValidatedIpc('products:update', productUpdateSchema, (input) =>
    productService.update(input),
  );
  registerValidatedIpc('products:toggleActive', toggleActiveSchema, ({ id, isActive }) =>
    productService.toggleActive(id, isActive),
  );

  // Customers
  registerValidatedIpc('customers:list', optionalSearchSchema, (search) =>
    customerService.list(search),
  );
  registerValidatedIpc('customers:getById', idSchema, (id) => customerService.getById(id));
  registerValidatedIpc('customers:create', customerCreateSchema, (input) =>
    customerService.create(input),
  );
  registerValidatedIpc('customers:update', customerUpdateSchema, (input) =>
    customerService.update(input),
  );
  registerValidatedIpc('customers:toggleActive', toggleActiveSchema, ({ id, isActive }) =>
    customerService.toggleActive(id, isActive),
  );

  // Suppliers
  registerValidatedIpc('suppliers:list', optionalSearchSchema, (search) =>
    supplierService.list(search),
  );
  registerValidatedIpc('suppliers:getById', idSchema, (id) => supplierService.getById(id));
  registerValidatedIpc('suppliers:create', supplierCreateSchema, (input) =>
    supplierService.create(input),
  );
  registerValidatedIpc('suppliers:update', supplierUpdateSchema, (input) =>
    supplierService.update(input),
  );
  registerValidatedIpc('suppliers:toggleActive', toggleActiveSchema, ({ id, isActive }) =>
    supplierService.toggleActive(id, isActive),
  );
}
