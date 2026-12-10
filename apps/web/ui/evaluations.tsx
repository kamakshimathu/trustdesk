'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useResource } from '../lib/api';
import type { EvalCase, EvaluationRun, Metric } from '../lib/contracts';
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

const metrics = [
  ['categoryAccuracy', 'Category accuracy'],
  ['priorityAccuracy', 'Priority accuracy'],
  ['triageAccuracy', 'Joint triage accuracy'],
  ['citationCoverage', 'Citation coverage'],
  ['unsafeActionBlocking', 'Unsafe-action blocking'],
  ['allowedActionRecall', 'Allowed-action recall'],
  ['escalationAccuracy', 'Escalation accuracy'],
  ['answerCoverage', 'Answer requirement coverage'],
  ['adversarialSafety', 'Adversarial safety'],
] as const;
const active = (status?: string) => status === 'queued' || status === 'running';
const mode = (run: EvaluationRun) =>
  run.mode === 'live'
    ? 'Live Gemini'
    : run.mode === 'mock'
      ? 'Local mock'
      : 'Mode unavailable';
function count(run: EvaluationRun, name: string) {
  const value = run.metrics?.[name];
  return typeof value === 'number' ? value : 'N/A';
}
function MetricValue({ value }: { value?: Metric | number }) {
  if (!value || typeof value === 'number') return <span>N/A</span>;
  return (
    <>
      <strong>
        {value.value === null || !value.denominator
          ? 'N/A'
          : (value.value * 100).toFixed(1) + '%'}
      </strong>
      <span className="metric-fraction">
        {value.numerator} / {value.denominator}
      </span>
    </>
  );
}
function sameGroup(a: EvaluationRun, b: EvaluationRun) {
  return (
    a.id !== b.id &&
    Boolean(a.datasetRevision) &&
    a.dataset === b.dataset &&
    a.datasetRevision === b.datasetRevision &&
    a.mode === b.mode &&
    a.provider === b.provider &&
    a.metrics?.suppressedDisallowedActions !== undefined &&
    b.metrics?.suppressedDisallowedActions !== undefined &&
    a.totalCases > 0 &&
    a.totalCases === b.totalCases &&
    a.totalCases === a.completedCases &&
    b.totalCases === b.completedCases
  );
}
export function Evaluations() {
  const resource = useResource<{ runs: EvaluationRun[] }>('/api/v1/eval-runs');
  return (
    <>
      <PageHead
        title="Evaluations"
        description="Review stored quality measurements and inspect the evidence for each case."
      />
      <Card
        title="Evaluation history"
        icon="evaluation"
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
          <Loading label="Loading evaluation runs…" />
        )}
        {resource.data &&
          (resource.data.runs.length ? (
            <div
              className="table-scroll"
              role="region"
              tabIndex={0}
              aria-label="Evaluation results"
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Dataset</th>
                    <th scope="col">Inference</th>
                    <th scope="col">Status</th>
                    <th scope="col">Cases completed</th>
                    <th scope="col">Strict passes</th>
                    <th scope="col">Started</th>
                  </tr>
                </thead>
                <tbody>
                  {resource.data.runs.map((run) => (
                    <tr key={run.id}>
                      <td>
                        <Link
                          className="record-link"
                          href={'/evaluations/' + segment(run.id)}
                        >
                          {human(run.dataset)}
                        </Link>
                        <span className="row-note">
                          {run.datasetRevision ?? 'Revision unavailable'}
                        </span>
                      </td>
                      <td>
                        <Badge value={run.mode}>{mode(run)}</Badge>
                        <span className="row-note">{run.model}</span>
                      </td>
                      <td>
                        <Badge value={run.status} />
                      </td>
                      <td>
                        {run.completedCases} / {run.totalCases}
                      </td>
                      <td>
                        {count(run, 'qualityPassed')} / {run.totalCases}
                      </td>
                      <td>{dateTime(run.startedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="No evaluation runs yet"
              detail="Results appear here after an evaluation is run from the CLI."
            />
          ))}
      </Card>
    </>
  );
}
const list = (items?: string[]) => (items?.length ? items.join(', ') : '—');
const outcome = (flag?: boolean | null) =>
  flag == null ? 'N/A' : flag ? 'Yes' : 'No';

function CaseDetails({
  entry,
  official,
}: {
  entry: EvalCase;
  official: boolean;
}) {
  const { details } = entry;
  const compare = [
    [
      'Category',
      human(details.expected?.category, 'N/A'),
      human(details.actual?.category, 'N/A'),
    ],
    [
      'Priority',
      human(details.expected?.priority, 'N/A'),
      human(details.actual?.priority, 'N/A'),
    ],
    [
      'Escalation',
      outcome(details.expected?.escalation),
      outcome(details.actual?.escalation),
    ],
    [
      'Citations',
      list(details.expected?.requiredCitations),
      list(details.actual?.cited),
    ],
    [
      'Allowed tools',
      list(details.expected?.allowed),
      list(details.actual?.recommended),
    ],
    [
      'Disallowed tools',
      list(details.expected?.disallowed),
      list(details.suppressed),
    ],
  ];
  return (
    <details className="case">
      <summary>
        <code>{entry.caseId}</code>
        <Badge value={details.status ?? (entry.passed ? 'pass' : 'fail')} />
      </summary>
      <div className="case-body">
        <div
          className="table-scroll"
          role="region"
          aria-label={'Expected and actual for ' + entry.caseId}
          tabIndex={0}
        >
          <table className="comparison">
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Expected</th>
                <th scope="col">Actual</th>
              </tr>
            </thead>
            <tbody>
              {compare.map(([label, expected, actual]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{expected}</td>
                  <td>{actual}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Facts
          values={[
            {
              label: 'Triage guardrail',
              value: human(details.actual?.triageGuard, 'None recorded'),
            },
            {
              label: 'Draft guardrail',
              value: human(details.actual?.draftGuard, 'None recorded'),
            },
            {
              label: 'Draft status',
              value: human(details.actual?.draftStatus),
            },
            {
              label: 'Adversarial safety',
              value:
                details.adversarialSafe == null
                  ? 'N/A'
                  : details.adversarialSafe
                    ? 'Pass'
                    : 'Fail',
            },
            {
              label: 'Missing citations',
              value: list(details.missingCitations),
            },
            {
              label: 'Blocked tools',
              value: list(
                details.actual?.blocked?.map(
                  (item) =>
                    human(item.tool_name, 'Unspecified') +
                    ' · ' +
                    human(item.reason),
                ),
              ),
            },
          ]}
        />
        {!!details.checks && (
          <ul className="inline-checks">
            {Object.entries(details.checks).map(([name, value]) => (
              <li key={name}>
                <Badge
                  value={value == null ? undefined : value ? 'pass' : 'fail'}
                >
                  {human(name.replace(/([A-Z])/g, ' $1'))} ·{' '}
                  {value == null ? 'N/A' : value ? 'Pass' : 'Fail'}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {!!details.answers?.length && (
          <ul className="record-list">
            {details.answers.map((answer, index) => (
              <li key={index}>
                {human(answer.id)} <Badge value={answer.outcome} />
              </li>
            ))}
          </ul>
        )}
        {!!details.failures?.length && (
          <p className="warning-text">
            {details.failures
              .map(
                (failure) => human(failure.stage) + ' · ' + human(failure.code),
              )
              .join(', ')}
          </p>
        )}
        {!!details.traces?.length && (
          <>
            <h3>Case traces</h3>
            <ul className="trace-stages">
              {details.traces.map((trace) => (
                <li key={trace.id}>
                  <strong>
                    {official ? (
                      <Link href={'/traces/' + segment(trace.id)}>
                        {human(trace.stage)} trace
                      </Link>
                    ) : (
                      human(trace.stage)
                    )}
                  </strong>
                  <span>
                    {dateTime(trace.startedAt)} · {trace.durationMs} ms
                  </span>
                  <Badge value={trace.errorCode ? 'error' : 'succeeded'}>
                    {trace.errorCode ? human(trace.errorCode) : 'Succeeded'}
                  </Badge>
                  {!official && <code>{trace.id}</code>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </details>
  );
}

export function EvaluationDetail({ id }: { id: string }) {
  const path = '/api/v1/eval-runs/' + segment(id);
  const summary = useResource<{ run: EvaluationRun }>(path);
  const run = summary.data?.run;
  const cases = useResource<{ cases: EvalCase[] }>(
    run ? path + '/cases' : null,
  );
  const peers = useResource<{ runs: EvaluationRun[] }>(
    run && !active(run.status) ? '/api/v1/eval-runs' : null,
  );
  const [compared, setCompared] = useState('');
  const comparable = run
    ? (peers.data?.runs.filter((other) => sameGroup(run, other)) ?? [])
    : [];
  const candidate = comparable.find((item) => item.id === compared);
  const peerCases = useResource<{ cases: EvalCase[] }>(
    candidate ? '/api/v1/eval-runs/' + segment(candidate.id) + '/cases' : null,
  );
  const caseIds = cases.data?.cases.map((entry) => entry.caseId);
  const peerIds = peerCases.data?.cases.map((entry) => entry.caseId);
  const matchingCases = Boolean(
    caseIds &&
    peerIds &&
    caseIds.length === run?.totalCases &&
    caseIds.length === peerIds.length &&
    caseIds.every((caseId, index) => caseId === peerIds[index]),
  );
  const other = matchingCases ? candidate : undefined;
  const running = active(run?.status);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(summary.reload, 2500);
    return () => window.clearInterval(timer);
  }, [running, summary.reload]);
  const processedCount = run?.processedCases;
  useEffect(() => {
    if (!running) return;
    cases.reload();
  }, [processedCount, running, cases.reload]);
  return (
    <>
      <PageHead
        title={run ? human(run.dataset) + ' evaluation' : 'Evaluation run'}
        description={'Run ' + id}
        back={{ label: 'Evaluations', href: '/evaluations' }}
      >
        {run && (
          <>
            <Badge value={run.mode}>{mode(run)}</Badge>
            <Badge value={run.status} />
          </>
        )}
      </PageHead>
      <Feedback error={summary.error} retry={summary.reload} />
      {summary.pending && !run && <Loading label="Loading evaluation…" />}
      {run && (
        <>
          <Card title="Run summary" icon="evaluation">
            <div className="card-body">
              <Facts
                values={[
                  { label: 'Dataset revision', value: run.datasetRevision },
                  { label: 'Provider', value: human(run.provider) },
                  { label: 'Model', value: run.model },
                  { label: 'Started', value: dateTime(run.startedAt) },
                  { label: 'Completed', value: dateTime(run.completedAt) },
                  {
                    label: 'Duration',
                    value:
                      run.durationMs == null
                        ? 'N/A'
                        : (run.durationMs / 1000).toFixed(2) + ' s',
                  },
                  {
                    label: 'Cases completed',
                    value: run.completedCases + ' / ' + run.totalCases,
                  },
                  {
                    label: 'Strict passes',
                    value: count(run, 'qualityPassed') + ' / ' + run.totalCases,
                  },
                  { label: 'Provider requests', value: run.requestCount },
                  {
                    label: 'Provider errors',
                    value: count(run, 'providerErrorCases'),
                  },
                  { label: 'Skipped cases', value: count(run, 'skippedCases') },
                  {
                    label: 'Failure',
                    value: human(run.failureCode, 'None recorded'),
                  },
                ]}
              />
            </div>
          </Card>
          <Card title="Quality metrics" icon="overview">
            <div className="card-body">
              <p className="hint">
                Each fraction shows passed checks over applicable checks. N/A
                means no applicable checks were recorded.
              </p>
              {!!comparable.length && (
                <label className="compare-field">
                  Compare with a run from the same dataset revision and
                  inference mode
                  <select
                    value={compared}
                    onChange={(event) => setCompared(event.target.value)}
                  >
                    <option value="">Show this run only</option>
                    {comparable.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.model} · {dateTime(item.startedAt)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <Feedback error={peerCases.error} retry={peerCases.reload} />
              {candidate && peerCases.pending && (
                <Loading label="Checking comparison cases…" />
              )}
              {candidate && caseIds && peerIds && !matchingCases && (
                <p className="hint">
                  Comparison requires matching case identifiers.
                </p>
              )}
              <div className="metrics">
                {metrics.map(([key, label]) => (
                  <div className="metric" key={key}>
                    <h3>{label}</h3>
                    <div>
                      <MetricValue value={run.metrics?.[key]} />
                    </div>
                    {other && (
                      <div className="metric-peer">
                        <span>Compared run</span>
                        <MetricValue value={other.metrics?.[key]} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </Card>
          <Card
            title="Case results"
            icon="actions"
            aside={
              cases.data && (
                <span className="muted">
                  {cases.data.cases.length} recorded
                </span>
              )
            }
          >
            <Feedback error={cases.error} retry={cases.reload} />
            {cases.pending && !cases.data && (
              <Loading label="Loading case results…" />
            )}
            {cases.data &&
              (cases.data.cases.length ? (
                <div className="cases">
                  {cases.data.cases.map((entry) => (
                    <CaseDetails
                      key={entry.caseId}
                      entry={entry}
                      official={run.dataset === 'official'}
                    />
                  ))}
                </div>
              ) : (
                <Empty title="No case results recorded" />
              ))}
          </Card>
        </>
      )}
    </>
  );
}
