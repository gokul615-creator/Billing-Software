import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { AuthUserDTO } from '@shared/types/api';
import { GarudaLogo } from '../components/common/GarudaLogo';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { apiClient } from '../lib/api';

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
        ? await apiClient.auth.setupInitialAdmin({
            username: trimmedUsername,
            displayName: displayName.trim(),
            password,
          })
        : await apiClient.auth.login({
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
    <div className="grid min-h-screen grid-cols-1 bg-olive-bg lg:grid-cols-12">
      {/* Left Brand Panel */}
      <div className="hidden flex-col justify-between bg-olive-sidebar p-10 text-white lg:col-span-5 lg:flex xl:p-12">
        <div>
          <GarudaLogo
            logoDataUrl={logoDataUrl}
            size="lg"
            theme="dark"
            subtitle="Wholesale Billing & Stock Management"
          />

          <div className="mt-12 space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[12px] font-medium text-white/90">
              <span className="h-2 w-2 rounded-full bg-olive-brass" />
              Wholesale Business Edition
            </div>
            <h2 className="text-[28px] font-bold leading-snug tracking-[-0.01em] text-white">
              Fast billing, stock control, and GST invoicing built for wholesale counters.
            </h2>
            <p className="max-w-md text-[14px] leading-relaxed text-white/75">
              Disposable products, packaging materials, and baking supplies managed reliably in one
              offline desktop workspace.
            </p>
          </div>
        </div>

        <div className="space-y-4 border-t border-white/10 pt-6">
          <ul className="space-y-2.5 text-[13px] text-white/85">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0 text-olive-brass" />
              <span>Intra-state CGST/SGST &amp; Inter-state IGST with clean A4 PDF output</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0 text-olive-brass" />
              <span>Real-time batch stock updates across billing and purchases</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 strokeWidth={1.75} className="h-[18px] w-[18px] shrink-0 text-olive-brass" />
              <span>100% local SQLite database with encrypted account sessions</span>
            </li>
          </ul>
          <p className="text-[12px] text-white/55">
            Offline Desktop Application • Your business records stay strictly on this PC.
          </p>
        </div>
      </div>

      {/* Right Authentication Form Panel */}
      <div className="flex flex-col items-center justify-center p-6 sm:p-10 lg:col-span-7">
        <div className="w-full max-w-[440px] space-y-6">
          <div className="flex justify-center lg:hidden">
            <GarudaLogo
              logoDataUrl={logoDataUrl}
              size="md"
              subtitle="Wholesale Billing & Stock Management"
            />
          </div>

          <Card className="p-6 sm:p-8">
            <div className="mb-6 border-b border-olive-border pb-4">
              <div className="flex items-center gap-2.5 text-olive-ink">
                <span className="flex h-9 w-9 items-center justify-center rounded-[8px] bg-olive-pale text-olive-primary">
                  {needsInitialAdminSetup ? (
                    <ShieldCheck strokeWidth={1.75} className="h-[18px] w-[18px]" />
                  ) : (
                    <Lock strokeWidth={1.75} className="h-[18px] w-[18px]" />
                  )}
                </span>
                <div>
                  <h1 className="text-[20px] font-bold leading-tight text-olive-ink">
                    {needsInitialAdminSetup ? 'Initial Administrator Setup' : 'Sign In'}
                  </h1>
                  <p className="mt-0.5 text-[12px] text-olive-muted">
                    {needsInitialAdminSetup
                      ? 'Create the primary Administrator account before first use.'
                      : 'Enter your assigned credentials to access GARUDA PACKS.'}
                  </p>
                </div>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-[8px] border border-[#EFC6C2] bg-[#FBEEEC] px-3 py-2.5 text-[13px] font-medium text-olive-danger"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {needsInitialAdminSetup && (
                <Input
                  label="Administrator Name"
                  required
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
                  label="Username"
                  required
                  placeholder="Enter username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoFocus={!needsInitialAdminSetup}
                  disabled={submitting}
                  className="pl-10"
                />
                <UserIcon
                  strokeWidth={1.75}
                  className="pointer-events-none absolute left-3 top-[33px] h-[18px] w-[18px] text-olive-muted"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="login-password-input"
                  className="block text-[12px] font-semibold text-olive-ink"
                >
                  Password
                  <span className="ml-0.5 text-olive-danger">*</span>
                </label>
                <div className="relative">
                  <Lock
                    strokeWidth={1.75}
                    className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-olive-muted"
                  />
                  <input
                    id="login-password-input"
                    type={showPassword ? 'text' : 'password'}
                    placeholder={
                      needsInitialAdminSetup ? 'At least 6 characters' : 'Enter password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={needsInitialAdminSetup ? 'new-password' : 'current-password'}
                    disabled={submitting}
                    className="h-10 w-full rounded-[8px] border border-olive-border bg-white pl-10 pr-10 text-[14px] text-olive-ink placeholder:text-olive-muted/70 transition-colors focus:border-olive-primary focus:outline-none focus:ring-2 focus:ring-olive-light disabled:cursor-not-allowed disabled:bg-olive-pale disabled:text-olive-muted"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-[6px] p-1.5 text-olive-muted transition-colors hover:bg-olive-pale hover:text-olive-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-olive-primary"
                  >
                    {showPassword ? (
                      <EyeOff strokeWidth={1.75} className="h-[18px] w-[18px]" />
                    ) : (
                      <Eye strokeWidth={1.75} className="h-[18px] w-[18px]" />
                    )}
                  </button>
                </div>
              </div>

              {needsInitialAdminSetup && (
                <Input
                  label="Confirm Password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Re-enter password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  disabled={submitting}
                />
              )}

              <Button type="submit" loading={submitting} className="w-full">
                {needsInitialAdminSetup ? 'Create Administrator Account' : 'Sign In'}
              </Button>
            </form>

            {!needsInitialAdminSetup && (
              <p className="mt-5 border-t border-olive-border pt-4 text-center text-[12px] text-olive-muted">
                Employee accounts are created and managed only by the Administrator.
              </p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
