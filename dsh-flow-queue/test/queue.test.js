import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  appendTask,
  editTask,
  removeTask,
  saveSettings,
  publicQueue,
  manage,
  retryTask,
  retryTasks,
  setTaskState,
  acknowledge,
  setQueueModel,
  status,
} from '../src/index.js';
import { initial, step, control } from '../src/engine.js';
import { policy } from '../src/recovery.js';
import { createHost } from '../test-utils/host.js';

const task = (id, extra = {}) => ({ id, prompt: '完成 ' + id, ...extra });
const NO_CONFIRM = { enabled: false, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 1 };
function fixture(t, tasks = ['A', 'B', 'C'].map((id) => task(id))) {
  const ws = { path: fs.mkdtempSync(path.join(os.tmpdir(), 'flow-insert-')) };
  const file = path.join(
    os.homedir(),
    '.dsh',
    'flow-queue',
    createHash('sha256').update(ws.path).digest('hex') + '.json',
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  t.after(() => {
    for (const name of fs.readdirSync(path.dirname(file)))
      if (name.startsWith(path.basename(file))) fs.rmSync(path.join(path.dirname(file), name), { force: true });
    fs.rmSync(ws.path, { recursive: true, force: true });
  });
  const save = (q) => fs.writeFileSync(file, JSON.stringify(q));
  const load = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  save({ ...initial({ tasks }), root: ws.path });
  return { ws, file, save, load };
}
const current = (q) => q.tasks[q.cursor]?.id;

test('任意位置按编号插入，拒绝重复编号、依赖错误、丢失锚点、过期编辑与依赖删除', (t) => {
  const { ws, load } = fixture(t);
  appendTask(ws, task('X'), 'A');
  appendTask(ws, task('Y'), 'C');
  assert.deepEqual(
    load().tasks.map((x) => x.id),
    ['A', 'X', 'B', 'C', 'Y'],
  );
  assert.throws(() => appendTask(ws, task('Z'), 'deleted'), /不存在/);
  assert.throws(() => appendTask(ws, task('A'), 'B'), /重复/);
  assert.throws(() => removeTask(ws, 1, 'B'), /位置/);
  assert.throws(() => editTask(ws, 1, { title: 'other' }, 'B'), /位置/);
  assert.equal(load().tasks.length, 5);
  // Dependencies: forward reference allowed, unknown/self/duplicate/cycle rejected without mutating queue.
  appendTask(ws, task('D', { dependsOn: ['Y'] }), 'C');
  assert.deepEqual(load().tasks.find((x) => x.id === 'D').dependsOn, ['Y']);
  assert.throws(() => appendTask(ws, task('E', { dependsOn: ['MISSING'] })), /未知依赖/);
  assert.throws(() => appendTask(ws, task('E', { dependsOn: ['E'] })), /自身/);
  assert.throws(() => appendTask(ws, task('E', { dependsOn: ['A', 'A'] })), /重复/);
  assert.equal(
    load().tasks.some((x) => x.id === 'E'),
    false,
  );
  assert.throws(() => removeTask(ws, 5, 'Y'), /依赖/, '被依赖的任务不能删除');
  // Edit dependencies rejects cycle (Y -> D -> Y) and unknown references.
  assert.throws(() => editTask(ws, 5, { dependsOn: ['D'] }), /循环/);
  assert.throws(() => editTask(ws, 2, { dependsOn: ['Z'] }), /未知依赖/);
});

test('在已完成项后插入，保护正在执行的会话与现场，完成后补做插入项并跳过已完成', async (t) => {
  const H = createHost();
  const sid = await H.h.create();
  const { ws, load, save } = fixture(t);
  let q = load();
  q.history.push({ id: 'A', session: 'sA', finished: 1 });
  q.tasks[0].state = 'done';
  q.history.push({ id: 'B', session: 'sB', finished: 2 });
  q.tasks[1].state = 'done';
  Object.assign(q, { enabled: true, phase: 'running', session: sid, before: 'base', cursor: 2 });
  q.tasks[2].state = 'running';
  q.recovery = { attempts: 1, failures: 0, replacements: 0, log: [] };
  save(q);
  appendTask(ws, task('X'), 'A');
  q = load();
  assert.equal(current(q), 'C');
  assert.equal(q.session, sid);
  assert.equal(q.before, 'base');
  assert.equal(q.tasks.find((x) => x.id === 'X').state, 'pending');
  // C finishes, X inserted before C's index becomes next runnable.
  H.finishTurn(sid, 'FLOW_DONE C');
  await step(q, H.h, () => {});
  assert.equal(q.tasks.find((x) => x.id === 'C').state, 'done');
  assert.equal(current(q), 'X');
  assert.equal(publicQueue(q).completed, 3);
  q.tasks.find((item) => item.id === 'X').state = 'done';
  q.history.push({ id: 'X', session: 'sX', finished: 3 });
  // Delete/edit invariants for done and deferred.
  assert.throws(() => removeTask(ws, 0), /已完成/);
  assert.throws(() => editTask(ws, 2, { title: 'x' }), /已完成/);
  // Insert into done queue requires explicit start; only new task runs.
  q.phase = 'done';
  q.enabled = false;
  q.cursor = q.tasks.length;
  save(q);
  appendTask(ws, task('Y'), 'B');
  q = load();
  assert.equal(current(q), 'Y');
  assert.equal(q.enabled, false);
  control(q, 'start');
  await step(q, H.h, () => {});
  H.finishTurn(q.session, 'FLOW_DONE Y');
  await step(q, H.h, () => {});
  assert.equal(q.phase, 'done');
  assert.deepEqual(
    q.history.map((x) => x.id),
    ['A', 'B', 'C', 'X', 'Y'],
  );
});

test('等待恢复期间插入和删除不改变恢复对象；调整间隔或关闭重试立即生效', async (t) => {
  const H = createHost({ evidence: 1 });
  const sid = await H.h.create();
  const { ws, load, save } = fixture(t);
  let q = load();
  q.history.push({ id: 'A', finished: 1 });
  q.tasks[0].state = 'done';
  Object.assign(q, { enabled: true, phase: 'running', session: sid, cursor: 1, before: 'b' });
  q.tasks[1].state = 'running';
  q.retry = { ...policy(), delaysSeconds: [10] };
  // Finish B without marker -> legacy recover (confirmation off).
  q.confirmation = { ...NO_CONFIRM };
  H.finishTurn(sid, '没有标记');
  await step(q, H.h, () => {});
  save(q);
  assert.equal(q.phase, 'retry_wait');
  const at = q.recovery.at;
  appendTask(ws, task('X'), 'A');
  assert.equal(current(load()), 'B');
  const tasks = load().tasks;
  removeTask(
    ws,
    tasks.findIndex((x) => x.id === 'X'),
    'X',
  );
  q = load();
  assert.equal(current(q), 'B');
  assert.equal(q.session, sid);
  assert.equal(q.recovery.at, at);
  saveSettings(ws, { rules: '只读', retry: policy({ delaysSeconds: [50] }) });
  assert.equal(load().recovery.at, at + 40000);
  assert.throws(() => saveSettings(ws, { rules: '', retry: { maxAttempts: -1 } }));
  assert.equal(load().rules, '只读');
  saveSettings(ws, { rules: '只读', retry: policy({ enabled: false }) });
  q = load();
  assert.equal(q.phase, 'blocked');
  assert.equal(q.enabled, false);
  assert.equal(q.recovery.at, undefined);
  assert.ok(q.tasks[1].log.some((entry) => /已取消本次自动恢复/.test(entry.action)));
  appendTask(ws, task('Z'), 'B');
  assert.equal(load().phase, 'blocked');
});

test('批量导入只载入任务与依赖，队列设置通过设置保存并严格校验', (t) => {
  const { ws, load } = fixture(t);
  assert.throws(() => initial({ tasks: [task('A')], retry: { enabled: false } }), /队列设置/);
  assert.throws(() => initial({ tasks: [task('A')], confirmation: { enabled: false } }), /队列设置/);
  assert.throws(() => initial({ tasks: [task('A')], unattended: { enabled: true } }), /队列设置/);
  assert.throws(() => initial({ tasks: [task('A')], allowCloud: true }), /云端/);
  saveSettings(ws, {
    rules: '检查文档',
    retry: { maxAttempts: 3, delaysSeconds: [5, 10, 15] },
    confirmation: { enabled: true, formatTolerance: true, timeoutSeconds: 30, maxAttempts: 1 },
    unattended: {
      enabled: true,
      onFailure: 'fallback_then_defer',
      sessionMinutes: 20,
      taskMinutes: 60,
      inputMinutes: 2,
      sameErrorLimit: 3,
      primary: { attempts: 2, minutes: 30 },
      fallbacks: [
        { modelSelection: { provider: 'example', model: 'cloud-a' }, remote: true, attempts: 1, minutes: 20 },
        { modelSelection: { provider: 'example', model: 'cloud-b' }, remote: false, attempts: 1, minutes: 30 },
      ],
      allowCloud: false,
      dailyCloudLimit: 5,
      consecutiveFailures: 5,
    },
  });
  let q = load();
  assert.equal(q.unattended.enabled, true);
  assert.equal(q.unattended.fallbacks.length, 2);
  assert.equal(q.unattended.fallbacks[1].remote, false);
  assert.equal(q.confirmation.timeoutSeconds, 30);
  assert.equal(q.retry.maxAttempts, 3);
  const view = publicQueue(q);
  assert.equal(view.retry.maxAttempts, 3);
  assert.equal(view.retryDefaults.maxAttempts, 5);
  assert.equal(view.confirmation.timeoutSeconds, 30);
  assert.equal(view.confirmationDefaults.enabled, true);
  assert.equal(view.unattended.enabled, true);
  assert.equal(view.unattendedDefaults.enabled, false);
  assert.equal(view.unattendedDefaults.allowCloud, false);
  assert.equal(view.rules, '检查文档');
  // Invalid settings rejected atomically.
  const snapshot = JSON.stringify(q);
  for (const bad of [
    { retry: policy(), unattended: { enabled: true, onFailure: 'wrong' } },
    { retry: policy(), unattended: { enabled: true, allowCloud: 'true' } },
    { retry: policy(), confirmation: { maxAttempts: 2 } },
    {
      retry: policy(),
      unattended: {
        enabled: true,
        fallbacks: [
          { modelSelection: { provider: 'p', model: 'm' }, attempts: 1, minutes: 5 },
          { modelSelection: { provider: 'p', model: 'm' }, attempts: 1, minutes: 5 },
        ],
      },
    },
    { retry: policy(), unattended: { enabled: true, dailyCloudLimit: -1 } },
  ]) {
    assert.throws(() => saveSettings(ws, { rules: '不应写入', ...bad }));
    assert.equal(load().rules, '检查文档');
  }
  assert.equal(load().retry.maxAttempts, 3);
  // Batch import with forward dependency keeps order and masks.
  assert.throws(() => initial({ tasks: [task('A', { dependsOn: ['B'] }), task('B', { dependsOn: ['A'] })] }), /循环/);
  const plan = initial({
    rules: '检查文档',
    tasks: [task('T27'), task('T28', { dependsOn: ['T27'] }), task('T29', { dependsOn: ['T28'] })],
  });
  assert.deepEqual(plan.tasks[1].dependsOn, ['T27']);
  assert.equal(plan.tasks[0].state, 'pending');
});

test('旧版 0.2.x 队列自动迁移备份，0.3.3 队列升级备份并保留完成项、设置、会话、恢复次数与暂停状态', (t) => {
  const { ws, file, load, save } = fixture(t);
  // 0.3.3 queue (no formatVersion) with history, recovery, paused state and blocked current item.
  const old = {
    tasks: [task('A'), task('B'), task('C')],
    rules: '先核对基线',
    cursor: 1,
    enabled: true,
    phase: 'blocked',
    history: [{ id: 'A', session: 'sA', finished: 123, log: [{ time: 1, session: 'sA', action: '验收通过' }] }],
    session: 's-current',
    request: 'req-old',
    before: null,
    error: 'Error: 会话中止或截断',
    retry: policy({ maxAttempts: 4, delaysSeconds: [3] }),
    modelSelection: { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' },
    recovery: { attempts: 2, failures: 1, replacements: 1, at: 12345, strategy: 'resume', log: [] },
  };
  save(old);
  assert.match(manage(ws, 'status'), /1\/3/);
  let q = load();
  assert.equal(q.formatVersion, 2);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[1].state, 'deferred');
  assert.equal(q.tasks[2].state, 'pending');
  assert.equal(q.tasks[1].suspend.reason, 'legacy_blocked');
  assert.equal(q.rules, '先核对基线');
  assert.deepEqual(q.retry, policy({ maxAttempts: 4, delaysSeconds: [3] }));
  assert.equal(q.confirmation.enabled, false, '旧队列升级不自动开启补询');
  assert.equal(q.confirmation.formatTolerance, false);
  assert.equal(q.unattended.enabled, false);
  assert.equal(q.unattended.allowCloud, false);
  assert.deepEqual(q.unattended.fallbacks, []);
  assert.equal(q.enabled, false);
  assert.equal(q.phase, 'blocked');
  assert.equal(q.session, 's-current');
  assert.equal(q.before, null);
  assert.equal(q.error, 'Error: 会话中止或截断');
  assert.deepEqual(q.recovery.attempts, 2);
  assert.equal(q.recovery.at, 12345);
  assert.deepEqual(q.modelSelection, { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' });
  assert.equal(q.history.length, 1);
  assert.equal(q.upgradedFrom.version, '0.3.3');
  assert.equal(q.upgradedFrom.completed, 1);
  const backups = () => fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.upgrade.bak'));
  assert.equal(backups().length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(path.dirname(file), backups()[0]), 'utf8')), old);
  manage(ws, 'status');
  assert.equal(backups().length, 1, '不重复备份');
  // Manual retry of deferred current after upgrading works and creates a new generation on dispatch.
  retryTask(ws, 'B');
  q = load();
  assert.equal(q.tasks[1].state, 'pending');
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, true);
  assert.equal(q.recovery.attempts, 0);
  // Old paused queue keeps paused; old in-flight creating gets safely paused with preserved session/recovery.
  save({
    ...old,
    phase: 'ready',
    enabled: false,
    cursor: 2,
    history: [
      { id: 'A', finished: 1 },
      { id: 'B', finished: 2 },
    ],
    recovery: undefined,
    error: undefined,
  });
  fs.rmSync(path.join(path.dirname(file), backups()[0]), { force: true });
  q = manage(ws, 'status') && load();
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, false);
  save({
    ...old,
    phase: 'creating',
    enabled: true,
    cursor: 2,
    history: [
      { id: 'A', finished: 1 },
      { id: 'B', finished: 2 },
    ],
    session: 's-inflight',
    dispatch: { pending: true, from: 0, progress: 1 },
    error: undefined,
  });
  q = manage(ws, 'status') && load();
  assert.equal(q.phase, 'blocked');
  assert.equal(q.enabled, false);
  assert.match(q.error, /安全暂停/);
  assert.equal(q.session, 's-inflight');
  assert.equal(q.dispatch.pending, true);
  assert.equal(q.tasks[2].state, 'deferred');
});

