import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { sessionCookie } from '../../lib/session';
import { Shell } from '../../ui/shell';

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  if (!(await cookies()).has(sessionCookie)) redirect('/login');
  return <Shell>{children}</Shell>;
}
