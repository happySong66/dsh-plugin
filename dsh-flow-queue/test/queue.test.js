import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { appendTask, editTask, removeTask, saveSettings, publicQueue } from '../src/index.js';
import { initial, step, control } from '../src/engine.js';
import { recover, policy } from '../src/recovery.js';

const task = (id) => ({ id, prompt: '完成 ' + id });
function fixture(t) {
  const ws = { path: fs.mkdtempSync(path.join(os.tmpdir(), 'flow-insert-')) };
  const file = path.join(
    os.homedir(),
    '.dsh',
    'flow-queue',
    createHash('sha256').update(ws.path).digest('hex') + '.json',
  );
  fs.mkdirSync(path.dirname(file), { recursive: true });
  t.after(() => {
    fs.rmSync(file, { force: true });
    fs.rmdirSync(ws.path);
  });
  const save = (q) => fs.writeFileSync(file, JSON.stringify(q));
  const load = () => JSON.parse(fs.readFileSync(file));
  save({ ...initial({ tasks: ['A', 'B', 'C'].map(task) }), root: ws.path });
  return { ws, save, load };
}
const current = (q) => q.tasks[q.cursor]?.id;
const finish = async (q) => {
  q.phase = 'running';
  await step(q, { outcome: () => 'done' }, () => {});
};
test('任意位置按编号插入，拒绝重复编号、丢失的锚点和过期编辑', (t) => {
  const { ws, load } = fixture(t);
  appendTask(ws, task('X'), 'A');
  appendTask(ws, task('Y'), 'C');
  assert.deepEqual(
    load().tasks.map((t) => t.id),
    ['A', 'X', 'B', 'C', 'Y'],
  );
  assert.throws(() => appendTask(ws, task('Z'), 'deleted'), /不存在/);
  assert.throws(() => appendTask(ws, task('A'), 'B'), /重复/);
  assert.throws(() => removeTask(ws, 1, 'B'), /位置/);
  assert.throws(() => editTask(ws, 1, { title: 'other' }, 'B'), /位置/);
  assert.equal(load().tasks.length, 5);
});
test('在已完成项后插入，保护正在执行的会话，完成后补做插入项，跳过所有已完成项', async (t) => {
  const { ws, load, save } = fixture(t);
  let q = load();
  await finish(q);
  await finish(q);
  Object.assign(q, { enabled: true, phase: 'running', session: 's3', before: 'base' });
  save(q);
  appendTask(ws, task('X'), 'A');
  q = load();
  assert.equal(current(q), 'C');
  assert.equal(q.session, 's3');
  assert.equal(q.before, 'base');
  assert.equal(publicQueue(q).completed, 2);
  await finish(q);
  save(q);
  assert.equal(current(q), 'X');
  assert.throws(() => removeTask(ws, 2), /已完成/);
  assert.throws(() => editTask(ws, 3, {}), /已完成/);
  await finish(q);
  save(q);
  assert.deepEqual(
    q.history.map((h) => h.id),
    ['A', 'B', 'C', 'X'],
  );
  assert.equal(q.phase, 'done');
  appendTask(ws, task('Y'), 'B');
  q = load();
  assert.equal(current(q), 'Y');
  assert.equal(q.enabled, false);
  control(q, 'start');
  await finish(q);
  assert.equal(q.phase, 'done');
});
test('等待恢复期间插入和删除不会改变恢复对象，调整间隔或关闭重试立即生效', async (t) => {
  const { ws, load, save } = fixture(t);
  let q = load();
  await finish(q);
  Object.assign(q, { enabled: true, phase: 'running', session: 's2' });
  recover(q, Object.assign(Error('失败'), { ended: true }), 1000);
  save(q);
  appendTask(ws, task('X'), 'A');
  assert.equal(current(load()), 'B');
  removeTask(ws, 1, 'X');
  q = load();
  assert.equal(current(q), 'B');
  assert.equal(q.session, 's2');
  assert.equal(q.recovery.at, 11000);
  saveSettings(ws, { rules: '只读', retry: policy({ delaysSeconds: [50] }) });
  assert.equal(load().recovery.at, 51000);
  assert.throws(() => saveSettings(ws, { rules: '', retry: { maxAttempts: -1 } }));
  assert.equal(load().rules, '只读');
  saveSettings(ws, { rules: '只读', retry: policy({ enabled: false }) });
  q = load();
  assert.equal(q.phase, 'blocked');
  assert.equal(q.enabled, false);
  assert.equal(q.recovery.at, undefined);
  appendTask(ws, task('Z'), 'B');
  assert.equal(load().phase, 'blocked');
});

test('批量导入只负责载入任务，重试选项通过队列设置保存', (t) => {
  const { ws, load } = fixture(t);
  assert.throws(() => initial({ tasks: [task('A')], retry: { enabled: false } }), /队列设置/);
  saveSettings(ws, { rules: '检查文档', retry: { maxAttempts: 3, delaysSeconds: [5, 10, 15] } });
  appendTask(ws, task('X'), 'A');
  const view = publicQueue(load());
  assert.equal(view.retry.maxAttempts, 3);
  assert.equal(view.retryDefaults.maxAttempts, 5);
  assert.equal(view.rules, '检查文档');
});

test('旧版专用队列只读，不允许修改或删除原任务', (t) => {
  const { ws, load, save } = fixture(t);
  const q = { ...load(), phase: 'blocked', workflow: 'legacy' };
  save(q);
  assert.equal(publicQueue(q).legacy, true);
  assert.throws(() => editTask(ws, 1, { prompt: '改动' }), /仅可归档/);
  assert.throws(() => removeTask(ws, 1), /仅可归档/);
  assert.deepEqual(load(), q);
});