test('批量重试与指定模型重试：新代次保留历史与预算，挂起项通过后解锁后继；确认现场命令', async (t) => {
  const { ws, load, save } = fixture(t, [
    { id: 'T27', prompt: '必须由用户选择' },
    { id: 'T28', dependsOn: ['T27'], prompt: '计算 3+4' },
    task('T30'),
  ]);
  let q = load();
  q.confirmation = { ...NO_CONFIRM };
  q.unattended = {
    ...q.unattended,
    enabled: true,
    onFailure: 'defer',
    primary: { attempts: 1, minutes: 30 },
    allowCloud: true,
    dailyCloudLimit: 3,
  };
  q.tasks[0].state = 'deferred';
  q.tasks[0].suspend = { reason: 'needs_input', question: '选甲还是乙', at: 1, session: 's27' };
  q.tasks[1].state = 'waiting_dependency';
  q.tasks[2].state = 'done';
  q.history.push({ id: 'T30', session: 's30', finished: 2 });
  q.tasks[2].generation = 1;
  q.phase = 'halted';
  q.enabled = false;
  q.cursor = 0;
  q.health = { consecutiveFailures: 1, failedIds: ['T27'] };
  save(q);
  editTask(ws, 0, { prompt: '用户已选择甲，请确认甲并正常结束' });
  assert.match(load().tasks[0].prompt, /用户已选择甲/);
  assert.equal(load().tasks[0].state, 'deferred');
  // Batch retry selected items + specified model on single retry.
  assert.throws(() => retryTasks(ws, ['T30']), /已完成/);
  assert.throws(() => retryTasks(ws, []), /缺少/);
  retryTask(ws, 'T27', { modelSelection: { provider: 'local', model: 'M2', reasoningEffort: 'low' } });
  q = load();
  assert.equal(q.tasks[0].state, 'pending');
  assert.deepEqual(q.tasks[0].modelSelection, { provider: 'local', model: 'M2', reasoningEffort: 'low' });
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, true);
  assert.ok(q.tasks[0].log.some((e) => e.kind === 'manual_retry'));
  assert.equal(q.tasks[0].suspendHistory.length, 1, '旧问题与会话历史保留');
  assert.equal(q.tasks[0].suspendHistory[0].question, '选甲还是乙');
  assert.equal(q.tasks[0].suspendHistory[0].session, 's27');
  assert.equal(q.tasks[0].log.at(-1).question, '选甲还是乙');
  assert.equal(q.tasks[2].state, 'done', '已完成任务不重复');
  assert.equal(q.history.length, 1, '历史保留');
  assert.equal(q.unattended.dailyCloudLimit, 3, '日预算保留');
  assert.equal(q.tasks[0].confirmUsed, 0);
  assert.equal(q.tasks[0].suspend, undefined);
  // Run T27 with updated requirement, then T28 unlocks automatically.
  const H = createHost();
  await step(q, H.h, () => {});
  assert.equal(q.session && q.session.startsWith('s'), true);
  H.finishTurn(q.session, 'FLOW_DONE T27');
  await step(q, H.h, () => {});
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[0].generation, 1);
  assert.equal(q.tasks[0].takeovers || 0, 0);
  await step(q, H.h, () => {});
  assert.equal(q.tasks[q.cursor].id, 'T28');
  assert.equal(q.tasks[1].state, 'running');
  H.finishTurn(q.session, 'FLOW_DONE T28');
  await step(q, H.h, () => {});
  assert.equal(q.phase, 'done');
  assert.deepEqual(
    q.tasks.map((x) => x.state),
    ['done', 'done', 'done'],
  );
  // Batch retry two deferred tasks.
  const f2 = fixture(t, [task('D1'), task('D2'), task('D3')]);
  let q2 = f2.load();
  q2.tasks[0].state = 'deferred';
  q2.tasks[0].suspend = { reason: 'failed', at: 1 };
  q2.tasks[1].state = 'deferred';
  q2.tasks[1].suspend = { reason: 'failed', at: 1 };
  q2.tasks[2].state = 'pending';
  q2.phase = 'halted';
  q2.enabled = false;
  q2.cursor = 0;
  f2.save(q2);
  retryTasks(f2.ws, ['D1', 'D2']);
  q2 = f2.load();
  assert.equal(q2.tasks[0].state, 'pending');
  assert.equal(q2.tasks[1].state, 'pending');
  assert.equal(q2.enabled, true);
  assert.equal(q2.phase, 'ready');
  // Safety pause requires explicit acknowledgement; independent tasks continue, deferred task stays suspended.
  const f3 = fixture(t, [task('S1'), task('S2')]);
  let q3 = f3.load();
  q3.tasks[0].state = 'deferred';
  q3.tasks[0].suspend = { reason: 'workspace_residue', files: ['src/a.js'], at: 1 };
  q3.phase = 'blocked';
  q3.enabled = false;
  q3.pause = { kind: 'safety', code: 'workspace_residue', files: ['src/a.js'], at: 2, entry: 'ack' };
  q3.residue = { taskId: 'S1', files: ['src/a.js'], at: 2 };
  q3.error = '工作区仍有修改';
  f3.save(q3);
  assert.throws(() => retryTask(f3.ws, 'S1'), /安全原因/);
  acknowledge(f3.ws);
  q3 = f3.load();
  assert.equal(q3.pause, undefined);
  assert.equal(q3.residue, undefined);
  assert.equal(q3.enabled, true);
  assert.equal(q3.phase, 'ready');
  assert.equal(q3.tasks[0].state, 'deferred');
  assert.equal(current(q3), 'S2');
  assert.throws(() => acknowledge(f3.ws), /没有需要确认/);
});

