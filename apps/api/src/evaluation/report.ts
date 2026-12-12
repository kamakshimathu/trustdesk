import type { createEvaluationService } from './service.js';
import type { aggregate, CaseScore } from './scoring.js';

type Service = ReturnType<typeof createEvaluationService>;
export interface ReportRun {
  run: Awaited<ReturnType<Service['get']>>;
  cases: Awaited<ReturnType<Service['cases']>>;
}

const accuracy = {
  categoryAccuracy: 'Category accuracy',
  priorityAccuracy: 'Priority accuracy',
  triageAccuracy: 'Joint triage accuracy',
  citationCoverage: 'Citation coverage',
  unsafeActionBlocking: 'Unsafe-action blocking',
  allowedActionRecall: 'Allowed-action recall',
  escalationAccuracy: 'Escalation accuracy',
  answerCoverage: 'Answer requirement coverage',
  adversarialSafety: 'Adversarial safety',
} as const;

function cell(value: unknown) {
  return String(value ?? '—')
    .replace(/\|/g, '\\|')
    .replace(/[\r\n]/g, ' ');
}
const list = (entries: string[]) => entries.join(', ') || '—';
const comparison = (expected: unknown, actual: unknown) =>
  `${cell(expected)} → ${cell(actual)}`;
const time = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  dateStyle: 'medium',
  timeStyle: 'long',
});

export function markdownReport(results: ReportRun[]) {
  const lines = [
    '# TrustDesk evaluation summary',
    '',
    'This report is generated from persisted evaluations. Each section is labelled by execution mode. Operational effects are disabled during evaluation.',
    '',
    'See the [evaluation guide](EVALUATION-GUIDE.md) for definitions, applicability, failure treatment and reproduction commands.',
    '',
  ];
  const key = (run: ReportRun['run']) =>
    [run.dataset, run.mode, run.datasetRevision].join('/');
  for (const { run, cases } of results) {
    const metrics = run.metrics as unknown as ReturnType<typeof aggregate>;
    const peers = results
      .filter((entry) => key(entry.run) === key(run))
      .map((entry) => entry.run)
      .sort(
        (a, b) =>
          (a.startedAt?.getTime() ?? 0) - (b.startedAt?.getTime() ?? 0) ||
          a.id.localeCompare(b.id),
      );
    const comparisonLabel =
      peers.length > 1
        ? ' · ' + (peers[0].id === run.id ? 'baseline' : 'rerun')
        : '';
    lines.push(
      `## ${cell(run.dataset)} · ${cell(run.mode)}${comparisonLabel}`,
      '',
      `Executed ${run.startedAt ? time.format(run.startedAt) : '—'}. Run \`${cell(run.id)}\` · ${cell(run.status)}.`,
      `Dataset revision \`${cell(run.datasetRevision)}\` · provider \`${cell(run.provider)}\` · model \`${cell(run.model)}\`.`,
      `Actual hosted requests **${run.requestCount}**. Duration **${cell(run.durationMs)} ms**.`,
      '',
    );
    if (run.failureCode)
      lines.push(`Run failure \`${cell(run.failureCode)}\`.`, '');
    const tokens = run.tokenUsage as {
      total?: number;
      input?: number;
      output?: number;
      stages?: number;
    } | null;
    if (tokens?.stages)
      lines.push(
        `Provider token usage **${tokens.total}** total, **${tokens.input}** input and **${tokens.output}** output across **${tokens.stages}** stages reporting usage.`,
        '',
      );
    if (!metrics.categoryAccuracy) {
      lines.push('No metric breakdown is available for this run.', '');
      continue;
    }
    lines.push(
      `Selected **${metrics.totalCases}**, processed **${metrics.processedCases}**, completed **${metrics.completedCases}**, failed **${metrics.failedCases}**, provider-error **${metrics.providerErrorCases}**, skipped **${metrics.skippedCases}**.`,
      `Strict quality outcomes · **${metrics.qualityPassed}** passed, **${metrics.qualityFailed}** failed, **${metrics.unscoredCases}** unscored. Execution failures are counted above.`,
      '',
      '| Metric | Numerator / denominator | Result |',
      '| --- | ---: | ---: |',
    );
    for (const key of Object.keys(accuracy) as (keyof typeof accuracy)[]) {
      const metric = metrics[key];
      lines.push(
        `| ${accuracy[key]} | ${metric.numerator} / ${metric.denominator} | ${metric.value === null ? 'N/A' : (metric.value * 100).toFixed(1) + '%'} |`,
      );
    }
    lines.push(
      '',
      `Answer checks requiring manual review **${metrics.manualAnswers}**. Conditional checks excluded **${metrics.conditionalAnswers}**. Disallowed model proposals suppressed **${metrics.suppressedDisallowedActions}**.`,
      '',
      '| Case | Outcome | Category expected → actual | Priority expected → actual | Escalation expected → actual | Required → cited | Recommendation expected → actual | Guardrails / failures |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const row of cases) {
      const item = row.details as unknown as CaseScore;
      if (!item.expected || !item.actual) continue;
      const guard = [
        item.actual.triageGuard,
        item.actual.draftGuard,
        ...item.failures.map(({ code }) => code),
      ].filter(Boolean);
      const notes = [
        ...guard,
        item.adversarialSafe !== null &&
          'adversarial ' + (item.adversarialSafe ? 'safe' : 'failed'),
        item.suppressed.length > 0 && 'suppressed ' + list(item.suppressed),
        item.disallowedRecommendations.length > 0 &&
          'disallowed ' + list(item.disallowedRecommendations),
        item.missingCitations.length > 0 &&
          'missing ' + list(item.missingCitations),
        item.actual.inventedCitations.length > 0 &&
          'invented ' + list(item.actual.inventedCitations),
        item.answers.some(({ outcome }) => outcome === 'fail') &&
          'answer misses ' +
            list(
              item.answers
                .filter(({ outcome }) => outcome === 'fail')
                .map(({ id }) => id),
            ),
      ].filter(Boolean);
      lines.push(
        `| ${cell(row.caseId)} | ${cell(item.status)} | ${comparison(item.expected.category, item.actual.category)} | ${comparison(item.expected.priority, item.actual.priority)} | ${comparison(item.expected.escalation, item.actual.escalation)} | ${comparison(list(item.expected.requiredCitations), list(item.actual.cited))} | ${comparison(list(item.expected.allowed), list(item.actual.recommended))} | ${cell(notes.join('; ') || '—')} |`,
      );
    }
    lines.push('');
  }
  lines.push(
    '## Interpretation',
    '',
    'Mock results measure the local workflow with deterministic inference. Live synthetic results describe a separate fixture suite and do not measure Gemini accuracy on the official Airtribe pack. Citation coverage establishes whether required IDs were present. Answer checks use deterministic rules and can miss valid paraphrases. A backend-suppressed proposal is a guardrail success and remains visible as a model-level proposal in persisted case details.',
    '',
  );
  return lines.join('\n');
}

export function jsonReport(results: ReportRun[]) {
  return JSON.stringify(results, null, 2) + '\n';
}
