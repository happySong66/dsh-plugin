import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { initial, control, step, outcome, block, scheduleAutoRecovery, dueAutoRecovery } from '../src/engine.js';
import { editTask, setQueueModel, removeTask } from '../src/index.js';
const tasks = ['A', 'B'].map((id) => ({ id, prompt: '检查' }));
const api = {
  busy: () => false,
  create: (id) => id,
  send: () => {},
  resume: () => {},
  outcome: () => 'done',
  evidence: () => null,
};
const tick = (q, overrides) => step(q, { ...api, ...overrides }, () => {});
test('独立会话、暂停和恢复', async () => {
  const q = initial({ tasks });
  control(q, 'start');
  await tick(q, { busy: () => true });
  assert.equal(q.phase, 'ready');
  await tick(q);
  control(q, 'pause');
  await tick(q);
  await tick(q);
  assert.equal(q.cursor, 1);
  assert.equal(q.phase, 'ready');
  control(q, 'start');
  await tick(q);
  await tick(q);
  assert.equal(q.phase, 'done');
  assert.notEqual(q.history[0].session, q.history[1].session);
});
test('拒绝重复编号和越界路径', () => {
  assert.throws(() => initial({ tasks: [...tasks, tasks[0]] }));
  assert.throws(() => initial({ tasks: [{ ...tasks[0], evidence: '../file' }] }));
});
test('截断和错误编号不能推进', () => {
  const events = [
    { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'FLOW_DONE A' }] } } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ];
  assert.equal(outcome(events, 'A'), 'done');
  assert.notEqual(outcome(events, 'B'), 'done');
  events[1].data.reason.kind = 'abort';
  assert.notEqual(outcome(events, 'A'), 'done');
});
test('旧证据拦截和指定编号重试', async () => {
  const q = initial({ tasks: [{ ...tasks[0], evidence: 'result.md' }] });
  control(q, 'start');
  await tick(q, { evidence: () => 1 });
  await assert.rejects(tick(q, { evidence: () => 1 }), /没有变化/);
  block(q, '旧文件');
  assert.throws(() => control(q, 'retry', 'B'));
  control(q, 'retry', 'A');
  await tick(q);
  await tick(q, { evidence: () => 2 });
  assert.equal(q.phase, 'done');
});
test('重试沿用原会话，不新建会话也不重置证据基线', async () => {
  const q = initial({ tasks: [{ ...tasks[0], evidence: 'result.md' }] });
  let creates = 0;
  const create = (id) => {
    creates++;
    return `session-${id}`;
  };
  control(q, 'start');
  await tick(q, { create, evidence: () => 1 });
  const session = q.session;
  const baseline = q.before;
  assert.equal(q.phase, 'running');
  assert.equal(session, `session-${q.request}`);

  block(q, 'Error: 会话中止或截断');
  const resumed = [];
  control(q, 'retry', 'A');
  assert.equal(q.session, session);
  await tick(q, {
    create: () => {
      throw Error('重试不应新建会话');
    },
    resume: (...args) => resumed.push(args),
  });
  assert.equal(q.phase, 'running');
  assert.equal(q.session, session);
  assert.equal(q.before, baseline);
  assert.equal(creates, 1);
  assert.equal(resumed.length, 1);
  assert.equal(resumed[0][0], session);
  assert.match(resumed[0][3], /继续当前编号 A/);
  assert.match(resumed[0][3], /FLOW_DONE A/);

  await tick(q, { evidence: () => 2 });
  assert.equal(q.phase, 'done');
  assert.equal(q.cursor, 1);
  assert.equal(q.history[0].session, session);
});
test('没有原会话时重试仍创建新会话', async () => {
  const q = initial({ tasks });
  block(q, '派发中断');
  control(q, 'retry', 'A');
  await tick(q);
  assert.equal(q.phase, 'running');
  assert.ok(q.session);
});
test('T25A 验收失败后的重试把失败摘要发回原会话修复', async () => {
  const q = initial({ tasks });
  Object.assign(q, {
    phase: 'blocked',
    enabled: false,
    session: 'session-old',
    submit: { index: 0, stage: 'verify', failure: 'Diff in crates/pf-nodes/src/nodes/http.rs:599:\nlet-chain' },
  });
  control(q, 'retry', 'A');
  const calls = [];
  await tick(q, { resume: (...args) => calls.push(args) });
  assert.equal(q.phase, 'running');
  assert.equal(q.session, 'session-old');
  assert.equal(q.submit.failure, undefined);
  assert.equal(calls.length, 1);
  assert.match(calls[0][3], /自动验收没有通过/);
  assert.match(calls[0][3], /crates\/pf-nodes\/src\/nodes\/http\.rs:599/);
  assert.match(calls[0][3], /FLOW_DONE A/);
});
test('block 保留错误尾部，不截掉真正的失败用例', () => {
  const q = initial({ tasks });
  block(q, '命令失败：cargo test\n' + '旧的编译输出\n'.repeat(500) + 'test result: FAILED 本次真正失败');
  assert.match(q.error, /命令失败：cargo test/);
  assert.match(q.error, /本次真正失败/);
});
test('T25A review/verify 失败后自动排下一次恢复，到点才解除 blocked', () => {
  const q = initial({ tasks });
  Object.assign(q, {
    workflow: 't25a',
    phase: 'blocked',
    enabled: false,
    error: 'Diff...',
    submit: { index: 0, stage: 'verify', failure: 'Diff...' },
  });
  assert.equal(scheduleAutoRecovery(q, true, 1000), true);
  assert.equal(q.autoRetry.attempts, 1);
  assert.equal(q.autoRetry.at, 11000);
  assert.equal(dueAutoRecovery(q, 10999), false);
  assert.equal(dueAutoRecovery(q, 11000), true);
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, true);
  assert.equal(q.error, undefined);
  assert.equal(q.autoRetry.at, undefined);
});
test('自动恢复有上限；用户暂停过或普通队列不自动重试', () => {
  const q = initial({ tasks });
  Object.assign(q, { workflow: 't25a', submit: { index: 0, stage: 'verify' } });
  assert.equal(scheduleAutoRecovery(q, false, 1000), false);
  let now = 1000;
  for (let i = 0; i < 5; i++) {
    assert.equal(scheduleAutoRecovery(q, true, now), true);
    now += 1_000_000;
  }
  assert.equal(scheduleAutoRecovery(q, true, now), false);
  assert.equal(q.autoRetry.exhausted, true);
  assert.match(q.error, /自动恢复已连续尝试 5 次/);
  assert.equal(callForOtherWorkflow(), false);
  function callForOtherWorkflow() {
    const other = initial({ tasks });
    return scheduleAutoRecovery(other, true, now);
  }
});
test('中断派发不会自动重发', async () => {
  const q = initial({ tasks });
  control(q, 'start');
  await assert.rejects(
    tick(q, {
      send: () => {
        throw Error('失联');
      },
    }),
  );
  await assert.rejects(tick(q), /派发未完成/);
});

