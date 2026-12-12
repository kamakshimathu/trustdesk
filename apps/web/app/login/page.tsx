'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useOperation } from '../../lib/api';
import { Brand, Feedback, Icon } from '../../ui/core';

export default function Login() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const operation = useOperation();
  return (
    <main className="login">
      <div className="login-card">
        <Brand />
        <h1>Sign in to TrustDesk</h1>
        <p>
          Enter your configured demo access token to open the support workspace.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const input = token.trim();
            setToken('');
            void operation.run('Signing in…', async () => {
              await api('/api/session', {
                method: 'POST',
                body: { token: input },
              });
              router.replace('/overview');
              router.refresh();
            });
          }}
        >
          <label htmlFor="demo-token">Demo access token</label>
          <input
            id="demo-token"
            type="password"
            autoComplete="current-password"
            maxLength={128}
            required
            value={token}
            onChange={(event) => setToken(event.target.value)}
          />
          <Feedback error={operation.error} />
          <button
            className="button primary"
            type="submit"
            disabled={Boolean(operation.pending)}
          >
            {operation.pending ?? 'Sign in'}
            <Icon name="arrow" size={17} />
          </button>
        </form>
      </div>
    </main>
  );
}
