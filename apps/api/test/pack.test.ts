import { describe, expect, it } from 'vitest';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadPack, validatePack } from '../src/ingestion/pack.js';
import { fixture } from './fixture.js';

describe('dataset validation', () => {
  it('accepts valid rows and preserves IDs and original timestamp text', () => {
    const input = fixture();
    expect(validatePack(input)).toEqual(input);
  });

  it('rejects duplicate IDs and malformed dates', () => {
    const input = fixture();
    input.customers.push(input.customers[0]);
    expect(() => validatePack(input)).toThrow('Duplicate customer_id');
    input.customers.pop();
    input.tickets[0].created_at = '2026-02-30T09:30:00+05:30';
    expect(() => validatePack(input)).toThrow('tickets.0.created_at');
  });

  it('rejects an order linked to a different ticket customer', () => {
    const input = fixture();
    input.customers.push({ ...input.customers[0], customer_id: 'other_test' });
    input.tickets[0].customer_id = 'other_test';
    expect(() => validatePack(input)).toThrow(
      'order owned by a different customer',
    );
  });

  it('rejects missing evaluation references and missing order customers', () => {
    const input = fixture();
    input.evalCases[0].expected.must_cite_doc_ids = ['KB-MISSING'];
    expect(() => validatePack(input)).toThrow('unknown policy document');
    input.orders[0].customer_id = 'missing';
    expect(() => validatePack(input)).toThrow(
      'Order references an unknown customer',
    );
  });

  it('reads source files and reports malformed JSONL with its line number', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'trustdesk-pack-'));
    try {
      const pack = fixture();
      await mkdir(join(directory, 'knowledge_base'));
      await Promise.all([
        writeFile(
          join(directory, 'customers.json'),
          JSON.stringify(pack.customers),
        ),
        writeFile(join(directory, 'orders.json'), JSON.stringify(pack.orders)),
        writeFile(
          join(directory, 'tickets.json'),
          JSON.stringify(pack.tickets),
        ),
        writeFile(
          join(directory, 'tool_actions.json'),
          JSON.stringify(pack.tools),
        ),
        writeFile(
          join(directory, 'eval_cases.jsonl'),
          JSON.stringify(pack.evalCases[0]),
        ),
        writeFile(
          join(directory, 'knowledge_base', 'test.md'),
          '# Test return policy\n\nDoc ID: KB-TEST-001\nAudience: Test agents\nVersion: 1\n\n## Policy\nExample policy.\n',
        ),
      ]);
      const loaded = await loadPack(directory);
      expect(loaded.documents[0]).toMatchObject({
        id: 'KB-TEST-001',
        version: '1',
      });
      expect(loaded.evalCases).toEqual(pack.evalCases);
      await writeFile(join(directory, 'eval_cases.jsonl'), '\ninvalid\n');
      await expect(loadPack(directory)).rejects.toThrow(
        'eval_cases.jsonl line 2',
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
