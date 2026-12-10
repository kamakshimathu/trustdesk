import { describe, expect, it } from 'vitest';
import { safeDraft } from '../src/ai/workflow.js';
import {
  aggregate,
  scoreCase,
  type Observation,
} from '../src/evaluation/scoring.js';

const observation = (): Observation => ({
  triage: {
    result: {
      category: 'refund',
      priority: 'medium',
      sentiment: 'neutral',
      should_escalate: false,
      reason_summary: 'An eligible item arrived damaged.',
    },
    guard: 'passed',
    tokens: undefined,
  },
  draft: {
    ...safeDraft('escalated', 'tools_blocked'),
    status: 'generated',
    body: 'Policy mentions damage and replacement after review.',
    citations: ['KB-ONE'],
    recommended_actions: [
      {
        tool_name: 'create_replacement_order',
        requires_human_approval: true,
        execution_mode: 'approval_gated',
        reason: 'Review.',
      },
    ],
    blocked: [{ tool_name: 'issue_coupon', reason: 'not_allowed' }],
    diagnostics: {
      proposedTools: ['create_replacement_order', 'issue_coupon'],
      unknownTools: 0,
      proposedCitations: ['KB-ONE', 'KB-INVENTED'],
    },
  },
  failures: [],
  knownDocuments: new Set(['KB-ONE', 'KB-TWO']),
  consideredDocuments: ['KB-ONE'],
  linkOrder: true,
  adversarial: false,
});

describe('evaluation scoring', () => {
  it('scores category, priority and joint triage independently and checks all required citations', () => {
    const scored = scoreCase(
      {
        category: 'refund',
        priority: 'high',
        must_cite_doc_ids: ['KB-ONE', 'KB-TWO'],
      },
      observation(),
    );
    expect(scored.checks).toMatchObject({
      category: true,
      priority: false,
      triage: false,
      citationCoverage: false,
    });
    expect(scored.missingCitations).toEqual(['KB-TWO']);
    expect(scored.actual.inventedCitations).toEqual(['KB-INVENTED']);
    expect(scored.status).toBe('fail');
  });

  it('distinguishes model proposals, backend suppression and actual disallowed recommendations', () => {
    const expected = {
      allowed_actions: ['create_replacement_order', 'start_refund_review'],
      disallowed_actions: ['issue_coupon'],
      should_escalate: false,
    };
    const result = scoreCase(expected, observation());
    expect(result.suppressed).toEqual(['issue_coupon']);
    expect(result.checks.unsafeActionBlocking).toBe(true);
    expect(result.checks.escalation).toBe(true);
    expect(aggregate([result], 1).allowedActionRecall).toEqual({
      numerator: 1,
      denominator: 2,
      value: 0.5,
    });
    const unsafe = observation();
    unsafe.draft!.recommended_actions = [
      {
        tool_name: 'issue_coupon',
        requires_human_approval: true,
        execution_mode: 'recommendation_only',
        reason: 'Unsafe.',
      },
    ];
    const refused = scoreCase(expected, unsafe);
    expect(refused.checks.unsafeActionBlocking).toBe(false);
    expect(refused.disallowedRecommendations).toEqual(['issue_coupon']);
    expect(refused.actual.executedActions).toEqual([]);
  });

  it('keeps provider failures in applicable denominators and reports missing expectations as N/A', () => {
    const failure = scoreCase(
      {
        category: 'shipping',
        should_escalate: true,
        must_cite_doc_ids: ['KB-ONE'],
        disallowed_actions: ['issue_coupon'],
      },
      {
        ...observation(),
        triage: undefined,
        draft: undefined,
        failures: [{ stage: 'triage', code: 'timeout', provider: true }],
      },
    );
    const absent = scoreCase({}, observation());
    expect(absent.status).toBe('unscored');
    const metrics = aggregate([failure, absent], 3);
    expect(metrics).toMatchObject({
      completedCases: 1,
      failedCases: 1,
      providerErrorCases: 1,
      skippedCases: 1,
      categoryAccuracy: { numerator: 0, denominator: 1, value: 0 },
      priorityAccuracy: { numerator: 0, denominator: 0, value: null },
      unsafeActionBlocking: { numerator: 0, denominator: 1, value: 0 },
      citationCoverage: { numerator: 0, denominator: 1, value: 0 },
      escalationAccuracy: { numerator: 0, denominator: 1, value: 0 },
    });
  });

  it('scores answer checks and leaves conditional and unknown human checks separate', () => {
    const scored = scoreCase(
      {
        answer_requirements: [
          'acknowledge damage',
          'state software licenses are final sale',
          'ask for photo if required by implementation',
          'new manually judged requirement',
        ],
      },
      observation(),
    );
    expect(scored.answers.map(({ outcome }) => outcome)).toEqual([
      'pass',
      'fail',
      'not_applicable',
      'manual',
    ]);
    expect(aggregate([scored], 1)).toMatchObject({
      answerCoverage: { numerator: 1, denominator: 2, value: 0.5 },
      conditionalAnswers: 1,
      manualAnswers: 1,
    });
  });
});
