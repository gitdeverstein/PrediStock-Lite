const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const i18nStub = require('./i18n-stub.cjs');

function load(relative, dependencies) {
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  const exports = {};
  new Function('require', 'exports', code)(name => name === 'i18next' ? i18nStub : dependencies(name), exports);
  return exports;
}
const overview = load('src/lib/models-overview.ts', () => { throw new Error('unexpected import'); });

const PAYLOAD = {
  run: {
    id: 'run-1', status: 'PARTIAL', created_at: '2026-12-12T10:00:00Z', completed_at: '2026-12-12T10:00:09Z', duration_seconds: 9,
    horizon: 30, evaluation_start: '2026-11-12', evaluation_end: '2026-12-11', evaluation_days: 30,
    products_total: 30, products_evaluated: 25, products_failed: 5,
    failures: [{ product_id: 7, name: 'Riz', reason: 'no_history' }, { product_id: 8, name: 'Sucre', reason: 'weird' }],
    failures_truncated: false,
  },
  last_attempt: { status: 'FAILED', created_at: '2026-12-12T11:00:00Z', completed_at: '2026-12-12T11:00:02Z' },
  reliability: { level: 'watch', reason: 'within_threshold', wape: 0.4, naive_wape: 0.9, window_sales: 120, error_per_product_day: 2.5, products_measured: 25 },
  algorithms: [
    { name: 'Ridge', wape: 0.4, mae: 1, rmse: 2, mape: 10, score: 0.3, products: 25, chosen_count: 25, is_best: true },
    { name: 'Broken' }, 'not an algorithm', { wape: 0.1 },
  ],
  thresholds: { reliable_max: 0.3, watch_max: 0.5, min_sales: 20 },
};

test('a full overview keeps the run, the verdict, the algorithms and the thresholds', () => {
  const data = overview.parseOverview(PAYLOAD);
  assert.equal(data.run.productsEvaluated, 25);
  assert.equal(data.run.productsTotal, 30);
  assert.equal(data.run.evaluationDays, 30);
  assert.equal(data.reliability.level, 'watch');
  assert.equal(data.reliability.errorPerProductDay, 2.5);
  assert.deepEqual(data.thresholds, { reliableMax: 0.3, watchMax: 0.5, minSales: 20 });
  assert.equal(data.algorithms.length, 2, 'only entries with a name survive');
  assert.equal(data.algorithms[0].chosenCount, 25);
  assert.equal(data.algorithms[0].isBest, true);
  assert.equal(data.algorithms[1].wape, null);
});

test('failure reasons are coded: an unknown one becomes "other"', () => {
  const data = overview.parseOverview(PAYLOAD);
  assert.deepEqual(data.run.failures.map(item => item.reason), ['no_history', 'other']);
  assert.equal(data.run.failures[0].name, 'Riz');
});

test('missing, empty or malformed payloads degrade to an empty overview, never an exception', () => {
  for (const payload of [undefined, null, 'x', 42, [], {}, { run: 'x', reliability: { level: 'sparkly' }, algorithms: 'nope', thresholds: [] }]) {
    const data = overview.parseOverview(payload);
    assert.equal(data.run, null);
    assert.equal(data.reliability, null);
    assert.deepEqual(data.algorithms, []);
    assert.equal(data.thresholds.reliableMax, 0.3);
  }
});

test('a run without an id or a date is ignored; negative and non-finite counts become zero', () => {
  assert.equal(overview.parseOverview({ run: { id: 'x' } }).run, null);
  const run = overview.parseOverview({ run: { id: 'x', created_at: '2026-12-12T10:00:00Z', products_total: -4, products_evaluated: 'many', products_failed: Infinity } }).run;
  assert.deepEqual([run.productsTotal, run.productsEvaluated, run.productsFailed], [0, 0, 0]);
});

test('each level has a tone, and uncertain levels are neutral', () => {
  const tones = Object.fromEntries(overview.RELIABILITY_LEVELS.map(level => [level, overview.levelTone(level)]));
  assert.deepEqual(tones, { reliable: 'success', watch: 'warning', unreliable: 'danger', indicative: 'neutral', unavailable: 'neutral' });
});

