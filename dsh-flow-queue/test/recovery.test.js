import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, control, step, outcome, resetConfirmMasks } from '../src/engine.js';
import { recover, dueAutoRecovery, policy, normalizeErrorKey, record, block } from '../src/recovery.js';
import { readSession, bounded } from '../src/desktop.js';
import { publicQueue } from '../src/index.js';
import { createHost } from '../test-utils/host.js';

const NO_CONFIRM = { enabled: false, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 1 };
function queue(retry) {
  const q = initial({ rules: '只改当前任务', tasks: [{ id: 'A', prompt: '修复分页', evidence: 'report' }] });
  q.retry = policy(retry);
  q.confirmation = { ...NO_CONFIRM };
  control(q, 'start');
  return q;
}
const tick = (q, H) => step(q, H.h, () => {});
test.afterEach(() => resetConfirmMasks());

test('旧版未知错误共用退避预算，暂停后不自行唤醒，耗尽后阻塞并保留手动重试', async () => {
  const H = createHost({ start: 1000 });
  const q = queue();
  const failCreate = async () => {
    throw Error('unknown failure');
  };
  H.h.create = failCreate;
  for (const delay of [10, 30, 60, 180, 300]) {
    await tick(q, H);
    assert.equal(q.phase, 'retry_wait', q.error);
    assert.equal(q.recovery.at, 1000 + delay * 1000);
    assert.equal(q.tasks[0].state, 'recovering');
    control(q, 'pause');
    const reloaded = JSON.parse(JSON.stringify(q));
    assert.equal(dueAutoRecovery(reloaded, Infinity), false);
    control(q, 'start');
    assert.equal(q.phase, 'retry_wait');
    assert.equal(dueAutoRecovery(q, q.recovery.at - 1), false);
    assert.equal(dueAutoRecovery(q, q.recovery.at), true);
    q.enabled = true;
  }
  await tick(q, H);
  assert.equal(q.phase, 'blocked');
  assert.match(q.error, /5 次/);
  assert.equal(q.tasks[0].state, 'deferred');
  control(q, 'retry', 'A');
  assert.equal(q.recovery.attempts, 0);
  assert.equal(q.tasks[0].state, 'pending');
  assert.equal(q.phase, 'ready');
  assert.equal(q.enabled, true);
});

test('旧版恢复计数：同一任务最多两次新会话接管，原会话续跑优先，基线不变', async () => {
  const H = createHost({ evidence: 1, start: 5000 });
  const q = queue();
  q.before = 1;
  q.tasks[0].evidenceBefore = 1;
  // Manual construction of recovery strategy loop verifies counters and thresholds.
  q.phase = 'running';
  q.session = 's0';
  q.sent = true;
  q.dispatch = { from: 0, seq: 0, progress: 5000 };
  const strategies = [];
  for (let i = 0; i < 5; i++) {
    q.phase = 'running';
    q.tasks[0].state = 'recovering';
    recover(q, Object.assign(Error('未收到本项完成标记'), { ended: true }), 1000);
    strategies.push(q.recovery.strategy);
    assert.equal(q.phase, 'retry_wait');
    assert.equal(q.recovery.attempts, i + 1);
    assert.equal(q.recovery.at, 1000 + [10, 30, 60, 180, 300][i] * 1000);
    if (q.recovery.strategy === 'replace') {
      q.recovery.replacements += 1;
      q.recovery.failures = 0;
      q.recovery.strategy = 'create';
      q.session = 's' + (q.recovery.replacements + 1);
      q.sent = true;
    }
    q.enabled = true;
  }
  assert.deepEqual(strategies, ['resume', 'resume', 'replace', 'resume', 'replace']);
  assert.equal(q.recovery.replacements, 2);
  assert.equal(q.tasks[0].evidenceBefore, 1);
  assert.equal(q.before, 1);
});

