'use client';

import { useState, type FormEvent } from 'react';

export function SessionCheck() {
  const [status, setStatus] = useState('');
  const [pending, setPending] = useState(false);

  async function checkSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const token = new FormData(form).get('token');
    form.reset();
    setPending(true);
    setStatus('Checking access…');
    try {
      const response = await fetch('/api/v1/session', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (response.status === 401) {
        setStatus('The API did not accept this token.');
      } else if (response.ok) {
        const { actorId } = await response.json();
        setStatus(`API access verified for ${actorId}.`);
      } else {
        setStatus('The API could not verify access.');
      }
    } catch {
      setStatus('The API could not verify access.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={checkSession}>
      <label htmlFor="demo-token">Demo API token</label>
      <input
        id="demo-token"
        name="token"
        type="password"
        autoComplete="off"
        required
        minLength={32}
        maxLength={128}
      />
      <button type="submit" disabled={pending}>
        Verify API access
      </button>
      <output aria-live="polite">{status}</output>
    </form>
  );
}