test('每项任务可携带模型与访问权限', () => {
  const q = initial({
    tasks: [
      {
        id: 'M',
        prompt: '检查',
        modelSelection: { provider: 'p', model: 'm', reasoningEffort: 'low' },
        permission: 'danger-full-access',
      },
    ],
  });
  assert.deepEqual(q.tasks[0].modelSelection, { provider: 'p', model: 'm', reasoningEffort: 'low' });
  assert.equal(q.tasks[0].permission, 'danger-full-access');
  assert.throws(() => initial({ tasks: [{ id: 'X', prompt: 'x', modelSelection: { provider: 'p' } }] }));
  assert.throws(() => initial({ tasks: [{ id: 'X', prompt: 'x', permission: '' }] }));
});

test('未开始的任务及中止队列的当前任务可以编辑，并保留顺序', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fq-edit-'));
  const ws = { id: 'edit-test', path: dir };
  const file = path.join(os.homedir(), '.dsh', 'flow-queue', createHash('sha256').update(dir).digest('hex') + '.json');
  const q = initial({
    tasks: [
      { id: 'A', prompt: '已完成' },
      { id: 'B', prompt: '正在执行' },
      {
        id: 'C',
        prompt: '旧提示',
        evidence: 'old.md',
        modelSelection: { provider: 'p', model: 'm' },
        permission: 'workspace-write',
      },
    ],
  });
  Object.assign(q, { cursor: 1, phase: 'blocked', enabled: false, root: dir });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(q));
  try {
    editTask(ws, 2, {
      title: '新标题',
      prompt: '新提示',
      evidence: 'new.md',
      modelSelection: { provider: 'q', model: 'n', reasoningEffort: 'low' },
      permission: 'read-only',
    });
    let next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.cursor, 1);
    assert.equal(next.phase, 'blocked');
    assert.equal(next.tasks[2].title, '新标题');
    assert.equal(next.tasks[2].prompt, '新提示');
    assert.deepEqual(next.tasks[2].modelSelection, { provider: 'q', model: 'n', reasoningEffort: 'low' });
    assert.equal(next.tasks[2].permission, 'read-only');
    editTask(ws, 2, { title: null, evidence: null, modelSelection: null, permission: null });
    next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.tasks[2].title, '新提示');
    assert.equal(next.tasks[2].evidence, undefined);
    assert.equal(next.tasks[2].modelSelection, undefined);
    assert.equal(next.tasks[2].permission, undefined);
    editTask(ws, 1, { prompt: '当前可以改' });
    next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.tasks[1].prompt, '当前可以改');
    assert.throws(() => editTask(ws, 0, { prompt: '已完成不能改' }), /已完成/);
    next.phase = 'running';
    next.enabled = true;
    fs.writeFileSync(file, JSON.stringify(next));
    assert.throws(() => editTask(ws, 1, { prompt: '运行中不能改' }), /只能编辑/);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('可以设置和清除本次队列的默认模型', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fq-queue-model-'));
  const ws = { id: 'queue-model-test', path: dir };
  const file = path.join(os.homedir(), '.dsh', 'flow-queue', createHash('sha256').update(dir).digest('hex') + '.json');
  const q = initial({ tasks });
  Object.assign(q, { root: dir });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(q));
  try {
    setQueueModel(ws, { provider: 'p', model: 'm', reasoningEffort: 'low' });
    let next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(next.modelSelection, { provider: 'p', model: 'm', reasoningEffort: 'low' });
    setQueueModel(ws, null);
    next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.modelSelection, undefined);
    assert.throws(() => setQueueModel(ws, { provider: 'p' }), /模型选择无效/);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('可删除等待中的任务以及中止队列的当前任务', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-fq-remove-'));
  const ws = { id: 'remove-test', path: dir };
  const file = path.join(os.homedir(), '.dsh', 'flow-queue', createHash('sha256').update(dir).digest('hex') + '.json');
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'a' },
      { id: 'B', prompt: 'b' },
      { id: 'C', prompt: 'c' },
    ],
  });
  Object.assign(q, {
    cursor: 1,
    phase: 'running',
    enabled: true,
    root: dir,
    session: 's',
    submit: { index: 1 },
    before: 'x',
    error: 'e',
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(q));
  try {
    removeTask(ws, 2);
    let next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(
      next.tasks.map((task) => task.id),
      ['A', 'B'],
    );
    assert.equal(next.cursor, 1);
    assert.equal(next.phase, 'running');
    assert.throws(() => removeTask(ws, 1), /只能删除/);
    next.phase = 'blocked';
    next.enabled = false;
    next.submit = { index: 1 };
    next.session = 's';
    fs.writeFileSync(file, JSON.stringify(next));
    removeTask(ws, 1);
    next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(
      next.tasks.map((task) => task.id),
      ['A'],
    );
    assert.equal(next.cursor, 1);
    assert.equal(next.phase, 'done');
    assert.equal(next.enabled, false);
    assert.equal(next.session, undefined);
    assert.equal(next.submit, undefined);
    assert.equal(next.error, undefined);
    assert.throws(() => removeTask(ws, 0), /已完成的队列/);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
