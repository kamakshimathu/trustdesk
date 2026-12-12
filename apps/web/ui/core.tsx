import Link from 'next/link';
import type { ReactNode } from 'react';

const paths = {
  shield: 'M12 22s7-3 7-9V5l-7-3-7 3v8c0 6 7 9 7 9z M9 12l2 2 4-4',
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  tickets:
    'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M3 13h5l2 3h4l2-3h5',
  book: 'M12 6c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v15z',
  actions:
    'M9 11l3 3 7-7 M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10',
  evaluation: 'M4 19h16 M7 15v-4 M12 15V5 M17 15V8',
  trace: 'M4 4v16 M4 8h7l2-3 3 8 3-4h2 M4 18h17',
  search: 'M20 20l-4-4 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0z',
  arrow: 'M4 12h15 M13 6l6 6-6 6',
  back: 'M20 12H5 M11 6l-6 6 6 6',
  logout: 'M10 7V4H4v16h6v-3 M9 12h12 M17 8l4 4-4 4',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  spark: 'M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z',
  alert: 'M12 3l10 17H2L12 3z M12 9v4 M12 16h.01',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 7v5l3 2',
  check: 'M4 12l5 5L20 6',
  close: 'M6 6l12 12 M18 6L6 18',
  message: 'M4 4h16v13H9l-5 4V4z M8 8h8 M8 12h6',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4V7z M3 7l9 4 9-4 M12 11v10',
} as const;

export function Icon({
  name,
  size = 20,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <Icon name="shield" size={22} />
      </span>
      <span>
        TrustDesk<small>Support Operations</small>
      </span>
    </div>
  );
}
const names: Record<string, string> = {
  approval_required: 'Approval required',
  eval_case: 'Evaluation trace',
  draft_reply: 'Draft reply',
  partially_completed: 'Partially completed',
  untriaged: 'Untriaged',
  mock: 'Local mock',
  gemini: 'Live Gemini',
  damaged_item_historical_return:
    'Damaged item within its historical return window',
  escalate_to_human: 'Refer to a specialist',
  live: 'Live Gemini',
  official: 'Official Airtribe',
  synthetic: 'Synthetic',
  regression: 'Independent regression',
  approval_gated: 'Approval-gated',
  recommendation_only: 'Recommendation only',
};

export function human(
  value: string | null | undefined,
  fallback = 'Unavailable',
) {
  if (!value) return fallback;
  return (
    names[value] ??
    value.replace(/_/g, ' ').replace(/^./, (initial) => initial.toUpperCase())
  );
}
export function dateTime(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return (
    new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(date) + ' IST'
  );
}
export function preciseTime(value: string | null | undefined) {
  if (!value) return 'N/A';
  return (
    new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(value)) + ' IST'
  );
}
export function calendar(value: string | null | undefined) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(value + 'T00:00:00Z'));
}
const tones: Record<string, string> = {
  approved: 'success',
  executed: 'success',
  succeeded: 'success',
  eligible: 'success',
  verified: 'success',
  pass: 'success',
  generated: 'success',
  refused: 'danger',
  urgent: 'danger',
  failed: 'danger',
  rejected: 'danger',
  fail: 'danger',
  error: 'danger',
  ineligible: 'danger',
  quarantined: 'danger',
  approval_required: 'warning',
  high: 'warning',
  review: 'warning',
  escalated: 'warning',
  partially_completed: 'warning',
  running: 'accent',
  open: 'accent',
  live: 'accent',
};
export function Badge({
  value,
  children,
}: {
  value?: string | null;
  children?: ReactNode;
}) {
  return (
    <span className={'badge ' + (value ? (tones[value] ?? '') : '')}>
      {children ?? human(value)}
    </span>
  );
}
export function PageHead({
  title,
  description,
  children,
  back,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
  back?: { label: string; href: string };
}) {
  return (
    <header className="page-head">
      <div className="page-heading">
        {back && (
          <Link className="back-link" href={back.href}>
            <Icon name="back" size={16} />
            {back.label}
          </Link>
        )}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="head-controls">{children}</div>}
    </header>
  );
}
export function Card({
  title,
  icon,
  aside,
  id,
  children,
}: {
  title: string;
  icon?: keyof typeof paths;
  aside?: ReactNode;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section className="card" id={id} tabIndex={id ? -1 : undefined}>
      <header className="card-head">
        <h2>
          {icon && <Icon name={icon} size={18} />}
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  );
}
export function Empty({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="empty">
      <Icon name="tickets" size={25} />
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
    </div>
  );
}
export function Loading({ label = 'Loading workspace…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      {label}
    </div>
  );
}
export function Feedback({
  error,
  notice,
  retry,
}: {
  error?: Error;
  notice?: string;
  retry?: () => void;
}) {
  if (error)
    return (
      <div className="feedback error" role="alert">
        <Icon name="alert" size={17} />
        <span>{error.message}</span>
        {retry && (
          <button type="button" className="button small" onClick={retry}>
            Retry
          </button>
        )}
      </div>
    );
  return notice ? (
    <div className="feedback notice" role="status">
      <Icon name="check" size={17} />
      {notice}
    </div>
  ) : null;
}
export function Facts({
  values,
}: {
  values: { label: string; value: ReactNode }[];
}) {
  return (
    <dl className="facts">
      {values.map(({ label, value }) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
export const segment = encodeURIComponent;
