'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useResource } from '../lib/api';
import type { Inbox, Overview, TicketSummary } from '../lib/contracts';
import {
  Badge,
  Card,
  Empty,
  Feedback,
  Icon,
  Loading,
  PageHead,
  dateTime,
  human,
  segment,
} from './core';

export function TicketRows({
  tickets,
  compact = false,
}: {
  tickets: TicketSummary[];
  compact?: boolean;
}) {
  if (!tickets.length)
    return (
      <Empty
        title="No tickets found"
        detail="Try a different search or clear your filters."
      />
    );
  return (
    <>
      <div
        className="table-scroll ticket-table"
        tabIndex={0}
        role="region"
        aria-label="Ticket results"
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Ticket</th>
              <th scope="col">Status</th>
              {!compact && (
                <>
                  <th scope="col">Customer tier</th>
                  <th scope="col">Category</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Escalation</th>
                </>
              )}
              <th scope="col">Received</th>
            </tr>
          </thead>
          <tbody>
            {tickets.map((ticket) => (
              <tr key={ticket.id}>
                <td>
                  <Link
                    className="record-link"
                    href={'/tickets/' + segment(ticket.id)}
                  >
                    {ticket.subject}
                  </Link>
                  <span className="row-note mono">
                    #{ticket.id}
                    {ticket.orderId && ' · ' + ticket.orderId}
                  </span>
                </td>
                <td>
                  <Badge value={ticket.status} />
                </td>
                {!compact && (
                  <>
                    <td>{human(ticket.customerTier)}</td>
                    <td>{human(ticket.category, 'Untriaged')}</td>
                    <td>
                      <Badge value={ticket.priority ?? 'untriaged'} />
                    </td>
                    <td>
                      {ticket.escalate == null ? (
                        '—'
                      ) : ticket.escalate ? (
                        <Badge value="escalated">Escalate</Badge>
                      ) : (
                        'No'
                      )}
                    </td>
                  </>
                )}
                <td>{dateTime(ticket.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="mobile-ticket-list" aria-label="Ticket results">
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            <Link
              className="mobile-ticket"
              href={'/tickets/' + segment(ticket.id)}
            >
              <div className="inline-heading">
                <strong>{ticket.subject}</strong>
                <Badge value={ticket.status} />
              </div>
              <div className="row-note">
                <code>#{ticket.id}</code>
                {ticket.orderId && ' · ' + ticket.orderId}
              </div>
              {!compact && (
                <div className="ticket-tags">
                  <Badge value={ticket.category ?? 'untriaged'} />
                  {ticket.priority && <Badge value={ticket.priority} />}
                  {ticket.escalate && <Badge value="escalated">Escalate</Badge>}
                  <span>{human(ticket.customerTier)}</span>
                </div>
              )}
              <time className="row-note" dateTime={ticket.createdAt}>
                {dateTime(ticket.createdAt)}
              </time>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function Tickets() {
  const [filters, setFilters] = useState({
    q: '',
    category: '',
    priority: '',
    offset: 0,
  });
  const params = new URLSearchParams({
    limit: '15',
    offset: String(filters.offset),
  });
  if (filters.q) params.set('q', filters.q);
  if (filters.category) params.set('category', filters.category);
  if (filters.priority) params.set('priority', filters.priority);
  const inbox = useResource<Inbox>(
    '/api/v1/workspace/inbox?' + params.toString(),
  );
  const [available, setAvailable] = useState<Inbox['filters']>();
  const known = inbox.data?.filters ?? available;
  return (
    <>
      <PageHead
        title="Ticket inbox"
        description="Search support requests and review their latest triage."
      />
      <section className="card filter-card" aria-label="Ticket filters">
        <form
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            setAvailable(known);
            setFilters({
              q: String(form.get('q')).trim(),
              category: String(form.get('category')),
              priority: String(form.get('priority')),
              offset: 0,
            });
          }}
        >
          <label className="search-label">
            Search tickets
            <span className="input-icon">
              <Icon name="search" size={17} />
              <input
                name="q"
                type="search"
                maxLength={100}
                placeholder="Ticket ID, subject or order"
              />
            </span>
          </label>
          <label>
            Category
            <select name="category">
              <option value="">All categories</option>
              <option value="untriaged">Untriaged</option>
              {known?.categories
                .filter((item) => item !== 'untriaged')
                .map((value) => (
                  <option key={value} value={value}>
                    {human(value)}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority">
              <option value="">All priorities</option>
              <option value="untriaged">Untriaged</option>
              {known?.priorities
                .filter((item) => item !== 'untriaged')
                .map((value) => (
                  <option key={value} value={value}>
                    {human(value)}
                  </option>
                ))}
            </select>
          </label>
          <button type="submit" className="button primary">
            Apply filters
          </button>
          <button
            type="reset"
            className="button"
            onClick={() =>
              setFilters({ q: '', category: '', priority: '', offset: 0 })
            }
          >
            Clear
          </button>
        </form>
      </section>
      <Card
        title="Support tickets"
        icon="tickets"
        aside={
          inbox.data && (
            <span className="muted">
              {inbox.data.tickets.length} on this page
            </span>
          )
        }
      >
        <Feedback error={inbox.error} retry={inbox.reload} />
        {inbox.pending && !inbox.data && <Loading label="Loading tickets…" />}
        {inbox.data && (
          <>
            <TicketRows tickets={inbox.data.tickets} />
            <div className="pagination">
              <span className="muted">
                Page {Math.floor(filters.offset / 15) + 1}
              </span>
              <button
                className="button small"
                disabled={filters.offset === 0}
                onClick={() =>
                  setFilters({
                    ...filters,
                    offset: Math.max(0, filters.offset - 15),
                  })
                }
              >
                Previous
              </button>
              <button
                className="button small"
                disabled={!inbox.data.pagination.hasMore}
                onClick={() => {
                  setAvailable(known);
                  setFilters({ ...filters, offset: filters.offset + 15 });
                }}
              >
                Next
              </button>
            </div>
          </>
        )}
      </Card>
    </>
  );
}

export function Dashboard() {
  const overview = useResource<Overview>('/api/v1/workspace/overview');
  const data = overview.data;
  const latest = data?.evaluations.find((run) => run.completedAt);
  const passed = latest?.metrics?.qualityPassed;
  return (
    <>
      <PageHead
        title="Operations overview"
        description="Review the support queue, approval workload and evaluation activity."
      >
        <Link className="button primary" href="/tickets">
          <Icon name="tickets" size={17} />
          Open ticket inbox
        </Link>
      </PageHead>
      <Feedback error={overview.error} retry={overview.reload} />
      {overview.pending && <Loading label="Loading overview…" />}
      {data && (
        <>
          <div className="stats">
            {(
              [
                {
                  label: 'Support tickets',
                  value: data.tickets,
                  icon: 'tickets',
                  href: '/tickets',
                },
                {
                  label: 'Awaiting approval',
                  value: data.actions.pending,
                  icon: 'clock',
                  href: '/actions?status=approval_required',
                },
                {
                  label: 'Approved actions',
                  value: data.actions.approved,
                  icon: 'actions',
                  href: '/actions?status=approved',
                },
                {
                  label: 'Executed actions',
                  value: data.actions.executed,
                  icon: 'check',
                  href: '/actions?status=executed',
                },
              ] as const
            ).map((item) => (
              <Link className="stat" href={item.href} key={item.label}>
                <span className="stat-icon">
                  <Icon name={item.icon} size={19} />
                </span>
                <span>{item.label}</span>
                <strong>{item.value.toLocaleString('en-IN')}</strong>
                <Icon name="arrow" size={17} />
              </Link>
            ))}
          </div>
          <div className="dashboard-grid">
            <Card
              title="Recent tickets"
              icon="tickets"
              aside={
                <Link href="/tickets">
                  View inbox <Icon name="arrow" size={15} />
                </Link>
              }
            >
              <TicketRows tickets={data.recentTickets} compact />
            </Card>
            <Card title="Ticket categories" icon="overview">
              {data.categories.length ? (
                <ul className="distribution">
                  {data.categories.map(({ category, count }) => (
                    <li key={category ?? 'untriaged'}>
                      <div>
                        <span>{human(category, 'Untriaged')}</span>
                        <strong>{count}</strong>
                      </div>
                      <progress
                        aria-label={human(category, 'Untriaged')}
                        value={count}
                        max={data.tickets}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No category data yet" />
              )}
            </Card>
          </div>
          <Card
            title="Recent evaluations"
            icon="evaluation"
            aside={
              <Link href="/evaluations">
                View evaluations <Icon name="arrow" size={15} />
              </Link>
            }
          >
            {latest && typeof passed === 'number' && (
              <div className="card-body">
                <p>
                  <strong>
                    {passed} of {latest.totalCases} strict passes
                  </strong>
                  <span className="muted">
                    {' '}
                    · Latest finished run · {human(latest.dataset)} ·{' '}
                    {human(latest.mode)}
                  </span>
                </p>
              </div>
            )}
            {data.evaluations.length ? (
              <ul className="record-list">
                {data.evaluations.map((run) => (
                  <li key={run.id}>
                    <Link href={'/evaluations/' + segment(run.id)}>
                      {human(run.dataset)}
                    </Link>
                    <span className="muted">
                      {run.mode === 'live'
                        ? 'Live Gemini'
                        : human(run.provider)}
                    </span>
                    <Badge value={run.status}>
                      {run.status === 'succeeded'
                        ? 'Completed'
                        : human(run.status)}
                    </Badge>
                    <span className="muted">
                      {dateTime(run.completedAt ?? run.startedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty title="No evaluation runs yet" />
            )}
          </Card>
        </>
      )}
    </>
  );
}