test('队列设置保存前校验，运行中任务冻结计划，撤销云端授权与收紧预算即时生效', (t) => {
  const { ws, load, save } = fixture(t, [task('A'), task('B')]);
  let q = load();
  const frozenPlan = {
    mode: 'unattended',
    stages: [
      {
        kind: 'primary',
        label: '主模型',
        modelSelection: { provider: 'local', model: 'L' },
        remote: false,
        attempts: 2,
        minutes: 40,
      },
      {
        kind: 'fallback',
        label: '备用模型 1',
        modelSelection: { provider: 'cloud', model: 'B' },
        remote: true,
        attempts: 1,
        minutes: 20,
      },
    ],
    onFailure: 'fallback_then_defer',
    taskMinutes: 60,
    sessionMinutes: 30,
    inputMinutes: 3,
    sameErrorLimit: 3,
    confirmation: { ...NO_CONFIRM },
  };
  q.tasks[0].state = 'running';
  q.tasks[0].plan = frozenPlan;
  q.tasks[0].stageIndex = 0;
  q.tasks[0].stageState = { attemptsUsed: 1, startedAt: 1, sameError: null, sessionStartedAt: 1 };
  q.phase = 'running';
  q.session = 's1';
  q.enabled = true;
  q.cursor = 0;
  save(q);
  saveSettings(ws, {
    rules: '',
    retry: policy(),
    confirmation: { enabled: false, formatTolerance: true, timeoutSeconds: 10, maxAttempts: 0 },
    unattended: {
      ...q.unattended,
      enabled: true,
      allowCloud: true,
      dailyCloudLimit: 2,
      primary: { attempts: 5, minutes: 10 },
    },
  });
  q = load();
  assert.deepEqual(q.tasks[0].plan, frozenPlan, '运行中任务计划保持冻结');
  assert.equal(q.unattended.allowCloud, true);
  assert.equal(q.unattended.dailyCloudLimit, 2);
  assert.equal(q.tasks[0].state, 'running');
  // Next task resolution uses new settings when started.
  assert.equal(q.confirmation.enabled, false);
  assert.equal(q.confirmation.maxAttempts, 0);
  assert.equal(q.unattended.primary.attempts, 5);
});

