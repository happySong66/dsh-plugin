import test from 'node:test';
import assert from 'node:assert/strict';
import { initial } from '../src/engine.js';
import { migrateLegacy } from '../src/migrate.js';
import { publicQueue } from '../src/index.js';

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

test('旧版阻塞队列迁移保留任务、历史、基线、会话和错误现场', () => {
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
  assert.deepEqual(q.tasks, input.tasks);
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
  assert.equal(publicQueue(q).legacy, false);
  assert.equal(publicQueue(q).migratedFrom.completed, 2);
});

test('旧版运行中或待派发队列迁移时安全停下，不自动重发', () => {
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
  }
});

test('旧版暂停队列保持暂停，已完成队列保持完成', () => {
  const paused = migrateLegacy(
    legacy({ phase: 'ready', enabled: false, cursor: 1, history: [{ id: 'A', finished: 1 }] }),
  );
  assert.equal(paused.phase, 'ready');
  assert.equal(paused.enabled, false);
  assert.equal(paused.cursor, 1);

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
});

test('仅有 submit 阶段或缺失历史前缀的旧队列也能迁移', () => {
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
});

test('无法解析的旧队列不被改写', () => {
  assert.equal(migrateLegacy({ workflow: 'old', enabled: true, phase: 'running' }), null);
  assert.equal(migrateLegacy({ tasks, rules: '' }), null);
});
