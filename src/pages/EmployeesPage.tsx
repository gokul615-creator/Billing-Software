import React, { useCallback, useEffect, useState } from 'react';
import {
  Edit2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Power,
  Shield,
  UserCheck,
  Users,
} from 'lucide-react';
import { AuthUserDTO, EmployeeDTO } from '@shared/types/api';
import { Badge, StatusBadge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { Input } from '../components/ui/Input';
import { LoadingState } from '../components/ui/LoadingState';
import { Modal } from '../components/ui/Modal';
import { PageHeader } from '../components/ui/PageHeader';
import { useToast } from '../hooks/useToast';
import { apiClient, formatDateDDMMYYYY, unwrapApi } from '../lib/api';

interface EmployeesPageProps {
  currentUser: AuthUserDTO;
}

export const EmployeesPage: React.FC<EmployeesPageProps> = ({ currentUser }) => {
  const toast = useToast();
  const [users, setUsers] = useState<EmployeeDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit modal
  const [editingUser, setEditingUser] = useState<EmployeeDTO | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editActive, setEditActive] = useState(true);
  const [savingEdit, setSavingEdit] = useState(false);

  // Safe confirmation before activating/deactivating
  const [toggleTarget, setToggleTarget] = useState<EmployeeDTO | null>(null);

  // Reset password modal
  const [resetUser, setResetUser] = useState<EmployeeDTO | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [savingReset, setSavingReset] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const list = await unwrapApi(apiClient.employees.list());
      setUsers(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load user accounts';
      setLoadError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openCreateModal = () => {
    setNewUsername('');
    setNewDisplayName('');
    setNewPassword('');
    setShowNewPassword(false);
    setCreateOpen(true);
  };

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCreate) return;

    if (newUsername.trim().length < 3) {
      toast.error('Username must be at least 3 characters.');
      return;
    }
    if (newPassword.length < 6) {
      toast.error('Initial password must be at least 6 characters.');
      return;
    }

    setSavingCreate(true);
    try {
      await unwrapApi(
        apiClient.employees.create({
          username: newUsername.trim(),
          displayName: newDisplayName.trim(),
          password: newPassword,
        }),
      );
      toast.success('Employee account created.');
      setCreateOpen(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setShowNewPassword(false);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create employee account');
    } finally {
      setSavingCreate(false);
    }
  };

  const openEditModal = (user: EmployeeDTO) => {
    setEditingUser(user);
    setEditDisplayName(user.displayName);
    setEditActive(user.isActive);
  };

  const handleUpdateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || savingEdit) return;

    setSavingEdit(true);
    try {
      await unwrapApi(
        apiClient.employees.update({
          id: editingUser.id,
          displayName: editDisplayName.trim() || editingUser.username,
          isActive: editActive,
        }),
      );
      toast.success('Account updated.');
      setEditingUser(null);
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update account');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!toggleTarget) return;
    await unwrapApi(
      apiClient.employees.update({
        id: toggleTarget.id,
        displayName: toggleTarget.displayName,
        isActive: !toggleTarget.isActive,
      }),
    );
    toast.success(
      toggleTarget.isActive
        ? `${toggleTarget.displayName} deactivated and signed out.`
        : `${toggleTarget.displayName} activated.`,
    );
    setToggleTarget(null);
    await loadUsers();
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser || savingReset) return;

    if (resetPassword.length < 6) {
      toast.error('New password must be at least 6 characters.');
      return;
    }
    if (resetPassword !== resetConfirm) {
      toast.error('Passwords do not match.');
      return;
    }

    setSavingReset(true);
    try {
      await unwrapApi(
        apiClient.employees.resetPassword({
          id: resetUser.id,
          newPassword: resetPassword,
        }),
      );
      toast.success(`Password reset for ${resetUser.displayName}. Active sessions cleared.`);
      setResetUser(null);
      setResetPassword('');
      setResetConfirm('');
      setShowResetPassword(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setSavingReset(false);
    }
  };

  const employeeCount = users.filter((u) => u.role === 'EMPLOYEE').length;
  const activeEmployees = users.filter((u) => u.role === 'EMPLOYEE' && u.isActive).length;
  const adminCount = users.filter((u) => u.role === 'ADMIN' && u.isActive).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Employees"
        subtitle="Manage counter staff accounts. Employees cannot apply discounts, edit Settings, or restore backups."
        actions={
          <Button
            icon={<Plus strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            onClick={openCreateModal}
          >
            Add Employee
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Total Staff Accounts
            </p>
            <Users strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />
          </div>
          <p className="mt-2 text-[24px] font-bold leading-none tabular-nums text-olive-dark">
            {employeeCount}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Active Employees
            </p>
            <UserCheck strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-success" />
          </div>
          <p className="mt-2 text-[24px] font-bold leading-none tabular-nums text-olive-success">
            {activeEmployees}
          </p>
        </div>

        <div className="rounded-[12px] border border-olive-border bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-olive-muted">
              Active Administrators
            </p>
            <Shield strokeWidth={1.75} className="h-[18px] w-[18px] text-olive-primary" />
          </div>
          <p className="mt-2 text-[24px] font-bold leading-none tabular-nums text-olive-dark">
            {adminCount}
          </p>
        </div>
      </div>

      <Card>
        {loading ? (
          <LoadingState label="Loading user accounts..." />
        ) : loadError ? (
          <div className="p-4">
            <ErrorState message={loadError} onRetry={() => void loadUsers()} />
          </div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={<Users strokeWidth={1.75} className="h-[18px] w-[18px]" />}
            title="No user accounts found"
            description="Create an employee account to allow counter staff to sign in and create bills."
            action={<Button onClick={openCreateModal}>Add Employee</Button>}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table text-[13px]">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Username</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Last Sign In</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-olive-ink">{u.displayName}</span>
                        {u.id === currentUser.id && <Badge tone="olive">You</Badge>}
                      </div>
                    </td>
                    <td className="font-mono text-[12px] text-olive-muted">{u.username}</td>
                    <td>
                      <Badge tone={u.role === 'ADMIN' ? 'olive' : 'slate'}>{u.role}</Badge>
                    </td>
                    <td>
                      <StatusBadge status={u.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    </td>
                    <td className="whitespace-nowrap text-[12px] tabular-nums text-olive-muted">
                      {u.lastLoginAt
                        ? `${formatDateDDMMYYYY(u.lastLoginAt)} ${u.lastLoginAt.slice(11, 16)}`
                        : 'Never'}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<Edit2 strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                          onClick={() => openEditModal(u)}
                          title={`Edit ${u.displayName}`}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          icon={<KeyRound strokeWidth={1.75} className="h-[18px] w-[18px]" />}
                          onClick={() => {
                            setResetUser(u);
                            setResetPassword('');
                            setResetConfirm('');
                            setShowResetPassword(false);
                          }}
                          title="Reset Password"
                        >
                          Reset Password
                        </Button>
                        {u.id !== currentUser.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            icon={
                              <Power
                                strokeWidth={1.75}
                                className={`h-[18px] w-[18px] ${
                                  u.isActive ? 'text-olive-danger' : 'text-olive-success'
                                }`}
                              />
                            }
                            onClick={() => setToggleTarget(u)}
                            title={u.isActive ? 'Deactivate Account' : 'Activate Account'}
                          >
                            {u.isActive ? 'Deactivate' : 'Activate'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create Employee Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        hasUnsavedChanges={Boolean(newUsername || newDisplayName || newPassword)}
        title="Add Employee Account"
        subtitle="Staff accounts receive billing, customer, product, purchase, stock view, and report view access."
        maxWidthClass="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" form="create-employee-form" loading={savingCreate}>
              Create Employee
            </Button>
          </>
        }
      >
        <form id="create-employee-form" onSubmit={handleCreateEmployee} className="space-y-4">
          <div className="rounded-[8px] border border-olive-border bg-olive-pale px-3 py-2.5 text-[12px] text-olive-dark">
            Assigned Role: <strong>EMPLOYEE</strong> (discounts, Settings, and Backups are
            disabled).
          </div>
          <Input
            label="Username"
            required
            placeholder="e.g., billing_staff1"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            autoFocus
          />
          <Input
            label="Display Name"
            placeholder="e.g., Karthik"
            value={newDisplayName}
            onChange={(e) => setNewDisplayName(e.target.value)}
          />
          <div className="space-y-1">
            <label className="block text-[12px] font-semibold text-olive-ink">
              Initial Password<span className="ml-0.5 text-olive-danger">*</span>
            </label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-olive-border bg-white pl-3 pr-10 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((p) => !p)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-olive-muted hover:bg-olive-pale"
              >
                {showNewPassword ? (
                  <EyeOff strokeWidth={1.75} className="h-[18px] w-[18px]" />
                ) : (
                  <Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />
                )}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        hasUnsavedChanges={Boolean(
          editingUser &&
            (editDisplayName !== editingUser.displayName || editActive !== editingUser.isActive),
        )}
        title={`Edit Account — ${editingUser?.username ?? ''}`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" form="edit-employee-form" loading={savingEdit}>
              Save Changes
            </Button>
          </>
        }
      >
        <form id="edit-employee-form" onSubmit={handleUpdateUser} className="space-y-4">
          <Input
            label="Display Name"
            required
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            autoFocus
          />
          <label className="flex items-center gap-2 text-[14px] text-olive-ink">
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
              disabled={editingUser?.id === currentUser.id}
              className="h-4 w-4 rounded border-olive-border accent-olive-primary"
            />
            <span>Account Active</span>
          </label>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        hasUnsavedChanges={Boolean(resetPassword || resetConfirm)}
        title={`Reset Password — ${resetUser?.displayName ?? ''}`}
        maxWidthClass="max-w-sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetUser(null)}>
              Cancel
            </Button>
            <Button type="submit" form="reset-password-form" loading={savingReset}>
              Reset Password
            </Button>
          </>
        }
      >
        <form id="reset-password-form" onSubmit={handleResetPassword} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-[12px] font-semibold text-olive-ink">
              New Password<span className="ml-0.5 text-olive-danger">*</span>
            </label>
            <div className="relative">
              <input
                type={showResetPassword ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                autoFocus
                className="h-10 w-full rounded-[8px] border border-olive-border bg-white pl-3 pr-10 text-[14px] text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light"
              />
              <button
                type="button"
                onClick={() => setShowResetPassword((p) => !p)}
                aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-olive-muted hover:bg-olive-pale"
              >
                {showResetPassword ? (
                  <EyeOff strokeWidth={1.75} className="h-[18px] w-[18px]" />
                ) : (
                  <Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />
                )}
              </button>
            </div>
          </div>
          <Input
            label="Confirm New Password"
            required
            type={showResetPassword ? 'text' : 'password'}
            value={resetConfirm}
            onChange={(e) => setResetConfirm(e.target.value)}
          />
        </form>
      </Modal>

      {/* Safe Confirmation Before Activating / Deactivating */}
      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleConfirmToggleActive}
        title={toggleTarget?.isActive ? 'Deactivate Employee Account?' : 'Activate Employee Account?'}
        message={
          toggleTarget?.isActive
            ? `Deactivating "${toggleTarget.displayName}" (${toggleTarget.username}) immediately ends their active session and blocks sign-in until reactivated.`
            : `Reactivate "${toggleTarget?.displayName}" (${toggleTarget?.username}) so they can sign in again?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate Account' : 'Activate Account'}
        variant={toggleTarget?.isActive ? 'danger' : 'primary'}
      />
    </div>
  );
};