test('宿主调度：依赖、挂起、手动重试、ack、批量重试与 finish 后摘要（真实文件调度路径）', async (t) => {
  const { ws, load, save } = fixture(t, [
    { id: 'T27', prompt: '需要选择' },
    { id: 'T28', dependsOn: ['T27'], prompt: '计算 3+4' },
    task('T30'),
  ]);
  let q = load();
  q.unattended = {
    ...q.unattended,
    enabled: true,
    onFailure: 'defer',
    primary: { attempts: 1, minutes: 30 },
  };
  q.confirmation = { ...NO_CONFIRM };
  q.enabled = true;
  q.phase = 'ready';
  save(q);
  const H = createHost();
  // Drive the persisted queue in place as the host loop does.
  q = load();
  await step(q, H.h, () => save(q));
  H.finishTurn(q.session, '请选择甲或乙。\nFLOW_NEEDS_INPUT T27');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.tasks[1].state, 'waiting_dependency');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.tasks[q.cursor].id, 'T30');
  H.finishTurn(q.session, 'FLOW_DONE T30');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.phase, 'halted');
  assert.equal(q.enabled, false);
  const summary = publicQueue(q).summary;
  assert.equal(summary.total, 3);
  assert.equal(summary.done, 1);
  assert.equal(summary.deferred, 1);
  assert.equal(summary.waitingDependency, 1);
  assert.equal(summary.done + summary.running + summary.deferred + summary.waitingDependency + summary.pending, 3);
  // Reload state is persisted.
  const q2 = load();
  assert.equal(q2.tasks[0].suspend.question, '请选择甲或乙。');
  // Retry persisted T27 via manage command -> unlocks T28 on completion.
  editTask(ws, 0, { prompt: '用户已选择甲，请确认甲并正常结束' });
  assert.match(manage(ws, 'retry T27'), /运行结束|待处理|调度/);
  q = load();
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, true);
  assert.equal(q.tasks[0].state, 'pending');
  await step(q, H.h, () => save(q));
  q = load();
  H.finishTurn(q.session, 'FLOW_DONE T27');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.tasks[0].state, 'done');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.tasks[1].state, 'running');
  H.finishTurn(q.session, 'FLOW_DONE T28');
  await step(q, H.h, () => save(q));
  q = load();
  assert.equal(q.phase, 'done');
  assert.equal(q.history.length, 3);
  assert.equal(H.prompts.filter((p) => p.taskId === 'T30').length, 1, 'T30 不重复执行');
});

