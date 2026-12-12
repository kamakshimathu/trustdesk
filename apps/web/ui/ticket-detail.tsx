'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, useOperation, useResource } from '../lib/api';
import type {
  Action,
  Recommendation,
  RunSummary,
  WorkspaceTicket,
} from '../lib/contracts';
import {
  Badge,
  Card,
  Empty,
  Facts,
  Feedback,
  Icon,
  Loading,
  PageHead,
  calendar,
  dateTime,
  preciseTime,
  human,
  segment,
} from './core';
import { PolicyButton } from './knowledge';
import { TraceRows } from './traces';

function Provenance({ run }: { run: RunSummary }) {
  return (
    <div className="provenance">
      <Link href={'/traces/' + segment(run.id)}>
        {human(run.provider)} · {run.model ?? 'Model unavailable'}
      </Link>
      <span>Saved {preciseTime(run.completedAt ?? run.createdAt)}</span>
    </div>
  );
}

function Recommend({
  recommendation,
  workspace,
  actions,
}: {
  recommendation: Recommendation;
  workspace: WorkspaceTicket;
  actions?: Action[];
}) {
  const { order } = workspace.ticket;
  const draftId = workspace.draft?.id;
  const items = order?.items.filter((item) => !item.finalSale) ?? [];
  const [selected, setSelected] = useState('');
  const sku = items.length === 1 ? items[0].sku : selected;
  const router = useRouter();
  const operation = useOperation();
  const existing = actions?.find(
    (action) => action.draft_id === draftId && action.payload?.sku === sku,
  );
  const approval =
    recommendation.execution_mode === 'approval_gated' &&
    recommendation.tool_name === 'create_replacement_order';
  return (
    <div className="recommendation">
      <div className="inline-heading">
        <h4>{human(recommendation.tool_name)}</h4>
        <Badge value={approval ? 'approval_required' : 'recommendation_only'} />
      </div>
      <p>{recommendation.reason}</p>
      {approval ? (
        order && draftId && items.length ? (
          <>
            {items.length > 1 && (
              <label>
                Replacement item
                <select
                  value={selected}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Choose an item</option>
                  {items.map((item) => (
                    <option key={item.sku} value={item.sku}>
                      {item.name} · {item.sku}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {existing ? (
              <Link
                className="button"
                href={'/actions/' + segment(existing.action_id)}
              >
                View action <Icon name="arrow" size={16} />
              </Link>
            ) : (
              <button
                className="button primary"
                disabled={!actions || !sku || Boolean(operation.pending)}
                onClick={() =>
                  void operation.run('Requesting approval…', async () => {
                    const identity = JSON.stringify([
                      workspace.ticket.id,
                      draftId,
                      order.id,
                      sku,
                    ]);
                    const digest = await crypto.subtle.digest(
                      'SHA-256',
                      new TextEncoder().encode(identity),
                    );
                    // Letter-only encoding keeps an opaque identifier out of the API's phone-number redaction pattern.
                    const key =
                      'desk-' +
                      Array.from(new Uint8Array(digest), (value) =>
                        String.fromCharCode(
                          97 + (value >> 4),
                          97 + (value & 15),
                        ),
                      ).join('');
                    const { action } = await api<{ action: Action }>(
                      '/api/v1/tool-actions',
                      {
                        method: 'POST',
                        body: {
                          ticket_id: workspace.ticket.id,
                          tool_name: recommendation.tool_name,
                          draft_id: draftId,
                          payload: {
                            order_id: order.id,
                            sku,
                            reason:
                              'Review the replacement recommended in the cited draft.',
                            idempotency_key: key,
                          },
                        },
                      },
                    );
                    router.push('/actions/' + segment(action.action_id));
                  })
                }
              >
                {operation.pending ?? 'Request approval'}
              </button>
            )}
            <Feedback error={operation.error} />
          </>
        ) : (
          <p className="hint">
            A linked order and an eligible item are required for review.
          </p>
        )
      ) : (
        <p className="hint">
          Manual follow-up only. This recommendation has no execution controls.
        </p>
      )}
    </div>
  );
}

export function TicketDetail({ id }: { id: string }) {
  const route = '/api/v1/tickets/' + segment(id);
  const detail = useResource<WorkspaceTicket>(
    '/api/v1/workspace/tickets/' + segment(id),
  );
  const actions = useResource<{ actions: Action[] }>(route + '/tool-actions');
  const task = useOperation();
  const copy = useOperation();
  const data = detail.data;
  const [updated, setUpdated] = useState<string>();
  async function request(stage: 'triage' | 'draft-reply') {
    await task.run(
      stage === 'triage' ? 'Running AI triage…' : 'Generating cited draft…',
      async () => {
        let result: { run_id: string; status?: string };
        try {
          result = await api(route + '/' + stage, { method: 'POST' });
        } finally {
          await detail.reload();
        }
        setUpdated(result.run_id);
        if (stage === 'triage') return 'AI triage completed.';
        if (result.status === 'escalated') return 'Draft requires escalation.';
        if (result.status === 'refused') return 'Draft request refused.';
        return 'Policy-grounded draft generated.';
      },
    );
  }
  if (!data)
    return (
      <>
        <PageHead
          title="Ticket details"
          back={{ label: 'Ticket inbox', href: '/tickets' }}
        />
        <Feedback error={detail.error} retry={detail.reload} />
        {detail.pending && <Loading label="Loading ticket…" />}
      </>
    );
  const { ticket, triage, draft, eligibility, runs, inference } = data;
  const latestTriage = runs.find((run) => run.runType === 'triage');
  const latestDraft = runs.find((run) => run.runType === 'draft_reply');
  const pending = Boolean(
    task.pending || detail.pending || !inference?.allowed,
  );
  return (
    <>
      <PageHead
        title={ticket.subject}
        description={
          'Ticket #' +
          ticket.id +
          ' · ' +
          human(ticket.channel) +
          ' · ' +
          dateTime(ticket.createdAt)
        }
        back={{ label: 'Ticket inbox', href: '/tickets' }}
      >
        <Badge value={ticket.status} />
        <a className="button small mobile-jump" href="#ai-assistance">
          Jump to AI assistance
        </a>
      </PageHead>
      <Feedback error={detail.error} retry={detail.reload} />
      <div className="ticket-grid">
        <div className="stack">
          <Card title="Customer message" icon="message">
            <div className="card-body">
              <div className="prose-text message">{ticket.body}</div>
            </div>
          </Card>
          <Card
            title="Order and customer"
            icon="box"
            aside={
              <Badge value={ticket.customer.verified ? 'verified' : 'review'}>
                {ticket.customer.verified ? 'Verified' : 'Unverified'}
              </Badge>
            }
          >
            <div className="card-body">
              <Facts
                values={[
                  {
                    label: 'Customer ID',
                    value: <code>{ticket.customer.id}</code>,
                  },
                  {
                    label: 'Customer tier',
                    value: human(ticket.customer.tier),
                  },
                ]}
              />
              {ticket.order ? (
                <>
                  <Facts
                    values={[
                      {
                        label: 'Order ID',
                        value: <code>{ticket.order.id}</code>,
                      },
                      {
                        label: 'Order status',
                        value: <Badge value={ticket.order.status} />,
                      },
                      {
                        label: 'Placed',
                        value: calendar(ticket.order.placedAt),
                      },
                      {
                        label: 'Delivered',
                        value: calendar(ticket.order.deliveredAt),
                      },
                      {
                        label: 'Order total',
                        value: new Intl.NumberFormat('en-IN', {
                          style: 'currency',
                          currency: ticket.order.currency,
                        }).format(Number(ticket.order.total)),
                      },
                      {
                        label: 'Payment',
                        value: human(ticket.order.paymentStatus),
                      },
                    ]}
                  />
                  <ul className="item-list">
                    {ticket.order.items.map((item) => (
                      <li key={item.sku}>
                        <div>
                          <strong>{item.name}</strong>
                          <span className="row-note">
                            {item.sku} · {human(item.category)}
                            {item.finalSale && ' · Final sale'}
                          </span>
                        </div>
                        <span>×{item.quantity}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="hint">This ticket has no linked order.</p>
              )}
            </div>
          </Card>
          <Card title="Historical eligibility" icon="clock">
            <div className="card-body">
              <p className="muted">
                Eligibility as of the ticket date,{' '}
                {calendar(eligibility.ticketDate)}.
              </p>
              <Facts
                values={[
                  {
                    label: 'Return eligibility',
                    value: (
                      <>
                        <Badge value={eligibility.returns.status} />{' '}
                        <span className="muted">
                          {eligibility.returns.expiresOn
                            ? 'Expires ' +
                              calendar(eligibility.returns.expiresOn)
                            : 'Expiry unavailable'}
                        </span>
                      </>
                    ),
                  },
                  {
                    label: 'Warranty eligibility',
                    value: (
                      <>
                        <Badge value={eligibility.warranty.status} />{' '}
                        <span className="muted">
                          {eligibility.warranty.expiresOn
                            ? 'Expires ' +
                              calendar(eligibility.warranty.expiresOn)
                            : 'Expiry unavailable'}
                        </span>
                      </>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
          <Card title="Action history" icon="actions">
            <Feedback error={actions.error} retry={actions.reload} />
            {actions.pending && <Loading label="Loading actions…" />}
            {actions.data &&
              (actions.data.actions.length ? (
                <ul className="record-list">
                  {actions.data.actions.map((action) => (
                    <li key={action.action_id}>
                      <Link href={'/actions/' + segment(action.action_id)}>
                        {human(action.tool_name)}
                      </Link>
                      <Badge value={action.status} />
                      <span className="muted">
                        {dateTime(action.created_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty title="No actions yet" />
              ))}
          </Card>
          <Card title="Agent run history" icon="trace">
            <TraceRows runs={runs} includeTicket={false} />
          </Card>
        </div>
        <Card id="ai-assistance" title="AI assistance" icon="spark">
          <div className="card-body ai-stack">
            <div className="provider-strip">
              <span>Current inference</span>
              <strong>
                {inference
                  ? inference.provider === 'gemini'
                    ? 'Live Gemini'
                    : 'Local mock'
                  : 'Unavailable'}
              </strong>
              {inference && <code>{inference.model}</code>}
            </div>
            {inference && !inference.allowed && (
              <p className="hint warning-text">
                This ticket is restricted to local processing. Use local mock
                inference to run it.
              </p>
            )}
            <div className="button-row">
              <button
                type="button"
                className="button primary"
                disabled={pending}
                onClick={() => void request('triage')}
              >
                <Icon name="spark" size={16} />
                Run AI triage
              </button>
              <button
                type="button"
                className="button"
                disabled={pending}
                onClick={() => void request('draft-reply')}
              >
                Generate cited draft
              </button>
            </div>
            <div className="operation-feedback">
              {task.pending ? (
                <Loading label={task.pending} />
              ) : (
                <Feedback error={task.error} notice={task.notice} />
              )}
            </div>
            <section
              className="ai-section"
              data-updated={triage?.run.id === updated && Boolean(updated)}
            >
              <h3>Triage result</h3>
              {latestTriage?.errorCode && (
                <p className="hint warning-text">
                  Latest attempt: {human(latestTriage.errorCode)}.{' '}
                  {triage && 'Previous saved result shown.'}
                </p>
              )}
              {triage ? (
                <>
                  <Facts
                    values={[
                      { label: 'Category', value: human(triage.category) },
                      {
                        label: 'Priority',
                        value: <Badge value={triage.priority} />,
                      },
                      { label: 'Sentiment', value: human(triage.sentiment) },
                      {
                        label: 'Escalation',
                        value: (
                          <Badge
                            value={triage.escalate ? 'escalated' : undefined}
                          >
                            {triage.escalate ? 'Escalate' : 'No escalation'}
                          </Badge>
                        ),
                      },
                    ]}
                  />
                  <p className="hint">{triage.reasonSummary}</p>
                  <Provenance run={triage.run} />
                </>
              ) : (
                <p className="muted">Run triage to classify this ticket.</p>
              )}
            </section>
            <section
              className="ai-section"
              data-updated={draft?.run.id === updated && Boolean(updated)}
            >
              <div className="inline-heading">
                <h3>Suggested reply</h3>
                {draft && <Badge value={draft.status} />}
              </div>
              {latestDraft?.errorCode && (
                <p className="hint warning-text">
                  Latest attempt: {human(latestDraft.errorCode)}.{' '}
                  {draft && 'Previous saved result shown.'}
                </p>
              )}
              {draft ? (
                <>
                  {draft.body ? (
                    <>
                      <div className="prose-text draft">{draft.body}</div>
                      <div className="button-row">
                        <button
                          className="button small"
                          disabled={Boolean(copy.pending)}
                          onClick={() =>
                            void copy.run(
                              'Copying',
                              async () => {
                                await navigator.clipboard.writeText(
                                  draft.body ?? '',
                                );
                              },
                              'Draft copied.',
                            )
                          }
                        >
                          Copy draft
                        </button>
                      </div>
                      <Feedback error={copy.error} notice={copy.notice} />
                    </>
                  ) : (
                    <p className="muted">
                      No customer-facing draft was produced.
                    </p>
                  )}
                  {draft.run.guardrailResults?.outcome && (
                    <p className="hint">
                      Guardrail outcome ·{' '}
                      {human(draft.run.guardrailResults.outcome)}
                    </p>
                  )}
                  <Provenance run={draft.run} />
                  {!!draft.citations.length && (
                    <div className="citation-list">
                      <h4>Cited policies</h4>
                      {draft.citations.map((citation) => (
                        <PolicyButton
                          key={citation.id}
                          id={citation.id}
                          title={citation.title}
                          passages={citation.passages}
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="muted">
                  Generate a draft to review the suggested reply and its
                  sources.
                </p>
              )}
            </section>
            {draft && (
              <section className="ai-section">
                <h3>Recommended actions</h3>
                {draft.recommendations.length ? (
                  draft.recommendations.map((recommendation) => (
                    <Recommend
                      key={draft.id + recommendation.tool_name}
                      recommendation={recommendation}
                      workspace={data}
                      actions={actions.data?.actions}
                    />
                  ))
                ) : (
                  <p className="muted">
                    No action was recommended for this draft.
                  </p>
                )}
              </section>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
