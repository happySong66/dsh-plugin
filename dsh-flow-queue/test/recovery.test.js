import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, step, control, outcome } from '../src/engine.js';
import { recover, dueAutoRecovery, policy } from '../src/recovery.js';
import { readSession, bounded } from '../src/desktop.js';
import { publicQueue } from '../src/index.js';

function queue(retry) {
  const q = initial({ rules: '只改当前任务', tasks: [{ id: 'A', prompt: '修复分页', evidence: 'report' }] });
  q.retry = policy(retry);
  control(q, 'start');
  return q;
}
const api = {
  busy: () => false,
  evidence: () => 1,
  create: (id) => id,
  send: () => {},
  resume: () => {},
  outcome: () => 'done',
};
async function run(q, overrides = {}) {
  try {
    await step(q, { ...api, ...overrides }, () => {});
  } catch (error) {
    recover(q, error, 1000);
  }
}
function next(q) {
  assert.equal(q.phase, 'retry_wait', q.error);
  assert.equal(dueAutoRecovery(q, q.recovery.at - 1), false);
  assert.equal(dueAutoRecovery(q, q.recovery.at), true);
}
const fail = () => {
  throw Error('unknown failure');
};
const events = (content, reason = { kind: 'completed' }) => [
  { type: 'turn/start', data: { turn: 1 } },
  { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: content }] } } },
  { type: 'turn/end', data: { turn: 1, reason } },
];

test('未知错误共用退避预算，重新加载及暂停后不会自行唤醒', async () => {
  let q = queue();
  for (const delay of [10, 30, 60, 180, 300]) {
    await run(q, { create: fail });
    assert.equal(q.recovery.at, 1000 + delay * 1000);
    control(q, 'pause');
    q = JSON.parse(JSON.stringify(q));
    assert.equal(dueAutoRecovery(q, Infinity), false);
    control(q, 'start');
    next(q);
  }
  await run(q, { create: fail });
  assert.equal(q.phase, 'blocked');
  assert.match(q.error, /5 次/);
  control(q, 'retry', 'A');
  assert.equal(q.recovery.attempts, 0);
});
test('同一任务最多两次接管，基线不变，成功后清理现场并保留历史', async () => {
  const q = queue();
  await run(q);
  const ids = [q.session];
  for (const strategy of ['resume', 'resume', 'replace', 'resume', 'replace']) {
    const read = () => ({ seq: 3, events: events('已修复第一页 token=abc') });
    await run(q, { read });
    assert.equal(q.recovery.strategy, strategy);
    next(q);
    let prompt;
    const capture = (sid, id, t, text) => {
      prompt = text;
    };
    await run(q, { read, send: capture, resume: capture, evidence: () => 2 });
    assert.match(prompt, /未收到本项完成标记/);
    assert.match(prompt, /修复分页/);
    assert.match(prompt, /只改当前任务/);
    if (strategy === 'replace') {
      assert.ok(prompt.includes(ids.at(-1)));
      assert.match(prompt, /已修复第一页/);
      assert.doesNotMatch(prompt, /token=abc/);
      assert.ok(!ids.includes(q.session));
      ids.push(q.session);
    }
    assert.equal(q.before, 1);
  }
  assert.equal(q.recovery.attempts, 5);
  assert.equal(q.recovery.replacements, 2);
  assert.equal(publicQueue(q).context, undefined);
  await run(q, { evidence: () => 2 });
  assert.equal(q.phase, 'done');
  assert.equal(q.recovery, undefined);
  assert.equal(q.context, undefined);
  assert.ok(q.history[0].log.some((entry) => entry.session === ids[0]));
});
test('会话不存在立即接管，工作区活跃时不派发', async () => {
  const q = queue();
  await run(q);
  const sid = q.session;
  await run(q, {
    read: () => {
      throw Object.assign(Error('missing'), { code: 'session/not-found' });
    },
  });
  assert.equal(q.recovery.strategy, 'replace');
  next(q);
  await run(q, { busy: () => true });
  assert.equal(q.session, sid);
  await run(q);
  assert.notEqual(q.session, sid);
});
test('任务初始化未完成时重新走完整派发，明确拒收后可以手动接管', async () => {
  const q = queue();
  await run(q, { offset: () => 1, send: fail });
  const sid = q.session;
  next(q);
  await run(q, {
    resume: fail,
    send: () => {
      throw Object.assign(Error('拒收'), { rejected: true });
    },
  });
  assert.equal(q.session, sid);
  assert.equal(q.phase, 'retry_wait');
  assert.throws(() => control(q, 'replace', 'B'));
  control(q, 'replace', 'A');
  await run(q);
  assert.notEqual(q.session, sid);
});
test('重启时有已接收的在途消息，读取本轮结果而不重发', async () => {
  const q = queue();
  await run(q, { send: fail });
  assert.equal(q.recovery.strategy, 'inspect');
  next(q);
  await run(q, { read: () => ({ events: events('FLOW_DONE A'), seq: 3 }), resume: fail, evidence: () => 2 });
  assert.equal(q.phase, 'done');
});
test('无回执且会话空闲时沿用原请求 ID 核实派发', async () => {
  const q = queue();
  await run(q, { send: fail });
  const request = q.request;
  next(q);
  let replay;
  await run(q, {
    read: () => ({ events: [], seq: 0 }),
    resume: (sid, id) => {
      replay = id;
    },
  });
  assert.equal(replay, request);
  assert.equal(q.dispatch.pending, false);
  assert.equal(q.phase, 'running');
});
test('读状态失败只重查，活动会话无进展不派发，空闲超时后恢复', async () => {
  const q = queue();
  await run(q);
  await run(q, { read: fail });
  assert.equal(q.recovery.strategy, 'inspect');
  next(q);
  q.dispatch.seq = 8;
  q.dispatch.progress = 1;
  await run(q, { read: () => ({ seq: 8, events: [], active: true }) });
  assert.equal(q.recovery.strategy, 'inspect');
  next(q);
  await run(q, { read: () => ({ seq: 8, events: [], active: false }) });
  assert.equal(q.recovery.strategy, 'resume');
});
test('用户停止、明确策略拒绝、关闭自动重试及不合法配置', async () => {
  for (const reason of [{ kind: 'aborted', reason: { kind: 'user' } }, { kind: 'blocked' }]) {
    const q = queue();
    await run(q);
    await run(q, { read: () => ({ events: events('', reason), seq: 3 }) });
    assert.equal(q.phase, 'blocked');
  }
  const q = queue({ enabled: false });
  await run(q, { create: fail });
  assert.equal(q.phase, 'blocked');
  for (const p of [{ delaysSeconds: [] }, { maxAttempts: -1 }, { enabled: 1 }, { typo: 1 }])
    assert.throws(() => queue(p));
});
test('冷热会话均按派发边界读取，排除旧完成标记', async () => {
  const list = events('FLOW_DONE A').map((e, seq) => ({ ...e, seq }));
  for (const agent of [null, { session: { seq: 3, readEvents: (from) => list.slice(from) } }]) {
    const ctx = {
      agents: { get: () => agent },
      sessionController: { events: async () => ({ records: list.map((event) => ({ event })) }) },
    };
    const snap = await readSession(ctx, 's', 3);
    assert.equal(outcome(snap.events, 'A'), 'running');
    assert.equal(snap.seq, 3);
  }
});
test('宿主调用不响应时超时退出', async () => {
  await assert.rejects(
    bounded(new AbortController().signal, () => new Promise(() => {}), 5),
    /超时/,
  );
});

