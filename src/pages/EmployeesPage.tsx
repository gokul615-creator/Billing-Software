import React, { useCallback, useEffect, useState } from 'react';
import { Edit2, Eye, EyeOff, KeyRound, Plus, Power, Shield, UserCheck, Users } from 'lucide-react';
import { AuthUserDTO, EmployeeDTO } from '@shared/types/api';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { EmptyState } from '../components/ui/EmptyState';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { useToast } from '../hooks/useToast';
import { unwrapApi } from '../lib/api';

interface EmployeesPageProps {
  currentUser: AuthUserDTO;
}

export const EmployeesPage: React.FC<EmployeesPageProps> = ({ currentUser }) => {
  const toast = useToast();
  const [users, setUsers] = useState<EmployeeDTO[]>([]);
  const [loading, setLoading] = useState(true);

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

  // Reset password modal
  const [resetUser, setResetUser] = useState<EmployeeDTO | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [savingReset, setSavingReset] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const list = await unwrapApi(window.api.employees.list());
      setUsers(list);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load user accounts');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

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
        window.api.employees.create({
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
        window.api.employees.update({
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

  const handleToggleActive = async (user: EmployeeDTO) => {
    try {
      await unwrapApi(
        window.api.employees.update({
          id: user.id,
          displayName: user.displayName,
          isActive: !user.isActive,
        }),
      );
      toast.success(user.isActive ? 'Account deactivated.' : 'Account activated.');
      await loadUsers();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to change account status');
    }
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
        window.api.employees.resetPassword({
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-olive-dark">Employees & User Access</h2>
          <p className="text-xs text-olive-muted">
            Create and manage staff login credentials. Employee accounts cannot apply discounts,
            edit Settings, or access backups.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Employee
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-olive-muted">Total Staff Accounts</p>
            <Users className="h-4 w-4 text-olive-primary" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-olive-dark">{employeeCount}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-olive-muted">Active Employees</p>
            <UserCheck className="h-4 w-4 text-olive-success" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-olive-success">{activeEmployees}</p>
        </Card>
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-olive-muted">Active Administrators</p>
            <Shield className="h-4 w-4 text-olive-primary" />
          </div>
          <p className="mt-1.5 text-2xl font-bold text-olive-dark">{adminCount}</p>
        </Card>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-olive-muted">Loading user accounts...</div>
        ) : users.length === 0 ? (
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title="No user accounts found"
            description="Add an employee account to allow staff to sign in and bill customers."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-olive-border bg-olive-pale text-xs uppercase text-olive-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">User</th>
                  <th className="px-4 py-3 font-semibold">Username</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Last Sign In</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-olive-border">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-olive-pale/40">
                    <td className="px-4 py-3 font-medium text-olive-ink">
                      {u.displayName}
                      {u.id === currentUser.id && (
                        <span className="ml-2 rounded bg-olive-light px-1.5 py-0.5 text-[10px] font-semibold text-olive-deep">
                          You
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-olive-muted">{u.username}</td>
                    <td className="px-4 py-3">
                      <Badge tone={u.role === 'ADMIN' ? 'olive' : 'slate'}>{u.role}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={u.isActive ? 'green' : 'red'}>
                        {u.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-olive-muted">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('en-IN') : 'Never'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button variant="ghost" size="sm" onClick={() => openEditModal(u)} title="Edit">
                          <Edit2 className="h-3.5 w-3.5" />
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setResetUser(u);
                            setResetPassword('');
                            setResetConfirm('');
                            setShowResetPassword(false);
                          }}
                          title="Reset Password"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset Password
                        </Button>
                        {u.id !== currentUser.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleToggleActive(u)}
                            title={u.isActive ? 'Deactivate' : 'Activate'}
                          >
                            <Power className="h-3.5 w-3.5" />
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
        title="Add Employee Account"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateEmployee} className="space-y-4">
          <div className="rounded-[8px] border border-olive-border bg-olive-pale px-3 py-2 text-xs text-olive-dark">
            New accounts are assigned the <strong>EMPLOYEE</strong> role (billing, products,
            customers, purchases, stock view, and reports view; no discounts, settings, or backups).
          </div>
          <Input
            label="Username *"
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
            <label className="block text-xs font-medium text-olive-ink">Initial Password *</label>
            <div className="relative">
              <input
                type={showNewPassword ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-[8px] border border-olive-border bg-white py-2 pl-3 pr-10 text-sm text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-primary/20"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((p) => !p)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-olive-muted hover:bg-olive-pale"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-olive-border pt-3">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingCreate}>
              Create Employee
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit User Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={`Edit Account: ${editingUser?.username ?? ''}`}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleUpdateUser} className="space-y-4">
          <Input
            label="Display Name *"
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            autoFocus
          />
          <label className="flex items-center gap-2 text-sm text-olive-ink">
            <input
              type="checkbox"
              checked={editActive}
              onChange={(e) => setEditActive(e.target.checked)}
              disabled={editingUser?.id === currentUser.id}
              className="h-4 w-4 rounded border-olive-border accent-olive-primary"
            />
            <span>Account Active</span>
          </label>
          <div className="flex justify-end gap-2 border-t border-olive-border pt-3">
            <Button type="button" variant="secondary" onClick={() => setEditingUser(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingEdit}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetUser)}
        onClose={() => setResetUser(null)}
        title={`Reset Password: ${resetUser?.displayName ?? ''}`}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-olive-ink">New Password *</label>
            <div className="relative">
              <input
                type={showResetPassword ? 'text' : 'password'}
                placeholder="At least 6 characters"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                autoFocus
                className="w-full rounded-[8px] border border-olive-border bg-white py-2 pl-3 pr-10 text-sm text-olive-ink focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-primary/20"
              />
              <button
                type="button"
                onClick={() => setShowResetPassword((p) => !p)}
                aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-olive-muted hover:bg-olive-pale"
              >
                {showResetPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <Input
            label="Confirm New Password *"
            type={showResetPassword ? 'text' : 'password'}
            value={resetConfirm}
            onChange={(e) => setResetConfirm(e.target.value)}
          />
          <div className="flex justify-end gap-2 border-t border-olive-border pt-3">
            <Button type="button" variant="secondary" onClick={() => setResetUser(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingReset}>
              Reset Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