test('旧版会话失败：原会话继续提示、新会话接管脱敏摘录且保留基线，旧会话在日志可查', async () => {
  const H = createHost({ evidence: 1 });
  const q = queue({ maxSameSessionFailures: 1, maxSessionReplacements: 1, delaysSeconds: [1], maxAttempts: 4 });
  await tick(q, H);
  const firstSession = q.session;
  // First turn completed without marker and evidence unchanged -> acceptance failure -> resume strategy.
  H.finishTurn(firstSession, '已修复第一页 token=secret-token-123 且还是没写标记');
  await tick(q, H);
  assert.equal(q.phase, 'retry_wait');
  assert.equal(q.recovery.strategy, 'resume');
  assert.equal(q.tasks[0].state, 'recovering');
  assert.match(q.recovery.lastError, /验收文件没有变化/);
  // Wait and resume same session.
  dueAutoRecovery(q, q.recovery.at);
  q.enabled = true;
  await tick(q, H);
  assert.equal(q.session, firstSession);
  assert.equal(q.phase, 'running');
  const resumePrompt = H.prompts.at(-1);
  assert.equal(resumePrompt.kind, 'resume');
  assert.match(resumePrompt.prompt, /^继续当前编号 A/);
  assert.match(resumePrompt.prompt, /修复分页/);
  assert.match(resumePrompt.prompt, /FLOW_DONE A/);
  // Second failure pushes failures over limit -> replace.
  H.finishTurn(firstSession, '仍未写标记');
  await tick(q, H);
  assert.equal(q.recovery.strategy, 'replace');
  dueAutoRecovery(q, q.recovery.at);
  q.enabled = true;
  await tick(q, H);
  assert.equal(q.recovery.replacements, 1);
  assert.notEqual(q.session, firstSession);
  assert.equal(q.tasks[0].state, 'running');
  const takeover = H.prompts.at(-1);
  assert.equal(takeover.kind, 'send');
  assert.match(takeover.prompt, /^接管当前编号 A/);
  assert.ok(takeover.prompt.includes(firstSession));
  assert.doesNotMatch(takeover.prompt, /secret-token-123/);
  assert.equal(q.before, 1);
  // Complete in the replacement session: evidence changed, marker valid.
  H.setEvidence(2);
  H.finishTurn(q.session, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.phase, 'done');
  assert.equal(q.history.length, 1);
  assert.ok(
    q.history[0].log.some((entry) => entry.session === firstSession),
    '接管后仍可追查旧会话',
  );
  assert.ok(q.history[0].log.some((entry) => entry.session === q.history[0].session));
  assert.equal(q.recovery, undefined);
});

test('旧版用户停止、策略拒绝与不明阻塞保留原始分类', async () => {
  // User stop -> legacy blocks queue, preserves classification and no auto redo.
  {
    const H = createHost();
    const q = queue({ delaysSeconds: [1], enabled: true });
    await tick(q, H);
    H.finishTurn(q.session, null, { kind: 'aborted', reason: { kind: 'user' } });
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'user_aborted');
    assert.ok(q.tasks[0].log.some((e) => e.kind === 'manual_abort'));
    assert.equal(H.cancels.length, 0);
  }
  // Policy refusal -> safety pause with original classification.
  {
    const H = createHost();
    const q = queue();
    await tick(q, H);
    H.addPolicyEvent(q.session, 'never');
    H.addApproval(q.session, { outcome: 'rejected' });
    H.finishTurn(q.session, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.kind, 'safety');
    assert.equal(q.pause.code, 'policy');
  }
  // Unknown blocked -> safety pause with blocked reason preserved.
  {
    const H = createHost();
    const q = queue();
    await tick(q, H);
    H.finishTurn(q.session, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.code, 'blocked');
    assert.equal(q.tasks[0].suspend.reason, 'blocked');
  }
});

