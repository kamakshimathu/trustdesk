import { lstat, writeFile } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadLocalEnv, parseConfig } from '../config.js';
import { createDatabase } from '../database.js';
import { HttpError } from '../http/errors.js';
import { createEvaluationService } from './service.js';
import { jsonReport, markdownReport } from './report.js';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

async function writeReport(
  path: string,
  extension: '.md' | '.json',
  body: string,
) {
  const destination = resolve(root, path);
  const pathParts = relative(root, destination).split(sep);
  if (
    !destination.endsWith(extension) ||
    isAbsolute(relative(root, destination)) ||
    pathParts[0] === '..' ||
    pathParts.some((part) => /(?:^|\.)env(?:\.|$)/i.test(part))
  ) {
    throw new HttpError(
      400,
      'INVALID_REPORT_PATH',
      'Choose a report file of the requested type within the project.',
    );
  }
  let current = root;
  for (const [index, part] of pathParts.entries()) {
    current = resolve(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new HttpError(
          400,
          'INVALID_REPORT_PATH',
          'Report paths cannot use symbolic links.',
        );
      }
    } catch (error) {
      if (
        index !== pathParts.length - 1 ||
        !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
      )
        throw error;
    }
  }
  await writeFile(destination, body, 'utf8');
}

async function main() {
  const { values } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      dataset: { type: 'string' },
      provider: { type: 'string' },
      case: { type: 'string', multiple: true },
      'allow-official-hosted': { type: 'boolean' },
      'export-run': { type: 'string', multiple: true },
      'mark-interrupted': { type: 'string' },
      report: { type: 'string' },
      json: { type: 'string' },
    },
  });
  if (values.help) {
    console.log(
      [
        'npm run eval -- [--dataset official|synthetic|regression] [--provider mock|gemini] [--case CASE_ID ...]',
        '                 [--report PATH] [--json PATH] [--allow-official-hosted]',
        'npm run eval -- --export-run RUN_ID [--export-run RUN_ID ...] [--report PATH] [--json PATH]',
        'npm run eval -- --mark-interrupted RUN_ID',
        'Defaults: official dataset and local mock provider. Exit codes: 0 completed evaluation or export;',
        '2 partial/failed evaluation; 1 command or configuration error. Quality misses are reported separately.',
      ].join('\n'),
    );
    return;
  }
  loadLocalEnv();
  const database = createDatabase(parseConfig(process.env).DATABASE_URL);
  const service = createEvaluationService(database, {
    officialHostedPermission: process.env.EVAL_ALLOW_OFFICIAL_HOSTED === 'true',
  });
  try {
    if (values['mark-interrupted']) {
      await service.markInterrupted(values['mark-interrupted']);
      console.log('Marked evaluation interrupted.');
      return;
    }
    let ids = values['export-run'];
    if (!ids) {
      if (
        values.provider === 'gemini' &&
        (values.dataset === 'synthetic' || values.dataset === 'regression')
      ) {
        console.log(
          JSON.stringify({
            credential_configured: process.env.GEMINI_API_KEY?.trim()
              ? 'YES'
              : 'NO',
          }),
        );
      }
      const job = await service.start({
        dataset: values.dataset,
        provider: values.provider,
        case_ids: values.case,
        allow_official_hosted: values['allow-official-hosted'],
      });
      ids = [job.id];
      const initial = await service.get(job.id);
      console.log(
        JSON.stringify({
          event: 'evaluation_started',
          id: job.id,
          dataset: initial.dataset,
          provider: initial.provider,
          model: initial.model,
          mode: initial.mode,
          totalCases: initial.totalCases,
        }),
      );
      const progress = setInterval(() => {
        void service
          .get(job.id)
          .then((run) =>
            console.log(
              JSON.stringify({
                event: 'evaluation_progress',
                id: job.id,
                processed: run.processedCases,
                total: run.totalCases,
              }),
            ),
          )
          .catch(() => undefined);
      }, 5000);
      progress.unref();
      try {
        await job.done;
      } finally {
        clearInterval(progress);
      }
      const completed = await service.get(job.id);
      console.log(
        JSON.stringify({
          event: 'evaluation_finished',
          id: completed.id,
          status: completed.status,
          requests: completed.requestCount,
          failure: completed.failureCode,
          metrics: completed.metrics,
        }),
      );
      if (completed.status !== 'succeeded') process.exitCode = 2;
    }
    const reports = await Promise.all(
      ids.map(async (id) => ({
        run: await service.get(id),
        cases: await service.cases(id),
      })),
    );
    if (values.report)
      await writeReport(values.report, '.md', markdownReport(reports));
    if (values.json)
      await writeReport(values.json, '.json', jsonReport(reports));
    if (values.report || values.json)
      console.log('Evaluation report exported.');
  } finally {
    await database.$disconnect();
  }
}

void main().catch((error) => {
  console.error(
    error instanceof HttpError
      ? `${error.code}: ${error.message}`
      : 'Evaluation command could not complete.',
  );
  process.exitCode = 1;
});