test('旧宿主无法加载历史时先重查三次，随后接管并使用持久化摘录', async () => {
  const q = queue();
  await run(q);
  q.context = '已完成第一步';
  const read = () => readSession({ agents: { get: () => null }, sessionController: {} }, q.session);
  for (const strategy of ['inspect', 'inspect', 'replace']) {
    await run(q, { read });
    assert.equal(q.recovery.strategy, strategy);
    next(q);
  }
  let msg;
  await run(q, {
    read,
    send: (sid, id, t, text) => {
      msg = text;
    },
  });
  assert.match(msg, /已完成第一步/);
});
test('自定义延时、接管开关及验收错误回传', async () => {
  const q = queue({ autoReplaceSession: false, maxAttempts: 2, maxSameSessionFailures: 0, delaysSeconds: [3] });
  await run(q);
  for (let i = 0; i < 2; i++) {
    await run(q);
    assert.equal(q.recovery.strategy, 'resume');
    assert.equal(q.recovery.at, 4000);
    next(q);
    let prompt;
    await run(q, {
      resume: (sid, id, t, text) => {
        prompt = text;
      },
    });
    assert.match(prompt, /验收文件没有变化/);
  }
  await run(q);
  assert.equal(q.phase, 'blocked');
});

test('DSH 的运行环境、技能目录和时钟消息不属于用户对话或派发回执', async () => {
  const { excerpt, recoveryPrompt } = await import('../src/handover.js');
  const user = (kind, text) => ({
    type: 'user/message',
    data: { source: { kind }, content: [{ type: 'text', text }] },
  });
  const internal = ['runtime-context', 'skill-catalog', 'time-context'].map((kind) => user(kind, '内部信息'));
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
  const q = queue();
  await run(q, { send: fail });
  next(q);
  let reissued;
  await run(q, {
    read: () => ({ events: internal, seq: 3 }),
    resume: (sid, id) => {
      reissued = id;
    },
  });
  assert.equal(reissued, q.request);
  assert.equal(q.context, undefined);
});
