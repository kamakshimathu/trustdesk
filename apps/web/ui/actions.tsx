'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, useOperation, useResource } from '../lib/api';
import type { Action } from '../lib/contracts';
import {
  Badge,
  Card,
  Empty,
  Facts,
  Feedback,
  Icon,
  Loading,
  PageHead,
  dateTime,
  human,
  segment,
} from './core';

export function Actions({ initialStatus }: { initialStatus: string }) {
  const [status, setStatus] = useState(initialStatus);
  const resource = useResource<{
    actions: Action[];
    statuses: string[];
    hasMore: boolean;
  }>(
    '/api/v1/tool-actions' +
      (status ? '?' + new URLSearchParams({ status }) : ''),
  );
  const data = resource.data;
  const [knownStatuses, setKnownStatuses] = useState<string[]>([]);
  const statuses = data?.statuses ?? knownStatuses;
  return (
    <>
      <PageHead
        title="Actions"
        description="Review replacement requests and inspect approval decisions and execution results."
      />
      <section className="card filter-card" aria-label="Action filters">
        <div className="filters">
          <label>
            Action status
            <select
              value={status}
              onChange={(event) => {
                setKnownStatuses(statuses);
                setStatus(event.target.value);
              }}
            >
              <option value="">All states</option>
              {statuses.map((item) => (
                <option key={item} value={item}>
                  {human(item)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>
      <Card
        title="Action history"
        icon="actions"
        aside={
          data && <span className="muted">{data.actions.length} shown</span>
        }
      >
        <Feedback error={resource.error} retry={resource.reload} />
        {resource.pending && <Loading label="Loading actions…" />}
        {data &&
          (data.actions.length ? (
            <div
              className="table-scroll"
              tabIndex={0}
              role="region"
              aria-label="Action results"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Action</th>
                    <th scope="col">State</th>
                    <th scope="col">Source ticket</th>
                    <th scope="col">Request</th>
                    <th scope="col">Review</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {data.actions.map((action) => (
                    <tr key={action.action_id}>
                      <td>
                        <Link
                          className="record-link"
                          href={'/actions/' + segment(action.action_id)}
                        >
                          {human(action.tool_name)}
                        </Link>
                        <code className="row-note">{action.action_id}</code>
                      </td>
                      <td>
                        <Badge value={action.status} />
                      </td>
                      <td>
                        <Link href={'/tickets/' + segment(action.ticket_id)}>
                          #{action.ticket_id}
                        </Link>
                      </td>
                      <td>
                        {dateTime(action.created_at)}
                        <span className="row-note">{action.requested_by}</span>
                      </td>
                      <td>
                        {action.approval ? (
                          <>
                            <Badge value={action.approval.decision} />
                            <span className="row-note">
                              {action.approval.reviewer_id}
                            </span>
                          </>
                        ) : (
                          'Pending review'
                        )}
                      </td>
                      <td>{action.result ? 'Simulated replacement' : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No matching actions" />
          ))}
        {data?.hasMore && (
          <p className="card-body muted">
            Showing the latest 100 actions. Filter by status or open the source
            ticket to see its action history.
          </p>
        )}
      </Card>
    </>
  );
}

export function ActionDetail({ id }: { id: string }) {
  const path = '/api/v1/tool-actions/' + segment(id);
  const resource = useResource<{ action: Action }>(path);
  const operation = useOperation();
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const action = resource.data?.action;
  function change(
    operationName: 'approve' | 'reject' | 'execute',
    message: string,
  ) {
    void operation.run(
      'Saving…',
      async () => {
        try {
          await api(path + '/' + operationName, {
            method: 'POST',
            body:
              operationName !== 'execute' && reason.trim()
                ? { reason: reason.trim() }
                : {},
          });
        } finally {
          resource.reload();
        }
      },
      message,
    );
  }
  const busy = Boolean(operation.pending || resource.pending);
  return (
    <>
      <PageHead
        title={action ? human(action.tool_name) : 'Action details'}
        description={action ? 'Action ' + action.action_id : undefined}
        back={{ label: 'Actions', href: '/actions' }}
      >
        {action && <Badge value={action.status} />}
      </PageHead>
      <Feedback error={resource.error} retry={resource.reload} />
      {resource.pending && !action && <Loading label="Loading action…" />}
      {action && (
        <div className="ticket-grid">
          <div className="stack">
            <Card title="Replacement request" icon="box">
              <div className="card-body">
                <Facts
                  values={[
                    {
                      label: 'Source ticket',
                      value: (
                        <Link href={'/tickets/' + segment(action.ticket_id)}>
                          Ticket #{action.ticket_id}
                        </Link>
                      ),
                    },
                    {
                      label: 'Source draft',
                      value: action.draft_id && <code>{action.draft_id}</code>,
                    },
                    { label: 'Requested by', value: action.requested_by },
                    {
                      label: 'Requested on',
                      value: dateTime(action.created_at),
                    },
                    { label: 'Order ID', value: action.payload?.order_id },
                    { label: 'SKU', value: action.payload?.sku },
                    { label: 'Risk', value: human(action.risk_level) },
                    {
                      label: 'Approval required',
                      value: action.requires_human_approval ? 'Yes' : 'No',
                    },
                    { label: 'Policy basis', value: action.policy_basis },
                    { label: 'Request reason', value: action.payload?.reason },
                  ]}
                />
              </div>
            </Card>
            <Card title="Execution record" icon="trace">
              <div className="card-body">
                <Facts
                  values={[
                    {
                      label: 'Last attempt',
                      value: dateTime(action.last_execution_attempt_at),
                    },
                    {
                      label: 'Execution failure',
                      value:
                        action.last_execution_failure &&
                        human(action.last_execution_failure),
                    },
                    { label: 'Executed by', value: action.executed_by },
                    {
                      label: 'Executed on',
                      value: dateTime(action.executed_at),
                    },
                    {
                      label: 'Idempotency key',
                      value: action.payload && (
                        <code>{action.payload.idempotency_key}</code>
                      ),
                    },
                    {
                      label: 'Replacement ID',
                      value: action.result && (
                        <code>{action.result.replacement_id}</code>
                      ),
                    },
                  ]}
                />
                {action.result?.simulated && (
                  <p className="hint">
                    Simulated replacement recorded for {action.result.sku} on
                    order {action.result.order_id}.
                  </p>
                )}
              </div>
            </Card>
          </div>
          <Card title="Human review" icon="actions">
            <div className="card-body stack">
              <Feedback error={operation.error} notice={operation.notice} />
              {action.approval && (
                <Facts
                  values={[
                    {
                      label: 'Decision',
                      value: <Badge value={action.approval.decision} />,
                    },
                    { label: 'Reviewer', value: action.approval.reviewer_id },
                    {
                      label: 'Reviewed on',
                      value: dateTime(action.approval.created_at),
                    },
                    { label: 'Review reason', value: action.approval.reason },
                  ]}
                />
              )}
              {action.status === 'approval_required' && (
                <>
                  <p className="hint">
                    Review the order and policy basis before approving a
                    simulated replacement.
                  </p>
                  <label>
                    Review reason (optional)
                    <input
                      value={reason}
                      maxLength={300}
                      onChange={(event) => setReason(event.target.value)}
                    />
                  </label>
                  <div className="button-row">
                    <button
                      className="button primary"
                      disabled={busy}
                      onClick={() => change('approve', 'Action approved.')}
                    >
                      Approve
                    </button>
                    <button
                      className="button danger"
                      disabled={busy}
                      onClick={() => change('reject', 'Action rejected.')}
                    >
                      Reject
                    </button>
                  </div>
                </>
              )}
              {action.status === 'approved' && (
                <>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      onChange={(event) => setConfirmed(event.target.checked)}
                    />
                    Confirm simulated replacement
                  </label>
                  <button
                    className="button primary"
                    disabled={busy || !confirmed}
                    onClick={() =>
                      change('execute', 'Simulated replacement recorded.')
                    }
                  >
                    <Icon name="check" size={17} />
                    Execute replacement
                  </button>
                </>
              )}
              {action.status === 'executed' && (
                <>
                  <p className="hint">
                    Replay uses this action’s original idempotency key and
                    returns its recorded replacement.
                  </p>
                  <button
                    className="button"
                    disabled={busy}
                    onClick={() =>
                      change(
                        'execute',
                        'Replay returned the original replacement.',
                      )
                    }
                  >
                    Replay execution
                  </button>
                </>
              )}
              {action.status === 'rejected' && (
                <p className="hint">Review is closed.</p>
              )}
              {operation.pending && <Loading label={operation.pending} />}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
