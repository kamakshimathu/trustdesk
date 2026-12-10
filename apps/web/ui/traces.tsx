'use client';

import Link from 'next/link';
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
            <th scope="col">Status</th>
            {includeTicket && <th scope="col">Ticket</th>}
            {includeTicket && <th scope="col">Provider</th>}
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
                {run.errorCode && (
                  <span className="row-note">{human(run.errorCode)}</span>
                )}
              </td>
              <td>
                <Badge value={run.status} />
              </td>
              {includeTicket && (
                <td>
                  <Link href={'/tickets/' + segment(run.ticketId)}>
                    #{run.ticketId}
                  </Link>
                </td>
              )}
              {includeTicket && <td>{human(run.provider)}</td>}
              <td>
                {dateTime(run.createdAt)}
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

export function Traces() {
  const resource = useResource<{ runs: RunSummary[] }>(
    '/api/v1/workspace/traces',
  );
  return (
    <>
      <PageHead
        title="Agent traces"
        description="Inspect model runs, retrieved policy references and guardrail outcomes."
      />
      <Card
        title="Latest agent runs"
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
        {resource.data && <TraceRows runs={resource.data.runs} />}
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
  return (
    <>
      <PageHead
        title={trace ? human(trace.run_type) + ' run' : 'Trace details'}
        description={'Run ' + id}
        back={{ label: 'Agent traces', href: '/traces' }}
      >
        {trace && <Badge value={trace.status} />}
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
                  { label: 'Created', value: dateTime(trace.created_at) },
                  { label: 'Started', value: dateTime(trace.started_at) },
                  { label: 'Completed', value: dateTime(trace.completed_at) },
                  {
                    label: 'Latency',
                    value:
                      trace.latency_ms === null
                        ? 'Unavailable'
                        : trace.latency_ms + ' ms',
                  },
                  { label: 'Input tokens', value: trace.token_usage?.input },
                  { label: 'Output tokens', value: trace.token_usage?.output },
                  { label: 'Total tokens', value: trace.token_usage?.total },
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
                <h3>Blocked tools</h3>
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