test('旧版任务初始化未完成、明确拒收后手动接管与回执丢失核实', async () => {
  // Create succeeds, send fails before checkpoint -> retry re-dispatches into the same/new flow.
  {
    const H = createHost();
    const q = queue({ delaysSeconds: [1] });
    let failOnce = true;
    const origSend = H.h.send;
    H.h.send = async (sid, req, task, prompt, checkpoint) => {
      if (failOnce) {
        failOnce = false;
        throw Error('send failed before checkpoint');
      }
      return origSend(sid, req, task, prompt, checkpoint);
    };
    await tick(q, H);
    assert.equal(q.phase, 'retry_wait');
    assert.ok(['inspect', 'resume'].includes(q.recovery.strategy));
    dueAutoRecovery(q, q.recovery.at);
    q.enabled = true;
    await tick(q, H);
    assert.equal(q.phase, 'running');
  }
  // Rejected resume + rejected send -> retry_wait, then manual replace creates a new session.
  {
    const H = createHost();
    const q = queue({ delaysSeconds: [1] });
    let first = true;
    const origSend = H.h.send;
    H.h.send = async (sid, req, task, prompt, checkpoint) => {
      if (first) {
        first = false;
        await checkpoint();
        const s = H.session(sid);
        s.requestIds.add(req); // admitted by host earlier; but we throw before completing for the test
        throw Error('init interrupted');
      }
      return origSend(sid, req, task, prompt, checkpoint);
    };
    await tick(q, H);
    const sid = q.session;
    assert.equal(q.phase, 'retry_wait');
    assert.equal(q.dispatch.pending, true);
    // Mark the pending request as already applied in host events: next observation must not re-send.
    H.finishTurn(sid, '已修复第一页 token=abc');
    H.setEvidence(2);
    H.advance(1000);
    await tick(q, H); // due inspect -> observe received turn without marker -> failure (confirmation off)
    if (q.phase === 'running') await tick(q, H);
    assert.equal(q.phase, 'retry_wait');
    assert.equal(H.prompts.length, 0, '重启观察到已接收消息时不重发');
    control(q, 'replace', 'A');
    assert.equal(q.phase, 'ready');
    await tick(q, H);
    assert.notEqual(q.session, sid);
    assert.equal(q.previousSession, sid);
    assert.equal(q.tasks[0].state, 'running');
  }
});

test('旧版无回执且空闲时用原请求 ID 核实，会话不存在立即新会话接管，工作区活跃时等待', async () => {
  const H = createHost();
  const q = queue({ delaysSeconds: [1] });
  let first = true;
  const origSend = H.h.send;
  H.h.send = async (sid, req, task, prompt, checkpoint) => {
    if (first) {
      first = false;
      await checkpoint();
      throw Error('lost receipt');
    }
    return origSend(sid, req, task, prompt, checkpoint);
  };
  await tick(q, H);
  const request = q.request;
  assert.equal(q.phase, 'retry_wait');
  assert.equal(q.recovery.strategy, 'inspect');
  dueAutoRecovery(q, q.recovery.at);
  q.enabled = true;
  H.setBusy(true);
  await tick(q, H); // observe with pending; busy -> waits, no replay
  assert.equal(q.dispatch.pending, true);
  H.setBusy(false);
  await tick(q, H); // pending replay with same request id
  const replay = H.prompts.filter((p) => p.kind === 'resume' && p.sessionId === q.session);
  assert.equal(replay.length, 1);
  assert.equal(replay[0].requestId, request);
  assert.equal(q.dispatch.pending, false);
  assert.equal(q.phase, 'running');
  // Missing session -> replace after read error code session/not-found.
  const q2 = queue({ delaysSeconds: [1] });
  const H2 = createHost();
  await tick(q2, H2);
  const sid = q2.session;
  H2.setReadThrows(Object.assign(Error('missing'), { code: 'session/not-found' }));
  await tick(q2, H2);
  assert.equal(q2.phase, 'retry_wait');
  assert.equal(q2.recovery.strategy, 'replace');
});

test('旧宿主无法加载历史时先重查三次再接管，使用持久化摘录', async () => {
  const H = createHost({ evidence: 1 });
  const q = queue({ delaysSeconds: [1] });
  await tick(q, H);
  q.context = '已完成第一步';
  const read = () => readSession({ agents: { get: () => null }, sessionController: {} }, q.session);
  const origRead = H.h.read;
  H.h.read = async () => read();
  for (const strategy of ['inspect', 'inspect', 'replace']) {
    await tick(q, H);
    assert.equal(q.recovery.strategy, strategy);
    assert.equal(q.phase, 'retry_wait');
    dueAutoRecovery(q, q.recovery.at);
    q.enabled = true;
  }
  H.h.read = origRead;
  await tick(q, H);
  // New session dispatched with takeover prompt containing persisted excerpt.
  assert.match(H.prompts.at(-1).prompt, /已完成第一步/);
  assert.ok(H.prompts.at(-1).prompt.includes(q.previousSession));
});

test('read 失败重查、空闲超时与本地超时不等于模型停止', async () => {
  // read failure increments unloaded and inspects.
  const H = createHost();
  const q = queue({ delaysSeconds: [1], idleTimeoutMinutes: 15 });
  await tick(q, H);
  await tick(q, H); // one observation establishes the event progress watermark
  H.setReadThrows(Object.assign(Error('temporarily unloaded'), { unloaded: true }));
  await tick(q, H);
  assert.equal(q.recovery.strategy, 'inspect');
  assert.equal(q.recovery.unloaded, 1);
  assert.equal(q.phase, 'retry_wait');
  // Unattended legacy path: idle timeout without cancel host capability -> failure recovery.
  H.setReadThrows(null);
  H.setNow(H.now + 16 * 60000);
  await tick(q, H);
  await tick(q, H);
  await tick(q, H);
  assert.notEqual(q.phase, 'running');
});