test('a failed last attempt is flagged only when it is newer than the run on screen', () => {
  const base = overview.parseOverview(PAYLOAD);
  assert.equal(overview.lastAttemptFailed(base), true);
  const older = { ...base, lastAttempt: { ...base.lastAttempt, createdAt: '2026-12-12T09:00:00Z' } };
  assert.equal(overview.lastAttemptFailed(older), false);
  const noRun = { ...base, run: null };
  assert.equal(overview.lastAttemptFailed(noRun), true);
  assert.equal(overview.lastAttemptFailed({ ...base, lastAttempt: null }), false);
  assert.equal(overview.lastAttemptFailed({ ...base, lastAttempt: { ...base.lastAttempt, status: 'DONE' } }), false);
});

test('a running attempt newer than the run is reported', () => {
  const base = overview.parseOverview(PAYLOAD);
  assert.equal(overview.attemptRunning({ ...base, lastAttempt: { ...base.lastAttempt, status: 'RUNNING' } }), true);
  assert.equal(overview.attemptRunning(base), false);
});

test('training errors are classified: partial, failed with its reason, quota reached, other', () => {
  assert.deepEqual(overview.classifyTrainingError({ job: { status: 'PARTIAL', error: '' } }), { kind: 'partial' });
  assert.deepEqual(overview.classifyTrainingError({ job: { status: 'FAILED', error: 'Aucun historique' } }), { kind: 'failed', reason: 'Aucun historique' });
  assert.deepEqual(overview.classifyTrainingError({ job: { status: 'FAILED', error: '' } }), { kind: 'failed', reason: null });
  assert.deepEqual(overview.classifyTrainingError({ response: { status: 429 } }), { kind: 'throttled' });
  for (const error of [new Error('boom'), null, undefined, 'x', { response: { status: 500 } }]) {
    assert.deepEqual(overview.classifyTrainingError(error), { kind: 'other' });
  }
});

test('a job left in the queue for 30 s points at the background worker', () => {
  assert.equal(overview.queuedTooLong('QUEUED', 1000, 1000 + overview.QUEUE_HINT_AFTER_MS - 1), false);
  assert.equal(overview.queuedTooLong('QUEUED', 1000, 1000 + overview.QUEUE_HINT_AFTER_MS), true);
  assert.equal(overview.queuedTooLong('RUNNING', 1000, 999999), false);
  assert.equal(overview.queuedTooLong(null, 1000, 999999), false);
});

test('waitForJob reports each poll and throws a typed error that carries the job (partial vs failed)', async () => {
  const polls = [{ status: 'QUEUED', progress: 0, result: {} }, { status: 'PARTIAL', progress: 100, error: '', result: { message: 'Prévision incomplète.', errors: [1, 2] } }];
  const jobs = load('src/services/jobService.ts', name => {
    if (name === '@/lib/api-client') return { __esModule: true, default: { get: async () => ({ data: polls.shift() }), post: async () => ({ data: { job_id: 'j1' } }) }, apiFetch: async () => ({}) };
    if (name === 'sonner') return { toast: Object.assign(() => {}, { loading: () => {}, dismiss: () => {} }) };
    throw new Error(`unexpected import ${name}`);
  });
  const seen = [];
  const realSetTimeout = global.setTimeout;
  global.setTimeout = (fn) => realSetTimeout(fn, 0);
  try {
    await assert.rejects(jobs.runForecast(job => seen.push(job.status)), error => {
      assert.ok(error instanceof jobs.JobFailedError);
      assert.ok(error instanceof Error, 'still an Error for existing callers');
      assert.equal(error.job.status, 'PARTIAL');
      assert.deepEqual(overview.classifyTrainingError(error), { kind: 'partial' });
      return true;
    });
  } finally { global.setTimeout = realSetTimeout; }
  assert.deepEqual(seen, ['QUEUED', 'PARTIAL']);
});
