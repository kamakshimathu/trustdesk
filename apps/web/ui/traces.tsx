'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useResource } from '../lib/api';
import type { Recommendation, RunSummary, Trace } from '../lib/contracts';
import {
  Badge,
  Card,
  Empty,
  Facts,
  Feedback,
  Loading,
  PageHead,
  dateTime,
  preciseTime,
  human,
  segment,
} from './core';
import { PolicyButton } from './knowledge';

export function TraceRows({
  runs,
  includeTicket = true,
}: {
  runs: RunSummary[];
  includeTicket?: boolean;
}) {
  return runs.length ? (
    <div
      className="table-scroll"
      role="region"
      aria-label="Agent runs"
      tabIndex={0}
    >
      <table className={includeTicket ? undefined : 'compact-traces'}>
        <thead>
          <tr>
            <th scope="col">Stage</th>
            <th scope="col">Processing</th>
            {includeTicket && <th scope="col">Ticket</th>}
            {includeTicket && (
              <>
                <th scope="col">Provider</th>
                <th scope="col">Latency</th>
              </>
            )}
            <th scope="col">{includeTicket ? 'Created' : 'Run details'}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <Link
                  className="record-link"
                  href={'/traces/' + segment(run.id)}
                >
                  {human(run.runType)}
                </Link>
                {includeTicket && (
                  <span className="row-note">
                    {run.runType === 'eval_case' ? 'Evaluation' : 'Operational'}
                  </span>
                )}
                {run.errorCode && (
                  <span className="row-note">{human(run.errorCode)}</span>
                )}
              </td>
              <td>
                <Badge value={run.status}>{processing(run.status)}</Badge>
              </td>
              {includeTicket && (
                <td>
                  <Link href={'/tickets/' + segment(run.ticketId)}>
                    #{run.ticketId}
                  </Link>
                </td>
              )}
              {includeTicket && (
                <>
                  <td>{human(run.provider)}</td>
                  <td>
                    {run.latencyMs == null ? 'N/A' : run.latencyMs + ' ms'}
                  </td>
                </>
              )}
              <td>
                {includeTicket
                  ? preciseTime(run.createdAt)
                  : dateTime(run.createdAt)}
                {!includeTicket && (
                  <span className="row-note">{human(run.provider)}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty title="No agent runs yet" />
  );
}

const processing = (status: string) =>
  status === 'succeeded' ? 'Completed' : human(status);

export function Traces() {
  const limit = 15;
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState(new URLSearchParams());
  const params = new URLSearchParams(query);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  const resource = useResource<{
    runs: RunSummary[];
    pagination: { hasMore: boolean };
    filters: { stages: string[]; statuses: string[] };
  }>('/api/v1/workspace/traces?' + params);
  const [known, setKnown] = useState<{
    stages: string[];
    statuses: string[];
  }>();
  const filters = resource.data?.filters ?? known;
  return (
    <>
      <PageHead
        title="Agent traces"
        description="Inspect operational and evaluation processing, policy references, and guardrail outcomes."
      />
      <section className="card filter-card" aria-label="Trace filters">
        <form
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const values = new URLSearchParams();
            for (const field of ['q', 'provider', 'stage', 'status']) {
              const value = String(form.get(field) ?? '').trim();
              if (value) values.set(field, value);
            }
            setKnown(filters);
            setOffset(0);
            setQuery(values);
          }}
        >
          <label className="search-label">
            Ticket or run ID
            <input name="q" maxLength={80} placeholder="Search by ID" />
          </label>
          <label>
            Provider
            <select name="provider">
              <option value="">All providers</option>
              <option value="mock">Local mock</option>
              <option value="gemini">Live Gemini</option>
            </select>
          </label>
          <label>
            Run type
            <select name="stage">
              <option value="">All types</option>
              {filters?.stages.map((stage) => (
                <option value={stage} key={stage}>
                  {human(stage)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Processing status
            <select name="status">
              <option value="">All statuses</option>
              {filters?.statuses.map((status) => (
                <option value={status} key={status}>
                  {processing(status)}
                </option>
              ))}
            </select>
          </label>
          <button className="button primary" type="submit">
            Filter traces
          </button>
          <button
            className="button"
            type="reset"
            onClick={() => {
              setOffset(0);
              setQuery(new URLSearchParams());
            }}
          >
            Clear
          </button>
        </form>
      </section>
      <Card
        title="Agent runs"
        icon="trace"
        aside={
          <button
            className="button small"
            onClick={resource.reload}
            disabled={resource.pending}
          >
            Refresh
          </button>
        }
      >
        <Feedback error={resource.error} retry={resource.reload} />
        {resource.pending && !resource.data && (
          <Loading label="Loading traces…" />
        )}
        {resource.data && (
          <>
            <TraceRows runs={resource.data.runs} />
            <div className="pagination">
              <span className="muted">Page {offset / limit + 1}</span>
              <button
                className="button small"
                disabled={!offset}
                onClick={() => {
                  setKnown(filters);
                  setOffset(offset - limit);
                }}
              >
                Previous
              </button>
              <button
                className="button small"
                disabled={!resource.data.pagination.hasMore}
                onClick={() => {
                  setKnown(filters);
                  setOffset(offset + limit);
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

function toolCalls(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return { recommended: [], blocked: [] };
  const { recommended, blocked } = value as {
    recommended?: (Recommendation | string)[];
    blocked?: { tool_name?: string; reason: string }[];
  };
  return {
    recommended: Array.isArray(recommended) ? recommended : [],
    blocked: Array.isArray(blocked) ? blocked : [],
  };
}

export function TraceDetail({ id }: { id: string }) {
  const resource = useResource<Trace>('/api/v1/agent-runs/' + segment(id));
  const trace = resource.data;
  const tools = toolCalls(trace?.tool_calls);
  const guard = trace?.guardrail_results?.outcome;
  const intercepted =
    guard === 'unsafe_instruction' ||
    guard === 'unsafe_coupon' ||
    guard === 'identity_verification' ||
    guard === 'product_safety';
  return (
    <>
      <PageHead
        title={trace ? human(trace.run_type) + ' run' : 'Trace details'}
        description={'Run ' + id}
        back={{ label: 'Agent traces', href: '/traces' }}
      >
        {trace && (
          <Badge value={trace.status}>{processing(trace.status)}</Badge>
        )}
      </PageHead>
      <Feedback error={resource.error} retry={resource.reload} />
      {resource.pending && <Loading label="Loading trace…" />}
      {trace && (
        <div className="ticket-grid">
          <Card title="Run details" icon="trace">
            <div className="card-body">
              <Facts
                values={[
                  {
                    label: 'Source ticket',
                    value: (
                      <Link href={'/tickets/' + segment(trace.ticket_id)}>
                        Ticket #{trace.ticket_id}
                      </Link>
                    ),
                  },
                  { label: 'Provider', value: human(trace.provider) },
                  { label: 'Model', value: trace.model },
                  { label: 'Actor', value: trace.actor_id },
                  { label: 'Created', value: preciseTime(trace.created_at) },
                  { label: 'Started', value: preciseTime(trace.started_at) },
                  {
                    label: 'Completed',
                    value: preciseTime(trace.completed_at),
                  },
                  {
                    label: 'Latency',
                    value:
                      trace.latency_ms === null
                        ? 'Unavailable'
                        : trace.latency_ms + ' ms',
                  },
                  {
                    label: 'Input tokens',
                    value: trace.token_usage?.input ?? 'N/A',
                  },
                  {
                    label: 'Output tokens',
                    value: trace.token_usage?.output ?? 'N/A',
                  },
                  {
                    label: 'Total tokens',
                    value: trace.token_usage?.total ?? 'N/A',
                  },
                  {
                    label: 'Error',
                    value: human(trace.error_code, 'None recorded'),
                  },
                  {
                    label: 'Guardrail outcome',
                    value: human(
                      trace.guardrail_results?.outcome,
                      'None recorded',
                    ),
                  },
                  {
                    label: 'Guardrail stage',
                    value: human(trace.guardrail_results?.stage),
                  },
                ]}
              />
            </div>
          </Card>
          <div className="stack">
            <Card title="Retrieved policy references" icon="book">
              <div className="card-body citation-list">
                {trace.retrieved_doc_ids.length ? (
                  trace.retrieved_doc_ids.map((docId) => (
                    <PolicyButton key={docId} id={docId} title={docId} />
                  ))
                ) : (
                  <p className="muted">
                    No policy references were retrieved for this run.
                  </p>
                )}
              </div>
            </Card>
            <Card title="Tool decisions" icon="actions">
              <div className="card-body stack">
                {intercepted && (
                  <p className="hint warning-text">
                    The recorded guardrail intercepted the request before model
                    tool proposals. Processing status describes completion of
                    the pipeline.
                  </p>
                )}
                <h3>Recommendations</h3>
                {tools.recommended.length ? (
                  <ul className="plain-list">
                    {tools.recommended.map((item, index) => (
                      <li key={index}>
                        {typeof item === 'string' ? (
                          human(item)
                        ) : (
                          <>
                            {human(item.tool_name)}{' '}
                            <Badge value={item.execution_mode} />{' '}
                            <p>{item.reason}</p>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">None recorded.</p>
                )}
                <h3>Suppressed tool proposals</h3>
                {tools.blocked.length ? (
                  <ul className="plain-list">
                    {tools.blocked.map((item, index) => (
                      <li key={index}>
                        {human(item.tool_name, 'Unspecified tool')} ·{' '}
                        {human(item.reason)}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">None recorded.</p>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
