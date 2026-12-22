import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, completedIds, selectNext } from '../src/engine.js';
import { migrateLegacy, upgradeQueue } from '../src/migrate.js';
import { publicQueue } from '../src/index.js';
import { policy } from '../src/recovery.js';

const tasks = ['A', 'B', 'C'].map((id) => ({ id, title: '任务 ' + id, prompt: '完成 ' + id, evidence: id + '.md' }));
function legacy(overrides = {}) {
  return {
    ...initial({ tasks, rules: '遵守项目规范' }),
    root: '/tmp/demo',
    workflow: 't25a',
    modelSelection: { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' },
    ...overrides,
  };
}

test('0.2.x 阻塞队列迁移：保留任务、历史、基线、会话、恢复现场与原有严格行为', () => {
  const input = legacy({
    phase: 'blocked',
    cursor: 2,
    history: [
      { id: 'A', session: 'sA', finished: 11 },
      { id: 'B', session: 'sB', finished: 22 },
    ],
    session: 's-current',
    request: 'old-request',
    before: 'old-baseline',
    error: 'Error: 会话中止或截断',
  });
  const q = migrateLegacy(input, 1000);
  assert.equal(q.formatVersion, 2);
  assert.equal(q.tasks.length, 3);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[1].state, 'done');
  assert.equal(q.tasks[2].state, 'deferred');
  assert.equal(q.tasks[2].suspend.reason, 'legacy_blocked');
  assert.equal(q.tasks[2].prompt, '完成 C');
  assert.equal(q.rules, '遵守项目规范');
  assert.equal(q.phase, 'blocked');
  assert.equal(q.enabled, false);
  assert.equal(q.cursor, 2);
  assert.deepEqual(q.history, input.history);
  assert.equal(q.session, 's-current');
  assert.equal('request' in q, false);
  assert.equal(q.before, 'old-baseline');
  assert.equal(q.error, 'Error: 会话中止或截断');
  assert.deepEqual(q.modelSelection, { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' });
  assert.deepEqual(q.migratedFrom, { workflow: 't25a', at: 1000, completed: 2, total: 3 });
  assert.equal('workflow' in q, false);
  assert.equal('submit' in q, false);
  assert.equal(q.confirmation.enabled, false, '旧队列升级保持原有行为');
  assert.equal(q.confirmation.formatTolerance, false);
  assert.equal(q.unattended.enabled, false);
  assert.equal(q.unattended.allowCloud, false);
  assert.deepEqual(q.unattended.fallbacks, []);
  assert.equal(publicQueue(q).legacy, false);
  assert.equal(publicQueue(q).migratedFrom.completed, 2);
  // Suspended current item does not count as completed from cursor prefix.
  assert.deepEqual([...completedIds(q)].sort(), ['A', 'B']);
  assert.equal(selectNext(q), -1);
  assert.equal(q.phase, 'halted');
});

test('0.2.x 运行中或待派发队列迁移时安全停下，不自动重发；暂停保持暂停，完成保持完成', () => {
  for (const overrides of [
    { phase: 'running', enabled: true, cursor: 1, history: [{ id: 'A', session: 'sA', finished: 11 }] },
    { phase: 'creating', enabled: true, cursor: 1, history: [{ id: 'A', session: 'sA', finished: 11 }] },
    { phase: 'ready', enabled: true, cursor: 1, history: [{ id: 'A', session: 'sA', finished: 11 }] },
  ]) {
    const q = migrateLegacy(legacy({ ...overrides, session: 's1', before: 'base' }));
    assert.equal(q.phase, 'blocked');
    assert.equal(q.enabled, false);
    assert.match(q.error, /安全暂停/);
    assert.equal(q.session, 's1');
    assert.equal(q.before, 'base');
    assert.equal(q.cursor, 1);
    assert.equal(q.tasks[1].state, 'deferred');
  }
  const paused = migrateLegacy(
    legacy({ phase: 'ready', enabled: false, cursor: 1, history: [{ id: 'A', finished: 1 }] }),
  );
  assert.equal(paused.phase, 'ready');
  assert.equal(paused.enabled, false);
  assert.equal(paused.cursor, 1);
  assert.equal(paused.tasks[0].state, 'done');
  assert.equal(paused.tasks[1].state, 'pending');

  const done = migrateLegacy(
    legacy({
      phase: 'done',
      cursor: 3,
      history: tasks.map((task, i) => ({ id: task.id, session: 's' + i, finished: i + 1 })),
      session: 'old',
      before: 'base',
      error: 'old error',
    }),
  );
  assert.equal(done.phase, 'done');
  assert.equal(done.enabled, false);
  assert.equal(done.cursor, 3);
  assert.equal(done.error, undefined);
  assert.equal(done.session, undefined);
  assert.equal(done.before, undefined);
  assert.equal(done.migratedFrom.completed, 3);
  assert.ok(done.tasks.every((task) => task.state === 'done'));
});

test('仅有 submit 阶段或缺失历史前缀的旧队列也能迁移，无法解析的旧队列不改写', () => {
  const q = migrateLegacy(
    legacy({
      workflow: undefined,
      submit: { stage: 'review', failure: 'failed' },
      phase: 'blocked',
      cursor: 1,
      history: [],
      error: '验收失败',
    }),
  );
  assert.equal(q.phase, 'blocked');
  assert.equal(q.cursor, 1);
  assert.deepEqual(q.history, [{ id: 'A', finished: null }]);
  assert.equal(q.migratedFrom.workflow, null);
  assert.equal('submit' in q, false);
  assert.equal(migrateLegacy({ workflow: 'old', enabled: true, phase: 'running' }), null);
  assert.equal(migrateLegacy({ tasks, rules: '' }), null);
});

function oldQueue(overrides = {}) {
  return {
    tasks: ['A', 'B', 'C'].map((id) => ({ id, title: '任务 ' + id, prompt: '完成 ' + id })),
    rules: '旧规则',
    root: '/tmp/demo',
    cursor: 0,
    enabled: false,
    phase: 'ready',
    history: [],
    retry: policy({ maxAttempts: 4, delaysSeconds: [7] }),
    modelSelection: { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' },
    ...overrides,
  };
}

test('0.3.3 队列升级：已完成 ID、任务原文、设置、暂停/阻塞、恢复次数与在途会话保留；不新增云端授权', () => {
  const old = oldQueue({
    cursor: 2,
    phase: 'blocked',
    enabled: false,
    history: [
      { id: 'A', session: 'sA', finished: 11, log: [{ time: 1, session: 'sA', action: '验收通过' }] },
      { id: 'B', session: 'sB', finished: 22 },
    ],
    session: 's-current',
    request: 'req-old',
    before: 'old-baseline',
    error: '旧错误',
    recovery: { attempts: 2, failures: 1, replacements: 1, at: 9999, strategy: 'resume', log: [] },
    confirmation: { enabled: true, formatTolerance: true, timeoutSeconds: 10, maxAttempts: 1 },
    unattended: { enabled: true, allowCloud: true, dailyCloudLimit: 50, fallbacks: [] },
  });
  const q = upgradeQueue(old, 5000);
  assert.equal(q.formatVersion, 2);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[1].state, 'done');
  assert.equal(q.tasks[2].state, 'deferred');
  assert.equal(q.tasks[2].suspend.reason, 'legacy_blocked');
  assert.equal(q.cursor, 2);
  assert.equal(q.phase, 'blocked');
  assert.equal(q.enabled, false);
  assert.equal(q.history.length, 2);
  assert.equal(q.rules, '旧规则');
  assert.deepEqual(q.retry, policy({ maxAttempts: 4, delaysSeconds: [7] }));
  assert.equal(q.confirmation.enabled, false, '旧设置不自动开启补询');
  assert.equal(q.confirmation.formatTolerance, false);
  assert.equal(q.unattended.enabled, false, '旧设置不自动开启无人值守');
  assert.equal(q.unattended.allowCloud, false, '不新增云端授权');
  assert.deepEqual(q.unattended.fallbacks, []);
  assert.equal(q.session, 's-current');
  assert.equal(q.request, 'req-old');
  assert.equal(q.before, 'old-baseline');
  assert.equal(q.error, '旧错误');
  assert.deepEqual(q.recovery, old.recovery);
  assert.deepEqual(q.modelSelection, { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' });
  assert.equal(q.upgradedFrom.version, '0.3.3');
  assert.equal(q.upgradedFrom.completed, 2);
  assert.equal(q.upgradedFrom.total, 3);
  assert.deepEqual([...completedIds(q)].sort(), ['A', 'B'], '挂起项不因游标被计为完成');
  assert.equal(publicQueue(q).summary.deferred, 1);
  assert.equal(publicQueue(q).summary.done, 2);
  // Already v2 returns null; 0.2.x handled by migrateLegacy.
  assert.equal(upgradeQueue(q, 6000), null);
  assert.equal(upgradeQueue(legacy(), 6000), null);
  assert.equal(upgradeQueue({ tasks: [{ id: 'X' }] }, 1), null);
});

test('0.3.3 无历史时按旧游标前缀计完成；在途 running 保留观察不自动派发下一项；派发中安全暂停', () => {
  const prefix = upgradeQueue(oldQueue({ cursor: 1, phase: 'ready', enabled: false, history: [] }), 100);
  assert.deepEqual([...completedIds(prefix)], ['A']);
  assert.equal(prefix.tasks[0].state, 'done');
  assert.equal(prefix.tasks[1].state, 'pending');
  assert.equal(prefix.phase, 'ready');
  assert.equal(prefix.enabled, false);

  const running = upgradeQueue(
    oldQueue({
      cursor: 1,
      phase: 'running',
      enabled: true,
      history: [{ id: 'A', session: 'sA', finished: 1 }],
      session: 's-live',
      request: 'req-live',
      sent: true,
      dispatch: { from: 3, pending: false, progress: 77, seq: 4 },
      settings: { model: { provider: 'p', model: 'm' }, permission: 'read-only' },
    }),
    200,
  );
  assert.equal(running.phase, 'running');
  assert.equal(running.enabled, false, '在途会话继续观察，但不自动派发下一项');
  assert.equal(running.tasks[1].state, 'running');
  assert.equal(running.session, 's-live');
  assert.deepEqual(running.dispatch, { from: 3, pending: false, progress: 77, seq: 4 });
  assert.deepEqual(running.settings, { model: { provider: 'p', model: 'm' }, permission: 'read-only' });

  for (const phase of ['creating', 'replacing']) {
    const q = upgradeQueue(
      oldQueue({
        cursor: 1,
        phase,
        enabled: true,
        history: [{ id: 'A', session: 'sA', finished: 1 }],
        session: 's-mid',
        request: 'req-mid',
        dispatch: { from: 1, pending: true, progress: 5 },
        recovery: { attempts: 3, failures: 2, replacements: 1, at: 111, strategy: 'create', log: [] },
        error: 'previous',
      }),
      300,
    );
    assert.equal(q.phase, 'blocked');
    assert.equal(q.enabled, false);
    assert.match(q.error, /安全暂停/);
    assert.match(q.error, /previous/);
    assert.equal(q.session, 's-mid');
    assert.equal(q.request, 'req-mid');
    assert.equal(q.tasks[1].state, 'deferred');
    assert.equal(q.tasks[1].suspend.reason, 'upgrade_inflight');
    assert.deepEqual(q.recovery.attempts, 3);
    assert.equal(q.dispatch.pending, true);
  }

  const waiting = upgradeQueue(
    oldQueue({
      cursor: 1,
      phase: 'retry_wait',
      enabled: true,
      history: [{ id: 'A', session: 'sA', finished: 1 }],
      session: 's-wait',
      recovery: { attempts: 2, failures: 1, replacements: 0, at: 12345, strategy: 'resume', log: [] },
    }),
    400,
  );
  assert.equal(waiting.phase, 'retry_wait');
  assert.equal(waiting.enabled, false, '升级时不自动触发等待中的恢复');
  assert.equal(waiting.pausedBy, 'user');
  assert.equal(waiting.recovery.at, 12345);
  assert.equal(waiting.tasks[1].state, 'recovering');
  assert.equal(waiting.tasks[1].generation, 2);
  assert.equal(waiting.session, 's-wait');
});
