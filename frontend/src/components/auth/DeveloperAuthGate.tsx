import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Layers, Lock } from 'lucide-react';
import {
  apiClient,
  invalidateApiCache,
  setDevAuthToken,
  setUnauthorizedHandler,
} from '../../services/apiClient';
import { extractErrorMessage } from '../../utils/format';

interface DeveloperAuthGateProps {
  children: React.ReactNode;
}

export const DeveloperAuthGate: React.FC<DeveloperAuthGateProps> = ({ children }) => {
  const [checking, setChecking] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setUnauthorizedHandler(() => {
      if (!active) return;
      setAuthRequired(true);
      setAuthenticated(false);
    });

    apiClient
      .getAuthStatus()
      .then((res) => {
        if (!active) return;
        setAuthRequired(res.auth_required);
        setAuthenticated(res.authenticated);
      })
      .catch(() => {
        if (!active) return;
        // If auth check cannot reach backend, allow children to display normal network error banner
        setAuthRequired(false);
        setAuthenticated(true);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
      setUnauthorizedHandler(null);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) {
      setError('Please enter your password.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiClient.loginDeveloper(password);
      if (res.token) {
        setDevAuthToken(res.token);
      }
      invalidateApiCache();
      setAuthRequired(res.auth_required);
      setAuthenticated(true);
      setPassword('');
    } catch (err) {
      setError(extractErrorMessage(err, 'Incorrect password.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-surface flex items-center justify-center p-gutter-lg">
        <div className="flex items-center gap-gutter-sm text-body-md text-on-surface-variant">
          <Lock className="w-4 h-4 text-secondary animate-pulse" aria-hidden="true" />
          <span>Checking workspace access...</span>
        </div>
      </div>
    );
  }

  if (!authRequired || authenticated) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-gutter-md sm:p-gutter-xl">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-xl shadow-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <div className="flex items-center gap-gutter-md">
          <span className="w-10 h-10 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">BuildFlow</h1>
            <p className="text-body-sm text-on-surface-variant">
              Developer Workspace — Password Protected
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="px-gutter-md py-gutter-sm rounded border border-error/40 bg-error-container/50 text-on-error-container text-body-sm"
          >
            {error}
          </div>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="font-label text-label-sm text-on-surface-variant">
            Admin Password
          </span>
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full pl-gutter-md pr-10 py-gutter-sm rounded border border-outline-variant bg-surface text-body-md text-on-surface focus:border-secondary focus:outline-none"
            />
            <button
              type="button"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-on-surface-variant hover:text-on-surface p-1"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Eye className="w-4 h-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </label>

        <button
          type="submit"
          disabled={submitting}
          className="w-full inline-flex items-center justify-center gap-gutter-sm px-gutter-lg py-gutter-sm rounded bg-primary text-on-primary font-label text-label-md hover:bg-primary-container disabled:opacity-50"
        >
          <Lock className="w-4 h-4" aria-hidden="true" />
          <span>{submitting ? 'Unlocking...' : 'Unlock Workspace'}</span>
        </button>

        <p className="text-body-sm text-on-surface-variant text-center">
          Client share links (<code className="font-mono text-primary">/client/project/...</code>) work without a password.
        </p>
      </form>
    </div>
  );
};

