import {
  authLoginSchema,
  authSetupAdminSchema,
  employeeCreateSchema,
  employeeResetPasswordSchema,
  employeeUpdateSchema,
} from '../../shared/schemas';
import { authService } from '../security/auth.service';
import { registerProtectedIpc, registerValidatedIpc } from './utils';

export function registerAuthIpcHandlers(): void {
  // Public session status & auth endpoints (no unauthenticated admin escalation allowed)
  registerValidatedIpc('auth:getStatus', null, () => authService.getStatus());
  registerValidatedIpc('auth:setupInitialAdmin', authSetupAdminSchema, (input) =>
    authService.setupInitialAdmin(input),
  );
  registerValidatedIpc('auth:login', authLoginSchema, (input) => authService.login(input));
  registerValidatedIpc('auth:logout', null, () => authService.logout());

  // Admin-only employee management endpoints
  registerProtectedIpc('employees:list', 'employees.manage', null, () => authService.listUsers());
  registerProtectedIpc('employees:create', 'employees.manage', employeeCreateSchema, (input) =>
    authService.createEmployee(input),
  );
  registerProtectedIpc(
    'employees:update',
    'employees.manage',
    employeeUpdateSchema,
    (input, actor) =>
      authService.updateEmployee({
        id: input.id,
        displayName: input.displayName,
        isActive: input.isActive,
        actingUserId: actor.id,
      }),
  );
  registerProtectedIpc(
    'employees:resetPassword',
    'employees.manage',
    employeeResetPasswordSchema,
    (input) => authService.resetEmployeePassword(input),
  );
}