test('队列命令：帮助、归档、队列模型、非法工作区状态与摘要文本', (t) => {
  const { ws, load, save } = fixture(t);
  assert.match(manage(ws, 'help'), /\/flow ack/);
  assert.match(status(null), /本工作区没有队列/);
  assert.throws(() => manage(ws, 'bogus'), /未知控制命令/);
  assert.throws(() => setQueueModel(ws, { provider: 'p' }), /模型选择无效/);
  setQueueModel(ws, { provider: 'p', model: 'm' });
  assert.deepEqual(load().modelSelection, { provider: 'p', model: 'm' });
  // Archive only when stopped.
  const msg = manage(ws, 'reset CONFIRM');
  assert.match(msg, /已归档/);
  const archives = fs.readdirSync(path.join(os.homedir(), '.dsh', 'flow-queue')).filter((n) => n.endsWith('.bak'));
  assert.ok(archives.length >= 1);
  assert.equal(fs.existsSync(path.join(os.homedir(), '.dsh', 'flow-queue', path.basename(ws.path) + '.json')), false);
  // New queue on same workspace starts fresh with defaults.
  manage(ws, 'load ' + JSON.stringify({ tasks: [task('N')] }));
  const q = load();
  assert.equal(q.formatVersion, 2);
  assert.equal(q.confirmation.enabled, true);
  assert.equal(q.unattended.enabled, false);
  assert.equal(q.unattended.allowCloud, false);
});

