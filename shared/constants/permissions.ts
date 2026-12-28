export type UserRole = 'ADMIN' | 'EMPLOYEE';

export type Permission =
  | 'dashboard.view'
  | 'products.view'
  | 'products.create'
  | 'products.update'
  | 'products.bulkPriceUpdate'
  | 'products.delete'
  | 'categories.view'
  | 'categories.manage'
  | 'customers.view'
  | 'customers.create'
  | 'customers.update'
  | 'customers.delete'
  | 'billing.view'
  | 'billing.create'
  | 'billing.update'
  | 'billing.applyDiscount'
  | 'purchases.view'
  | 'purchases.create'
  | 'purchases.update'
  | 'stock.view'
  | 'stock.adjust'
  | 'payments.view'
  | 'payments.create'
  | 'payments.void'
  | 'reports.view'
  | 'profit.view'
  | 'settings.manage'
  | 'backup.create'
  | 'backup.restore'
  | 'employees.manage'
  | 'suppliers.view'
  | 'suppliers.manage';

const ADMIN_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  'dashboard.view',
  'products.view',
  'products.create',
  'products.update',
  'products.bulkPriceUpdate',
  'products.delete',
  'categories.view',
  'categories.manage',
  'customers.view',
  'customers.create',
  'customers.update',
  'customers.delete',
  'billing.view',
  'billing.create',
  'billing.update',
  'billing.applyDiscount',
  'purchases.view',
  'purchases.create',
  'purchases.update',
  'stock.view',
  'stock.adjust',
  'payments.view',
  'payments.create',
  'payments.void',
  'reports.view',
  'profit.view',
  'settings.manage',
  'backup.create',
  'backup.restore',
  'employees.manage',
  // suppliers.view and suppliers.manage are intentionally omitted (hidden & disabled)
]);

const EMPLOYEE_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  'dashboard.view',
  'products.view',
  'products.create',
  'products.update',
  'categories.view',
  'customers.view',
  'customers.create',
  'customers.update',
  'billing.view',
  'billing.create',
  'billing.update',
  'purchases.view',
  'purchases.create',
  'purchases.update',
  'stock.view',
  'payments.view',
  'payments.create',
  'reports.view',
  // Explicitly excluded:
  // billing.applyDiscount, products.delete, customers.delete, categories.manage,
  // stock.adjust, payments.void, profit.view, settings.manage, backup.create,
  // backup.restore, employees.manage, suppliers.view, suppliers.manage
]);

export const ROLE_PERMISSION_MAP: Record<UserRole, ReadonlySet<Permission>> = {
  ADMIN: ADMIN_PERMISSIONS,
  EMPLOYEE: EMPLOYEE_PERMISSIONS,
};

export function hasPermission(role: UserRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return ROLE_PERMISSION_MAP[role]?.has(permission) ?? false;
}

export function getPermissionsForRole(role: UserRole): Permission[] {
  return Array.from(ROLE_PERMISSION_MAP[role] ?? []);
}