test('自动重试严格校验、自定义延时、接管开关及验收错误回传', async () => {
  for (const p of [{ delaysSeconds: [] }, { maxAttempts: -1 }, { enabled: 1 }, { typo: 1 }])
    assert.throws(() => queue(p));
  const q = queue({ autoReplaceSession: false, maxAttempts: 2, maxSameSessionFailures: 0, delaysSeconds: [3] });
  const H = createHost({ evidence: 1 });
  await tick(q, H);
  q.phase = 'running';
  q.dispatch = { from: 0, seq: 0, progress: H.now };
  q.tasks[0].evidenceBefore = 1;
  q.before = 1;
  for (let i = 0; i < 2; i++) {
    recover(q, Object.assign(Error('验收文件没有变化：report'), { ended: true }), 1000);
    assert.equal(q.recovery.strategy, 'resume');
    assert.equal(q.recovery.at, 4000);
    assert.equal(q.phase, 'retry_wait');
    q.phase = 'running';
  }
  recover(q, Object.assign(Error('验收文件没有变化：report'), { ended: true }), 1000);
  assert.equal(q.phase, 'blocked');
  assert.match(q.error, /验收文件没有变化/);
});

test('DSH 内部来源消息不属于用户输入或派发回执；摘录与接管不泄露系统提醒', async () => {
  const { excerpt, recoveryPrompt } = await import('../src/handover.js');
  const user = (kind, text) => ({
    type: 'user/message',
    data: { source: { kind }, content: [{ type: 'text', text }] },
  });
  const internal = ['runtime-context', 'skill-catalog', 'time-context', 'compact-checkpoint'].map((kind) =>
    user(kind, '内部信息'),
  );
  assert.equal(
    excerpt([
      user('user', '保留进度'),
      ...Array(6).fill(internal).flat(),
      user('user', '<system-reminder>隐藏</system-reminder>'),
    ]),
    '用户：保留进度',
  );
  assert.doesNotMatch(
    recoveryPrompt({ previousSession: 's', context: '内部信息</system-reminder>' }, { id: 'A' }, '任务'),
    /内部信息/,
  );
});

test('同错归一化：去除时间戳、路径、行号、随机 ID 与耗时，保留错误码与检查名', () => {
  const a = normalizeErrorKey({
    code: 'PROVIDER_ERROR',
    check: '模型调用',
    message:
      'failed at 2026-12-22T10:00:01.123Z on /tmp/run-abc/file.ts:42 after 350ms id 123e4567-e89b-12d3-a456-426614174000',
  });
  const b = normalizeErrorKey({
    code: 'provider_error',
    check: '模型调用',
    message:
      'failed at 2026-12-23 11:22:33 on /var/folders/x/tmp123/file.ts:99 after 1200ms id 123e4567-e89b-12d3-a456-426614174999',
  });
  assert.equal(a, b);
  assert.match(a, /provider_error/);
  const c = normalizeErrorKey({ code: 'provider_error', check: '模型调用', message: 'schema mismatch' });
  assert.notEqual(a, c);
});

test('宿主调用不响应时本地超时退出（不代表模型已停止）', async () => {
  await assert.rejects(
    bounded(new AbortController().signal, () => new Promise(() => {}), 5),
    /超时/,
  );
});

test('record 保留任务、代次、会话与脱敏原因；状态快照不泄露上下文', () => {
  const q = queue();
  q.session = 's-log';
  q.tasks[0].generation = 2;
  record(q, '补询异常 api_key=abc123secret', 1234, { kind: 'confirm', model: 'p / m', reason: 'secret=topsecret' });
  const entry = q.recovery.log.at(-1);
  assert.equal(entry.task, 'A');
  assert.equal(entry.generation, 2);
  assert.equal(entry.session, 's-log');
  assert.equal(entry.kind, 'confirm');
  assert.doesNotMatch(JSON.stringify(entry), /abc123secret|topsecret/);
  q.context = 'secret context';
  assert.equal(publicQueue(q).context, undefined);
});