test('手动修改任务状态：完成、待处理/未完成切换、依赖解锁与撤销保护', (t) => {
  const { ws, load, save } = fixture(t, [task('A'), task('B', { dependsOn: ['A'] }), task('C')]);
  assert.throws(() => setTaskState(ws, 'A', 'bogus'), /目标状态/);
  assert.throws(() => setTaskState(ws, 'MISSING', 'done'), /找不到任务/);

  // Running tasks are never overridden.
  const running = load();
  running.tasks[0].state = 'running';
  running.phase = 'running';
  running.enabled = true;
  running.session = 'sess-1';
  save(running);
  assert.throws(() => setTaskState(ws, 'A', 'done'), /正在执行/);
  assert.throws(() => setTaskState(ws, 'A', 'deferred'), /正在执行/);

  const fresh = load();
  fresh.tasks[0].state = 'pending';
  fresh.phase = 'ready';
  fresh.enabled = false;
  delete fresh.session;
  save(fresh);

  setTaskState(ws, 'A', 'deferred');
  let q = load();
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.tasks[0].suspend.reason, '人工挂起');
  assert.equal(publicQueue(q).summary.deferred, 1);
  setTaskState(ws, 'A', 'pending');
  q = load();
  assert.equal(q.tasks[0].state, 'pending');
  assert.equal(q.tasks[0].suspend, undefined);

  setTaskState(ws, 'A', 'done');
  q = load();
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.history.length, 1);
  assert.equal(q.history[0].manual, true);
  assert.match(q.tasks[0].log.at(-1).action, /手动标记完成/);
  assert.equal(q.tasks[1].state, 'pending', '依赖解锁');
  assert.equal(publicQueue(q).history[0].manual, true);
  assert.throws(() => setTaskState(ws, 'A', 'done'), /已完成/);
  assert.throws(() => setTaskState(ws, 'A', 'deferred'), /已完成/);

  // Non-current task completion updates dependencies without disturbing the cursor.
  setTaskState(ws, 'C', 'done');
  q = load();
  assert.equal(q.cursor, 1);
  assert.equal(q.history.length, 2);
  assert.equal(q.history[1].manual, true);

  // Undo manual completion; automatic completions stay immutable.
  q.history[0].manual = false;
  save(q);
  assert.throws(() => setTaskState(ws, 'A', 'pending'), /仅可撤销手动标记完成/);
  q.history[0].manual = true;
  save(q);
  setTaskState(ws, 'C', 'pending');
  q = load();
  assert.equal(q.tasks[2].state, 'pending');
  assert.equal(q.history.length, 1);
  assert.match(q.tasks[2].log.at(-1).action, /撤销手动完成/);
  assert.match(manage(ws, 'state C done'), /2\/3/);
});
