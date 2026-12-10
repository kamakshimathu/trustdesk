'use client';

import Link from 'next/link';
import { PolicyButton } from './knowledge';
import { useState } from 'react';
import { api, useOperation, useResource } from '../lib/api';
import type { Action, ReviewEvidence } from '../lib/contracts';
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
  preciseTime,
  calendar,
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

function CopyIdentifier({ value, label }: { value: string; label: string }) {
  const copy = useOperation();
  return (
    <div className="copy-id">
      <code title={value}>{value}</code>
      <button
        className="button small"
        type="button"
        onClick={() =>
          void copy.run(
            'Copying…',
            async () => {
              await navigator.clipboard.writeText(value);
            },
            'Copied.',
          )
        }
      >
        Copy {label}
      </button>
      <Feedback error={copy.error} notice={copy.notice} />
    </div>
  );
}

function SupportingEvidence({ id }: { id: string }) {
  const evidence = useResource<ReviewEvidence>(
    '/api/v1/workspace/actions/' + segment(id) + '/evidence',
  );
  const data = evidence.data;
  return (
    <Card title="Supporting evidence" icon="book" id="source-draft">
      <div className="card-body stack">
        <Feedback error={evidence.error} retry={evidence.reload} />
        {evidence.pending && <Loading label="Loading supporting evidence…" />}
        {data && (
          <>
            <Facts
              values={[
                {
                  label: 'Customer verification',
                  value: data.verified ? 'Verified' : 'Unverified',
                },
                {
                  label: 'Eligibility assessed on',
                  value: calendar(data.eligibility.ticketDate),
                },
                {
                  label: 'Return eligibility',
                  value: <Badge value={data.eligibility.returns.status} />,
                },
                {
                  label: 'Return window expires',
                  value: calendar(data.eligibility.returns.expiresOn),
                },
              ]}
            />
            {data.draft ? (
              <>
                <h3>Source draft</h3>
                <CopyIdentifier value={data.draft.id} label="draft ID" />
                <p className="hint">
                  {human(data.draft.status)} · {dateTime(data.draft.createdAt)}{' '}
                  ·{' '}
                  <Link href={'/traces/' + segment(data.draft.runId)}>
                    Draft trace
                  </Link>
                </p>
                <div className="citation-list">
                  {data.draft.citations.length ? (
                    data.draft.citations.map((citation) => (
                      <PolicyButton
                        key={citation.id}
                        id={citation.id}
                        title={citation.title}
                        passages={citation.passages}
                      />
                    ))
                  ) : (
                    <p className="hint">
                      No authorized policy citation is currently available.
                    </p>
                  )}
                </div>
              </>
            ) : (
              <p className="hint">
                No source draft was recorded for this request.
              </p>
            )}
          </>
        )}
      </div>
    </Card>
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
    const label =
      operationName !== 'execute'
        ? 'Recording decision…'
        : action?.status === 'executed'
          ? 'Retrieving existing replacement…'
          : 'Executing replacement…';
    void operation.run(
      label,
      async () => {
        try {
          const result = await api<{ action: Action }>(
            path + '/' + operationName,
            {
              method: 'POST',
              body:
                operationName !== 'execute' && reason.trim()
                  ? { reason: reason.trim() }
                  : {},
            },
          );
          resource.replace(result);
        } catch (error) {
          await resource.reload();
          throw error;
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
                      value: action.draft_id && (
                        <a href="#source-draft">Inspect source draft</a>
                      ),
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
                    {
                      label: 'Policy basis',
                      value: human(action.policy_basis),
                    },
                    { label: 'Request reason', value: action.payload?.reason },
                  ]}
                />
              </div>
            </Card>
            <SupportingEvidence id={id} />
            <Card title="Execution record" icon="trace">
              <div className="card-body">
                {!action.executed_at && (
                  <p className="hint">
                    This action has not executed.{' '}
                    {action.last_execution_failure
                      ? human(action.last_execution_failure) + '.'
                      : ''}
                  </p>
                )}
                {action.result && (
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
                        value: preciseTime(action.executed_at),
                      },
                      {
                        label: 'Idempotency key',
                        value: action.payload && (
                          <CopyIdentifier
                            value={action.payload.idempotency_key}
                            label="request key"
                          />
                        ),
                      },
                      {
                        label: 'Replacement ID',
                        value: action.result && (
                          <CopyIdentifier
                            value={action.result.replacement_id}
                            label="replacement ID"
                          />
                        ),
                      },
                    ]}
                  />
                )}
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
              <div className="operation-feedback">
                {operation.pending ? (
                  <Loading label={operation.pending} />
                ) : (
                  <Feedback error={operation.error} notice={operation.notice} />
                )}
              </div>
              {action.approval && (
                <>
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
                    ]}
                  />
                  <div className="recorded-reason">
                    <h3>Review reason</h3>
                    <p>{action.approval.reason || 'No reason recorded.'}</p>
                  </div>
                </>
              )}
              {action.status === 'approval_required' && (
                <>
                  <p className="hint">
                    Action submitted for approval. Inspect the supporting
                    evidence before deciding.
                  </p>
                  <label>
                    Review reason (optional)
                    <textarea
                      rows={3}
                      disabled={busy}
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
                  <p className="hint">
                    Approved. Confirm to record the simulated replacement.
                  </p>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      disabled={busy}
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
                        'Existing replacement returned through idempotent replay.',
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
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
