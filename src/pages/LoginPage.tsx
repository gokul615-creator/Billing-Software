import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { AuthUserDTO } from '@shared/types/api';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';

interface LoginPageProps {
  needsInitialAdminSetup: boolean;
  logoDataUrl?: string;
  onAuthenticated: (user: AuthUserDTO) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({
  needsInitialAdminSetup,
  logoDataUrl,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setError('Please enter your username.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    if (needsInitialAdminSetup) {
      if (displayName.trim().length < 2) {
        setError('Please enter an administrator display name (at least 2 characters).');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const res = needsInitialAdminSetup
        ? await window.api.auth.setupInitialAdmin({
            username: trimmedUsername,
            displayName: displayName.trim(),
            password,
          })
        : await window.api.auth.login({
            username: trimmedUsername,
            password,
          });

      if (!res.ok) {
        setError(res.error.message || 'Authentication failed.');
        return;
      }

      setPassword('');
      setConfirmPassword('');
      onAuthenticated(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-olive-bg px-4 py-8">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 rounded-[14px] border border-olive-border bg-white px-5 py-3 shadow-sm">
            <GarudaLogo
              logoDataUrl={logoDataUrl}
              size="lg"
              subtitle="Wholesale Billing & Stock Management"
            />
          </div>
        </div>

        <Card className="p-6">
          <div className="mb-5 border-b border-olive-border pb-4">
            <div className="flex items-center gap-2 text-olive-dark">
              {needsInitialAdminSetup ? (
                <ShieldCheck className="h-5 w-5 text-olive-primary" />
              ) : (
                <Lock className="h-5 w-5 text-olive-primary" />
              )}
              <h1 className="text-lg font-bold">
                {needsInitialAdminSetup ? 'Initial Administrator Setup' : 'Sign In'}
              </h1>
            </div>
            <p className="mt-1 text-xs text-olive-muted">
              {needsInitialAdminSetup
                ? 'Create the primary Administrator account to secure GARUDA PACKS before first use.'
                : 'Enter your assigned username and password to access GARUDA PACKS.'}
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-[8px] border border-olive-error/30 bg-[#FBEEEC] px-3 py-2.5 text-xs font-medium text-olive-error"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsInitialAdminSetup && (
              <Input
                label="Administrator Name *"
                placeholder="e.g., Business Owner"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                autoComplete="name"
                autoFocus
                disabled={submitting}
              />
            )}

            <div className="relative">
              <Input
                label="Username *"
                placeholder="Enter username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus={!needsInitialAdminSetup}
                disabled={submitting}
                className="pl-9"
              />
              <UserIcon className="pointer-events-none absolute left-3 top-[31px] h-4 w-4 text-olive-muted" />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="login-password-input"
                className="block text-xs font-medium text-olive-ink"
              >
                Password *
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-olive-muted" />
                <input
                  id="login-password-input"
                  type={showPassword ? 'text' : 'password'}
                  placeholder={needsInitialAdminSetup ? 'At least 6 characters' : 'Enter password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={needsInitialAdminSetup ? 'new-password' : 'current-password'}
                  disabled={submitting}
                  className="w-full rounded-[8px] border border-olive-border bg-white py-2 pl-9 pr-10 text-sm text-olive-ink placeholder:text-olive-muted/70 focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-primary/20 disabled:bg-olive-pale"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  title={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-olive-muted hover:bg-olive-pale hover:text-olive-dark"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {needsInitialAdminSetup && (
              <Input
                label="Confirm Password *"
                type={showPassword ? 'text' : 'password'}
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                disabled={submitting}
              />
            )}

            <Button type="submit" loading={submitting} className="w-full py-2.5">
              {needsInitialAdminSetup ? 'Create Administrator Account' : 'Sign In to GARUDA PACKS'}
            </Button>
          </form>

          {!needsInitialAdminSetup && (
            <p className="mt-4 border-t border-olive-border pt-3 text-center text-[11px] text-olive-muted">
              Employee accounts are created and managed by the GARUDA PACKS Administrator.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
};
