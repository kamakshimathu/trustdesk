'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, useOperation, useResource } from '../lib/api';
import { Brand, Feedback, Icon, Loading } from './core';

const navigation = [
  ['Overview', '/overview', 'overview'],
  ['Tickets', '/tickets', 'tickets'],
  ['Knowledge', '/knowledge', 'book'],
  ['Actions', '/actions', 'actions'],
  ['Evaluations', '/evaluations', 'evaluation'],
  ['Traces', '/traces', 'trace'],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const session = useResource<{ actorId: string }>('/api/v1/session');
  const operation = useOperation();
  const section = navigation.find(([, href]) => pathname.startsWith(href));
  useEffect(() => {
    const expired = () => {
      router.replace('/login');
      router.refresh();
    };
    window.addEventListener('trustdesk-session-expired', expired);
    return () =>
      window.removeEventListener('trustdesk-session-expired', expired);
  }, [router]);

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to main content
      </a>
      <header className="topbar">
        <button
          className="button icon-button menu-button"
          aria-label="Toggle navigation"
          aria-expanded={openAt === pathname}
          aria-controls="workspace-navigation"
          onClick={() => setOpenAt(openAt === pathname ? null : pathname)}
        >
          <Icon name="menu" />
        </button>
        <span className="top-section">
          <span>Workspace</span>
          <span aria-hidden="true">/</span>
          <strong>{section?.[0]}</strong>
        </span>
        <span className="demo">
          <span aria-hidden="true" />
          Demo workspace
        </span>
      </header>
      <aside
        id="workspace-navigation"
        className={'sidebar ' + (openAt === pathname ? 'sidebar-open' : '')}
      >
        <Link
          className="brand-link"
          href="/overview"
          onClick={() => setOpenAt(null)}
        >
          <Brand />
        </Link>
        <nav id="workspace-nav" aria-label="Workspace">
          {navigation.map(([label, href, icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={section?.[1] === href ? 'page' : undefined}
              onClick={() => setOpenAt(null)}
            >
              <Icon name={icon} size={18} />
              {label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot">
          {session.data && (
            <div className="actor">
              <span className="avatar">
                <Icon name="shield" size={17} />
              </span>
              <div>
                <strong>Signed in</strong>
                <small>{session.data.actorId}</small>
              </div>
            </div>
          )}
          <button
            className="sign-out"
            disabled={Boolean(operation.pending)}
            onClick={() =>
              void operation.run('Signing out', async () => {
                await api('/api/session', { method: 'DELETE' });
                router.replace('/login');
                router.refresh();
              })
            }
          >
            <Icon name="logout" size={17} />
            {operation.pending ?? 'Sign out'}
          </button>
        </div>
      </aside>
      <div className="shell-body">
        <main id="main" className="page" tabIndex={-1}>
          <Feedback
            error={operation.error ?? session.error}
            retry={session.error ? session.reload : undefined}
          />
          {session.data
            ? children
            : session.pending && <Loading label="Checking your session…" />}
        </main>
      </div>
    </div>
  );
}
