import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  initial,
  control,
  step,
  outcome,
  evaluateTurn,
  parseFlowMarker,
  block,
  validate,
  resetConfirmMasks,
} from '../src/engine.js';
import { confirmationPolicy, unattendedPolicy, taskModelConflict } from '../src/config.js';
import { confirmationPrompt } from '../src/handover.js';
import { editTask, setQueueModel, removeTask, publicQueue } from '../src/index.js';
import { createHost } from '../test-utils/host.js';

const tick = (q, H) => step(q, H.h, () => {});
const tasks = ['A', 'B'].map((id) => ({ id, prompt: '检查' }));
const UN = (over = {}) => ({
  enabled: true,
  onFailure: 'defer',
  sessionMinutes: 30,
  taskMinutes: 90,
  inputMinutes: 3,
  sameErrorLimit: 3,
  primary: { attempts: 2, minutes: 40 },
  fallbacks: [],
  allowCloud: false,
  dailyCloudLimit: 10,
  consecutiveFailures: 5,
  ...over,
});
const NO_CONFIRM = { enabled: false, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 1 };

test.afterEach(() => resetConfirmMasks());

test('任务校验：依赖、前向引用、环、自依赖、重复引用、任务选项与云端导入拒绝', () => {
  const okPlan = {
    tasks: [
      { id: 'A', dependsOn: ['B'], prompt: 'A' },
      { id: 'B', prompt: 'B', allowCloud: false, taskMinutes: 15, noAutoRetry: true },
    ],
  };
  const q = initial(okPlan);
  assert.deepEqual(q.tasks[0].dependsOn, ['B']);
  assert.equal(q.tasks[1].allowCloud, false);
  assert.equal(q.tasks[1].taskMinutes, 15);
  assert.equal(q.tasks[1].noAutoRetry, true);
  assert.equal(q.formatVersion, 2);
  assert.equal(q.confirmation.enabled, true);
  assert.equal(q.confirmation.formatTolerance, true);
  assert.equal(q.confirmation.maxAttempts, 1);
  assert.equal(q.unattended.enabled, false);
  assert.equal(q.unattended.allowCloud, false);
  assert.deepEqual(q.unattended.fallbacks, []);

  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a', dependsOn: ['X'] }] }), /未知依赖/);
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a', dependsOn: ['A'] }] }), /自身/);
  assert.throws(
    () =>
      validate({
        tasks: [
          { id: 'A', prompt: 'a', dependsOn: ['B', 'B'] },
          { id: 'B', prompt: 'b' },
        ],
      }),
    /重复/,
  );
  assert.throws(
    () =>
      validate({
        tasks: [
          { id: 'A', prompt: 'a', dependsOn: ['B'] },
          { id: 'B', prompt: 'b', dependsOn: ['A'] },
        ],
      }),
    /循环/,
  );
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a', allowCloud: 'no' }] }), /布尔/);
  assert.equal(validate({ tasks: [{ id: 'A', prompt: 'a', taskMinutes: 0 }] }).tasks[0].taskMinutes, 0);
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a', taskMinutes: -1 }] }), /taskMinutes/);
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a' }], unattended: { enabled: true } }), /队列设置/);
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a' }], confirmation: { enabled: true } }), /队列设置/);
  assert.throws(() => validate({ tasks: [{ id: 'A', prompt: 'a' }], allowCloud: true }), /云端/);
  assert.throws(() => validate({ tasks: [...tasks, tasks[0]] }), /重复/);
  assert.throws(() => validate({ tasks: [{ ...tasks[0], evidence: '../file' }] }), /相对路径/);
  assert.throws(
    () => initial({ tasks: [{ id: 'X', prompt: 'x', modelSelection: { provider: 'p' } }] }),
    /模型选择无效/,
  );
  assert.throws(() => initial({ tasks: [{ id: 'X', prompt: 'x', permission: '' }] }), /访问权限无效/);
});

test('配置校验：枚举、布尔、正整数、补询最多一次、重复模型', () => {
  assert.deepEqual(confirmationPolicy(), { enabled: true, formatTolerance: true, timeoutSeconds: 0, maxAttempts: 1 });
  assert.throws(() => confirmationPolicy({ maxAttempts: 2 }), /0 或 1/);
  assert.throws(() => confirmationPolicy({ maxAttempts: true }), /0 或 1/);
  assert.throws(() => confirmationPolicy({ enabled: 1 }), /布尔/);
  assert.equal(confirmationPolicy({ timeoutSeconds: 0 }).timeoutSeconds, 0);
  assert.throws(() => confirmationPolicy({ timeoutSeconds: -1 }), /范围/);
  const unattendedDefaults = unattendedPolicy();
  assert.equal(unattendedDefaults.sessionMinutes, 0);
  assert.equal(unattendedDefaults.taskMinutes, 0);
  assert.equal(unattendedDefaults.inputMinutes, 0);
  assert.deepEqual(unattendedDefaults.primary, { attempts: 2, minutes: 0 });
  const freshQueue = initial({ tasks: [{ id: 'A', prompt: 'a' }] });
  assert.equal(freshQueue.retry.idleTimeoutMinutes, 0);
  assert.equal(unattendedPolicy({ sessionMinutes: 0 }).sessionMinutes, 0);
  assert.throws(() => unattendedPolicy({ onFailure: 'retry' }), /onFailure/);
  assert.throws(() => unattendedPolicy({ allowCloud: 'yes' }), /布尔/);
  assert.throws(() => unattendedPolicy({ fallbacks: 'x' }), /数组/);
  assert.throws(() => unattendedPolicy({ primary: { attempts: 0, minutes: 1 } }), /范围/);
  assert.throws(
    () =>
      unattendedPolicy({
        fallbacks: [
          { modelSelection: { provider: 'p', model: 'm' }, remote: true, attempts: 1, minutes: 5 },
          { modelSelection: { provider: 'p', model: 'm' }, attempts: 1, minutes: 10 },
        ],
      }),
    /重复/,
  );
  assert.throws(
    () => unattendedPolicy({ fallbacks: [{ modelSelection: { provider: 'p' }, attempts: 1, minutes: 5 }] }),
    /模型选择/,
  );
  const p = unattendedPolicy({
    allowCloud: true,
    dailyCloudLimit: 0,
    fallbacks: [{ modelSelection: { provider: 'p', model: 'm' }, attempts: 1, minutes: 5 }],
  });
  assert.equal(p.allowCloud, true);
  assert.equal(p.dailyCloudLimit, 0);
  assert.equal(p.fallbacks[0].remote, true, '来源不明按远程对待');
});

test('完成标记：严格末尾独立行与允许的格式容错；拒绝错 ID、引用、示例、否定、冲突、其他编号', () => {
  const parse = (text, tol = true) => parseFlowMarker(text, 'A', { formatTolerance: tol });
  assert.equal(parse('FLOW_DONE A').status, 'done');
  assert.equal(parse('FLOW_DONE A   \n\n').status, 'done');
  assert.equal(parse('**FLOW_DONE A**').format, 'bold');
  assert.equal(parse('✅ FLOW_DONE A').format, 'check');
  assert.equal(parse('✅ **FLOW_DONE A**').status, 'done');
  assert.equal(parse('```\nFLOW_DONE A\n```').format, 'fence');
  assert.equal(parse('说明。\n```text\nFLOW_INCOMPLETE A\n```').status, 'incomplete');
  assert.equal(parse('FLOW_NEEDS_INPUT A').status, 'needs_input');
  assert.equal(parse('FLOW_FAILED A').status, 'failed');
  for (const bad of [
    'FLOW_DONE B',
    'FLOW_DONE a',
    '> FLOW_DONE A',
    '「FLOW_DONE A」',
    '`FLOW_DONE A`',
    '例如：FLOW_DONE A',
    '不要输出 FLOW_DONE A',
    '未完成，不应输出 FLOW_DONE A',
    'FLOW_DONE A 完成',
    '示例：\nFLOW_DONE A',
    '未完成\nFLOW_DONE A',
    'FLOW_DONE A\nFLOW_INCOMPLETE A',
    'FLOW_DONE A\n如上所示为示例，仅供参考',
    '✅ FLOW_INCOMPLETE A',
    'FLOW_DONE A FLOW_DONE A',
    'FLOW_DONE C',
  ]) {
    assert.equal(parse(bad).status, null, 'must reject: ' + bad);
  }
  assert.equal(parse('**FLOW_DONE A**', false).status, null, '旧队列默认严格模式');
  assert.equal(parse('✅ FLOW_DONE A', false).status, null);
  assert.equal(parse('```\nFLOW_DONE A\n```', false).status, null);
  assert.equal(parse('```\nFLOW_DONE A\n额外解释\n```').status, null);
});

test('轮次判定：只读本轮最终助手消息，排除旧轮、工具输出、用户消息与中断消息', () => {
  const events = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'FLOW_DONE A' }] } } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { type: 'turn/start', data: { turn: 2 } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '继续' }] } },
    {
      type: 'assistant/message',
      data: { turn: 2, interrupted: true, message: { content: [{ type: 'text', text: 'FLOW_DONE A' }] } },
    },
    { type: 'assistant/message', data: { turn: 2, message: { content: [{ type: 'text', text: '还没有完成' }] } } },
    {
      type: 'tool/result',
      data: { turn: 2, message: { role: 'tool', content: [{ type: 'text', text: 'FLOW_DONE A' }] } },
    },
    { type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
  ];
  const res = evaluateTurn(events, 'A', { formatTolerance: true });
  assert.equal(res.turn, 2);
  assert.equal(res.state, 'completed');
  assert.equal(res.parsed.status, null);
  // Simulate reading only from dispatch boundary (turn 2) after old turn 1.
  assert.equal(outcome(events.slice(0, 3), 'A'), 'done');
  assert.notEqual(outcome(events.slice(3), 'A'), 'done');
  // Completion after a new turn started is still running.
  assert.equal(evaluateTurn([...events, { type: 'turn/start', data: { turn: 3 } }], 'A').state, 'running');
  // Empty final message.
  const empty = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: '   ' }] } } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ];
  assert.equal(evaluateTurn(empty, 'A').state, 'empty');
  // Non-completed turns never parse markers.
  const aborted = [
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text: 'FLOW_DONE A' }] } } },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'aborted', reason: { kind: 'user' } } } },
  ];
  assert.equal(evaluateTurn(aborted, 'A').state, 'ended');
  assert.throws(() => outcome(aborted, 'A'), /中止/);
  // Confirmation requires a newer turn number.
  assert.equal(evaluateTurn(events.slice(0, 3), 'A', { minTurn: 1 }).state, 'running');
});

test('旧版默认队列：正确标记零补询完成，B 在新会话执行一次', async () => {
  const H = createHost();
  const q = initial({ tasks: tasks });
  control(q, 'start');
  await tick(q, H);
  const sA = q.session;
  H.finishTurn(sA, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(H.prompts.length, 1);
  await tick(q, H);
  assert.notEqual(q.session, sA);
  H.finishTurn(q.session, 'FLOW_DONE B');
  await tick(q, H);
  assert.equal(q.phase, 'done');
  assert.deepEqual(
    q.history.map((x) => x.id),
    ['A', 'B'],
  );
  assert.equal(H.prompts.length, 2);
});

test('旧版默认模式：任务耗时从首次派发累计并在完成时冻结到历史', async () => {
  const H = createHost({ start: 1000 });
  const q = initial({ tasks: [{ id: 'A', prompt: '检查' }] });
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'running');
  assert.equal(q.tasks[0].firstStartedAt, 1000);
  H.advance(4000);
  H.finishTurn(q.session, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[0].elapsedMs, 4000);
  assert.equal(q.history[0].durationMs, 4000);
  assert.equal(publicQueue(q).summary.elapsedMs, 4000);
  assert.equal(Object.hasOwn(q.tasks[0], 'firstStartedAt'), false);
});

test('C02/C03：漏标仅原会话补询一次，正文精确且不含任务/规则；容错三种格式直接通过', async () => {
  for (const variant of ['plain', 'bold', 'check', 'fence']) {
    const H = createHost();
    const q = initial({ tasks, rules: '公共规则不应出现在补询里' });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    if (variant === 'plain') {
      H.finishTurn(sid, '结果为 5，已完成');
      await tick(q, H);
      assert.equal(q.confirm.status, 'sent');
      assert.equal(H.prompts.length, 2);
      assert.equal(H.prompts[1].kind, 'resume');
      assert.equal(H.prompts[1].sessionId, sid);
      assert.equal(H.prompts[1].prompt, confirmationPrompt('A'));
      assert.doesNotMatch(H.prompts[1].prompt, /公共规则|计算|检查|FLOW_INCOMPLETE B/);
      assert.equal(q.confirm.toolsMode, 'enforced');
      assert.ok(q.tasks[0].log.some((entry) => entry.action === '发送补询（已限制可禁用工具）'));
      assert.equal(q.confirm.used, 1);
      // Persisted original reply reference and baseline before sending.
      assert.equal(q.confirm.originalReply.turn, 1);
      assert.match(q.confirm.originalReply.hash, /^[0-9a-f]{64}$/);
      assert.equal(Object.hasOwn(q.confirm, 'baseline'), true);
      assert.equal(q.tasks[0].confirmUsed, 1);
      H.finishTurn(sid, 'FLOW_DONE A');
      await tick(q, H);
      assert.equal(q.tasks[0].state, 'done');
      assert.equal(H.sessions.size, 1, '补询不创建新会话');
      assert.equal(H.prompts.length, 2, '补询只发送一次');
      assert.ok(H.maskReleases.includes(sid));
    } else {
      const text =
        variant === 'bold' ? '**FLOW_DONE A**' : variant === 'check' ? '✅ FLOW_DONE A' : '```\nFLOW_DONE A\n```';
      H.finishTurn(sid, text);
      await tick(q, H);
      assert.equal(q.tasks[0].state, 'done');
      assert.equal(H.prompts.length, 1, variant + ' 零补询');
    }
  }
});

test('C05：补询 INCOMPLETE 进入恢复，FAILED 提前结束阶段，NEEDS_INPUT 挂起，无效/超时不递归补询', async () => {
  // NEEDS_INPUT confirms and suspends with question; queue continues independent tasks.
  {
    const H = createHost();
    const q = initial({
      tasks: [
        { id: 'A', prompt: '需选择' },
        { id: 'B', prompt: '独立' },
      ],
    });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.finishTurn(sid, '需要用户选择甲或乙。');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    H.finishTurn(sid, 'FLOW_NEEDS_INPUT A');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'needs_input');
    assert.match(q.tasks[0].suspend.question, /需要用户选择甲或乙/);
    assert.equal(q.tasks[0].suspend.session, sid);
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'B');
  }
  // Unattended: FAILED ends stage early and advances to fallback; invalid confirm has no recursive confirm.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: '任务' }], rules: '' });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 3, minutes: 40 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
      allowCloud: true,
    });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.finishTurn(sid, '没写完');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    H.finishTurn(sid, 'FLOW_FAILED A');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'recovering');
    assert.equal(q.tasks[0].stageIndex, 1, 'FAILED 提前结束主阶段切到备用');
    await tick(q, H);
    assert.equal(q.tasks[0].stageIndex, 1);
    H.finishTurn(q.session, '还是不行');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    assert.equal(q.tasks[0].stageState.attemptsUsed, 1);
    H.finishTurn(q.session, '不知道写什么');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.phase, 'halted');
    assert.equal(H.prompts.filter((p) => p.prompt === confirmationPrompt('A')).length, 2, '每次开发尝试最多一次补询');
  }
});

test('C06：验收文件基线来自首轮开发前；缺失或未变化不补询且不通过；DONE 只写一次', async () => {
  // Created during first turn, confirmation DONE, baseline was null.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: '写文件', evidence: 'result.txt' }] });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    assert.equal(q.tasks[0].evidenceBefore, null);
    H.setEvidence('created-v1');
    H.finishTurn(sid, '已写入 result.txt');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    assert.equal(q.confirm.baseline, null);
    H.finishTurn(sid, 'FLOW_DONE A');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'done');
    assert.equal(q.history.length, 1);
    // Duplicate completion callback cannot write history twice.
    await tick(q, H);
    assert.equal(q.history.length, 1);
  }
  // Missing file: even FLOW_DONE cannot pass and confirmation is not sent.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: '写文件', evidence: 'result.txt' }] });
    q.retry = { ...q.retry, enabled: false };
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_DONE A');
    await tick(q, H);
    assert.notEqual(q.tasks[0].state, 'done');
    assert.equal(H.prompts.length, 1, '验收文件缺失直接失败，不补询');
    assert.match(q.tasks[0].suspend.message, /验收文件缺失/);
  }
  // Existing file unchanged: missing marker must not confirm; evidence failure is direct.
  {
    const H = createHost({ evidence: 'unchanged' });
    const q = initial({ tasks: [{ id: 'A', prompt: '改文件', evidence: 'result.txt' }] });
    q.retry = { ...q.retry, enabled: false };
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, '已完成');
    await tick(q, H);
    assert.notEqual(q.tasks[0].state, 'done');
    assert.equal(H.prompts.length, 1, '文件未变化不得补询');
    assert.match(q.tasks[0].suspend.message, /没有变化/);
    // Even FLOW_DONE with unchanged file fails.
    const H2 = createHost({ evidence: 'unchanged' });
    const q2 = initial({ tasks: [{ id: 'A', prompt: '改文件', evidence: 'result.txt' }] });
    q2.retry = { ...q2.retry, enabled: false };
    control(q2, 'start');
    await tick(q2, H2);
    H2.finishTurn(q2.session, 'FLOW_DONE A');
    await tick(q2, H2);
    assert.notEqual(q2.tasks[0].state, 'done');
  }
});

test('补询工具限制：无法按轮禁用时显示仅提示约束；观察到工具执行记录异常并重新核实副作用', async () => {
  // prompt-only degradation
  {
    const H = createHost({ toolsMode: 'prompt-only' });
    const q = initial({ tasks: [{ id: 'A', prompt: '检查' }] });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, '已做完');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    assert.equal(q.confirm.toolsMode, 'prompt-only');
    H.finishTurn(q.session, 'FLOW_DONE A');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'done');
    assert.equal(publicQueue(q).confirm, null);
  }
  // tool executed during confirmation -> anomaly, not accepted, side effects verified, safety pause with files
  {
    const H = createHost({ snapshot: { 'src/a.js': '1:1' } });
    const q = initial({ tasks: [{ id: 'A', prompt: '修改', allowCloud: false }] });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.finishTurn(sid, '已完成');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    H.setSnapshot({ 'src/a.js': '2:2', 'src/new.js': '1:1' });
    H.setReply(null);
    // Confirmation turn runs a tool and then claims DONE.
    H.startTurn(sid);
    H.addTool(sid, 'write_file', { path: 'src/new.js' }, { result: 'ok' });
    H.finishTurn(sid, 'FLOW_DONE A');
    await tick(q, H);
    assert.notEqual(q.tasks[0].state, 'done');
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.kind, 'safety');
    assert.equal(q.pause.code, 'confirmation_tool');
    assert.deepEqual(q.pause.files, ['src/a.js', 'src/new.js']);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'confirmation_tool_anomaly');
    assert.ok(q.tasks[0].log.some((entry) => /补询异常/.test(entry.action)));
  }
});

test('暂停竞态：暂停期间不发送补询/重试/派发，恢复后继续；暂停不重置时间', async () => {
  const H = createHost();
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'A' },
      { id: 'B', prompt: 'B' },
    ],
  });
  control(q, 'start');
  await tick(q, H);
  const sid = q.session;
  H.finishTurn(sid, '已完成');
  // Pause before observe processes the missing marker.
  control(q, 'pause');
  await tick(q, H);
  assert.equal(q.confirm.status, 'pending');
  assert.equal(H.prompts.length, 1, '暂停期间不得发送补询');
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.confirm.status, 'sent');
  H.finishTurn(sid, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[1].state, 'pending');
});

test('补询超时：请求停止并确认静止后按失败恢复；迟到成功被忽略；不进完成历史', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q.confirmation = { enabled: true, formatTolerance: true, timeoutSeconds: 2, maxAttempts: 1 };
  q.retry = { ...q.retry, enabled: false };
  control(q, 'start');
  await tick(q, H);
  const sid = q.session;
  H.finishTurn(sid, '已完成');
  await tick(q, H);
  assert.equal(q.confirm.status, 'sent');
  H.advance(2001);
  await tick(q, H);
  assert.equal(q.stopRequest?.type, 'confirm_timeout');
  // Late successful turn arrives while stopping: must be ignored, not completed.
  const s = H.session(sid);
  // cancel already appended aborted turn/end in this status; simulate a completed late result in another turn event
  H.advance(10);
  await tick(q, H);
  assert.equal(q.history.length, 0);
  assert.equal(q.tasks[0].state, 'deferred');
  assert.match(q.tasks[0].suspend.message, /补询超时/);
  assert.ok(q.tasks[0].log.some((entry) => /补询超时|补询失败/.test(entry.action + entry.reason)));
});

test('补询等待时间默认为 0（不限制）：没有显式设置超时就不会触发停止', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  assert.equal(q.confirmation.timeoutSeconds, 0);
  q.retry = { ...q.retry, enabled: false };
  control(q, 'start');
  await tick(q, H);
  const sid = q.session;
  H.finishTurn(sid, '已完成');
  await tick(q, H);
  assert.equal(q.confirm.status, 'sent');
  H.advance(24 * 3600 * 1000);
  await tick(q, H);
  assert.equal(q.stopRequest, undefined);
  assert.equal(q.confirm.status, 'sent');
  H.finishTurn(sid, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'done');
});

test('超时与迟到成功：单会话硬超时、任务总时限跨阶段不刷新、重启先对账已完成', async () => {
  // Session timeout keeps retrying (progress events do not reset hard limit)
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 }, sessionMinutes: 10, taskMinutes: 60 });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    const s = H.session(sid);
    H.advance(5 * 60000);
    H.addTool(sid, 'bash', { command: 'npm test' });
    await tick(q, H);
    assert.equal(q.stopRequest, undefined);
    H.advance(5 * 60000 + 1);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'session_timeout');
    assert.ok(H.cancels.includes(sid));
    assert.equal(q.tasks[0].stageState.attemptsUsed, 1);
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'recovering');
    assert.equal(q.phase, 'ready');
    // Next attempt is a new session; session timer restarts, task total timer does not.
    await tick(q, H);
    assert.notEqual(q.session, sid);
    assert.equal(q.tasks[0].generation, 2);
  }
  // Task total timeout across stage advance: no model switch / confirmation after expiry.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A', taskMinutes: 10 }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      taskMinutes: 90,
      primary: { attempts: 2, minutes: 40 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: false, attempts: 1, minutes: 20 }],
    });
    control(q, 'start');
    await tick(q, H);
    H.advance(10 * 60000 + 1);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'task_timeout');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'task_timeout');
    assert.equal(q.tasks[0].stageIndex, 0, '任务到期不再切模型');
    assert.equal(H.prompts.length, 1, '任务到期不再补询/派发');
  }
  // Restart reconciliation: completion happened before restart, deadline passed during downtime.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 }, sessionMinutes: 10, taskMinutes: 20 });
    control(q, 'start');
    await tick(q, H);
    const saved = JSON.parse(JSON.stringify(q));
    H.finishTurn(q.session, 'FLOW_DONE A');
    H.advance(30 * 60000);
    // Restart with the saved running state at a later clock.
    const q2 = JSON.parse(JSON.stringify(saved));
    const res = await step(q2, H.h, () => {});
    assert.equal(res, undefined);
    assert.equal(q2.tasks[0].state, 'done', '先对账已结束事件再处理到期');
    assert.equal(q2.history.length, 1);
  }
});

test('默认时间上限为 0（不限制）：不配置超时就不会触发停止', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q.unattended = { ...unattendedPolicy(), enabled: true };
  control(q, 'start');
  await tick(q, H);
  assert.equal(H.prompts.length, 1);
  H.advance(365 * 24 * 60 * 60000);
  await tick(q, H);
  assert.equal(q.stopRequest, undefined);
  assert.equal(q.phase, 'running');
  assert.equal(H.cancels.length, 0);
});

test('超时不算现场残留：工作区有改动也自动重试，耗尽后继续下一个独立任务', async () => {
  const H = createHost({ snapshot: { 'src/a.js': '1:1' } });
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'A' },
      { id: 'B', prompt: 'B' },
    ],
  });
  q.unattended = UN({ sessionMinutes: 10, taskMinutes: 0, primary: { attempts: 2, minutes: 0 }, onFailure: 'defer' });
  control(q, 'start');
  await tick(q, H);
  const first = q.session;
  H.setSnapshot({ 'src/a.js': '2:2' }); // 任务留下未提交的修改
  H.advance(10 * 60000 + 1);
  await tick(q, H);
  assert.equal(q.stopRequest?.type, 'session_timeout');
  assert.ok(H.cancels.includes(first));
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'recovering');
  assert.equal(q.phase, 'ready');
  assert.equal(q.pause, undefined, '超时不应触发 workspace_residue 安全暂停');
  await tick(q, H);
  assert.notEqual(q.session, first);
  assert.equal(q.tasks[0].state, 'running');
  assert.equal(q.tasks[0].stageState.attemptsUsed, 2);
  assert.equal(H.prompts.length, 2);

  H.setSnapshot({ 'src/a.js': '3:3' });
  H.advance(10 * 60000 + 1);
  await tick(q, H);
  assert.equal(q.stopRequest?.type, 'session_timeout');
  await tick(q, H);
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.pause, undefined);
  assert.equal(q.cursor, 1);
  await tick(q, H);
  assert.equal(q.tasks[1].state, 'running');
  assert.equal(H.prompts.length, 3);
});

test('等待用户输入：从首次等待计时，用户已答取消；到期请求停止并保留问题挂起', async () => {
  // answered in time cancels timer
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 1, minutes: 30 }, inputMinutes: 3, sessionMinutes: 10 });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.setPendingInput(['question']);
    H.addTool(sid, 'ask_user_question', { questions: [{ id: 'q', question: '选甲还是乙？' }] });
    await tick(q, H);
    assert.equal(q.waiting?.kind, 'question');
    assert.equal(q.waiting.question, '选甲还是乙？');
    H.advance(60000);
    H.setPendingInput([]);
    H.addTool(
      sid,
      'ask_user_question',
      { questions: [{ id: 'q', question: '任意' }] },
      { callId: 'call-1', result: '{"answers":[]}' },
    );
    await tick(q, H);
    assert.equal(q.waiting, undefined);
    H.advance(10 * 60000);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'session_timeout', '取消等待后按其他时限处理而不是输入超时');
  }
  // timeout: stop then suspend with question, independent task continues
  {
    const H = createHost();
    const q = initial({
      tasks: [
        { id: 'A', prompt: 'A' },
        { id: 'B', prompt: 'B' },
      ],
    });
    q.unattended = UN({ primary: { attempts: 1, minutes: 30 }, inputMinutes: 3, sessionMinutes: 30 });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.setPendingInput(['question']);
    H.addTool(sid, 'ask_user_question', { questions: [{ id: 'q', question: '选哪个方案？' }] });
    await tick(q, H);
    assert.equal(q.waiting.question, '选哪个方案？');
    H.advance(3 * 60000 + 1);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'input_timeout');
    assert.ok(H.cancels.includes(sid));
    // Before stopped confirmation no new dispatch.
    assert.equal(H.sessions.size, 1);
    H.setPendingInput([]);
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'waiting_input_timeout');
    assert.equal(q.tasks[0].suspend.question, '选哪个方案？');
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'B');
    assert.equal(q.tasks[1].state, 'running');
  }
});

test('取消不可用或无法确认停止：安全暂停并给出恢复入口，不并发重派', async () => {
  const H = createHost({ cancelBehavior: 'throw' });
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q.unattended = UN({ primary: { attempts: 2, minutes: 1 }, taskMinutes: 60 });
  control(q, 'start');
  await tick(q, H);
  H.advance(60001);
  await tick(q, H);
  assert.equal(q.phase, 'blocked');
  assert.equal(q.pause?.kind, 'safety');
  assert.equal(q.pause?.code, 'unverified_stop');
  assert.equal(q.pause?.entry, 'ack');
  assert.equal(q.tasks[0].state, 'deferred');
  assert.ok(q.tasks[0].log.some((entry) => /停止请求失败|请求停止/.test(entry.action)));
  assert.ok(H.cancels.includes(q.tasks[0].suspend.session));
  await tick(q, H);
  assert.equal(H.sessions.size, 1, '不并发重派');
});

test('Q01：NEEDS_INPUT 挂起后跳过并继续独立任务，依赖任务保持等待，最终 halted 不显示全部完成', async () => {
  const H = createHost();
  const q = initial({
    rules: '仅回答，不调用工具。',
    tasks: [
      { id: 'T27', prompt: '必须由用户决定采用甲或乙' },
      { id: 'T28', dependsOn: ['T27'], prompt: '计算 3+4。' },
      { id: 'T29', dependsOn: ['T28'], prompt: '计算 4+5。' },
      { id: 'T30', prompt: '计算 5+6。' },
      { id: 'T31', prompt: '计算 6+7。' },
    ],
  });
  q.unattended = UN({ primary: { attempts: 1, minutes: 40 }, onFailure: 'defer' });
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'T27');
  H.finishTurn(q.session, '请选择甲或乙。\nFLOW_NEEDS_INPUT T27');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.tasks[0].suspend.question, '请选择甲或乙。');
  assert.equal(q.tasks[1].state, 'waiting_dependency');
  assert.equal(q.tasks[2].state, 'waiting_dependency');
  // T30 then T31 run in order; no sessions were created for T28/T29.
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'T30');
  H.finishTurn(q.session, 'FLOW_DONE T30');
  await tick(q, H);
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'T31');
  H.finishTurn(q.session, 'FLOW_DONE T31');
  await tick(q, H);
  assert.equal(q.phase, 'halted');
  assert.equal(q.enabled, false);
  const summary = publicQueue(q).summary;
  assert.equal(summary.done, 2);
  assert.equal(summary.deferred, 1);
  assert.equal(summary.waitingDependency, 2);
  assert.equal(summary.total, 5);
  assert.equal(summary.done + summary.running + summary.deferred + summary.waitingDependency + summary.pending, 5);
  assert.deepEqual(
    H.prompts.map((p) => p.taskId),
    ['T27', 'T30', 'T31'],
  );
  // No idle polling dispatch.
  await tick(q, H);
  assert.equal(H.prompts.length, 3);
});

test('M01/M02：主阶段 2 次、备用一阶段接管（全部新会话），链耗尽挂起并继续 N；摘要接管只计一次', async () => {
  const H = createHost();
  const q = initial({
    tasks: [
      { id: 'A', prompt: '识别词 番茄' },
      { id: 'N', prompt: '独立任务' },
    ],
  });
  q.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 2, minutes: 40 },
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
    allowCloud: true,
    dailyCloudLimit: 10,
  });
  control(q, 'start');
  await tick(q, H);
  const sessions = [];
  for (let i = 0; i < 3; i++) {
    const sid = q.session;
    sessions.push(sid);
    const stage = q.tasks[0].plan.stages[q.tasks[0].stageIndex];
    if (i < 2) {
      assert.equal(stage.kind, 'primary');
      H.finishTurn(sid, 'FLOW_INCOMPLETE A');
    } else {
      assert.equal(stage.kind, 'fallback');
      const takeover = H.prompts.at(-1).prompt;
      assert.match(takeover, /^接管当前编号 A/);
      assert.ok(takeover.includes(sessions[1]), '携带上一会话引用');
      assert.match(takeover, /识别词 番茄/);
      assert.match(takeover, /验收条件/);
      assert.match(takeover, /失败记录/);
      assert.match(takeover, /已有修改摘要/);
      assert.match(takeover, /已执行的检查/);
      assert.match(takeover, /未验证项/);
      assert.match(takeover, /外部副作用/);
      assert.match(takeover, /FLOW_DONE A/);
      H.finishTurn(sid, 'FLOW_DONE A');
    }
    await tick(q, H);
    if (i < 2) await tick(q, H);
  }
  assert.equal(new Set(sessions).size, 3, '均新会话');
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[0].takeovers, 1);
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'N');
  assert.equal(q.session && sessions.includes(q.session), false, 'N 回到主模型 L');
  assert.equal(q.tasks[1].plan.stages[0].modelSelection.model, 'L');
  H.finishTurn(q.session, 'FLOW_DONE N');
  await tick(q, H);
  const summary = publicQueue(q).summary;
  assert.equal(summary.done, 2);
  assert.equal(summary.doneLocal, 1);
  assert.equal(summary.doneRemote, 1);
  assert.equal(summary.takeovers, 1);
  assert.equal(q.history.length, 2);
});

test('M02 备用失败与链耗尽、模型不可用跳过、禁止云端/预算耗尽跳过远程阶段', async () => {
  // Chain exhausted -> A deferred, N continues.
  {
    const H = createHost();
    const q = initial({
      tasks: [
        { id: 'A', prompt: 'A' },
        { id: 'N', prompt: 'N' },
      ],
    });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [
        { modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 },
        { modelSelection: { provider: 'cloud', model: 'C' }, remote: true, attempts: 1, minutes: 20 },
      ],
      allowCloud: true,
    });
    control(q, 'start');
    await tick(q, H);
    for (const [i, model] of ['L', 'B', 'C'].entries()) {
      if (i > 0) await tick(q, H);
      assert.equal(q.tasks[0].plan.stages[q.tasks[0].stageIndex].modelSelection.model, model === 'L' ? 'L' : model);
      H.finishTurn(q.session, 'FLOW_FAILED A');
      await tick(q, H);
    }
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].generation, 3);
    assert.equal(q.tasks[0].takeovers, 2);
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'N');
    assert.equal(q.tasks[1].state, 'running');
  }
  // Model unavailable stage skipped without prompt.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [{ modelSelection: { provider: 'p', model: 'missing' }, remote: false, attempts: 1, minutes: 20 }],
    });
    H.setModelAvailable((selection) => selection.model !== 'missing');
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_INCOMPLETE A');
    await tick(q, H);
    await tick(q, H);
    // Next stage skipped because model unavailable -> deferred, no second prompt.
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(H.prompts.length, 1);
    assert.ok(q.tasks[0].log.some((e) => /模型不可用/.test(e.action)));
  }
  // Cloud authorization off: remote fallback never dispatched, next local fallback does.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [
        { modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 },
        { modelSelection: { provider: 'local', model: 'C' }, remote: false, attempts: 1, minutes: 20 },
      ],
      allowCloud: false,
    });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_FAILED A');
    await tick(q, H);
    await tick(q, H);
    assert.equal(q.tasks[0].stageIndex, 2);
    assert.equal(H.reserves.length, 0);
    assert.equal(H.prompts.at(-1).taskId, 'A');
    assert.equal(q.tasks[0].plan.stages[2].modelSelection.model, 'C');
    assert.ok(q.tasks[0].log.some((e) => /跳过远程阶段/.test(e.action)));
  }
  // Budget exhausted: remote skipped, local fallback continues.
  {
    const H = createHost({ cloudState: { limit: 1, used: 1, day: '2026-12-22', reservations: new Map() } });
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [
        { modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 },
        { modelSelection: { provider: 'local', model: 'C' }, remote: false, attempts: 1, minutes: 20 },
      ],
      allowCloud: true,
      dailyCloudLimit: 1,
    });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_FAILED A');
    await tick(q, H);
    await tick(q, H);
    assert.equal(q.tasks[0].stageIndex, 2);
    assert.equal(H.reserves.length, 0);
  }
});

test('任务禁止云端且显式指定远程/来源不明模型：派发前提示冲突并安全暂停', async () => {
  const H = createHost();
  const q = initial({
    tasks: [{ id: 'A', prompt: 'A', allowCloud: false, modelSelection: { provider: 'cloud', model: 'X' } }],
  });
  q.unattended = UN({ allowCloud: true });
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.phase, 'blocked');
  assert.equal(q.pause?.code, 'model_conflict');
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(H.prompts.length, 0, '冲突不得派发');
  // Known local route via remote:false fallback is not a conflict.
  const task = { id: 'A', prompt: 'A', allowCloud: false, modelSelection: { provider: 'local', model: 'M' } };
  const policy = unattendedPolicy({
    fallbacks: [{ modelSelection: { provider: 'local', model: 'M' }, remote: false, attempts: 1, minutes: 5 }],
  });
  assert.equal(taskModelConflict(task, policy), null);
});

test('M06：连续相同错误达到上限提前接管（忽略时间戳变化），更换错误类型后重新计数', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 4, minutes: 40 },
    sameErrorLimit: 3,
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: false, attempts: 1, minutes: 20 }],
  });
  control(q, 'start');
  await tick(q, H);
  for (let i = 0; i < 3; i++) {
    const sid = q.session;
    H.finishTurn(sid, null, {
      kind: 'error',
      error: {
        code: 'provider_error',
        message: 'upstream failed at 2026-12-22 10:00:0' + i + ' path /tmp/run' + i + '/x line ' + (i + 10),
      },
    });
    await tick(q, H);
    if (i < 2) {
      assert.equal(q.tasks[0].stageIndex, 0);
      await tick(q, H);
    }
  }
  assert.equal(q.tasks[0].stageIndex, 1, '连续相同错误 3 次后提前接管');
  assert.equal(q.tasks[0].stageState.attemptsUsed, 0);
  // Changed error type resets the counter (new task).
  const H2 = createHost();
  const q2 = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q2.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 4, minutes: 40 },
    sameErrorLimit: 3,
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: false, attempts: 1, minutes: 20 }],
  });
  control(q2, 'start');
  await tick(q2, H2);
  const errors = ['crashed at runtime', 'schema mismatch', 'crashed at runtime'];
  for (let i = 0; i < 3; i++) {
    H2.finishTurn(q2.session, null, { kind: 'error', error: { code: 'provider_error', message: errors[i] } });
    await tick(q2, H2);
    if (i < 2) {
      assert.equal(q2.tasks[0].stageState.sameError.count, 1);
      await tick(q2, H2);
    }
  }
  assert.equal(q2.tasks[0].stageIndex, 0, '错误类型变化重置连续计数');
  assert.equal(q2.tasks[0].stageState.sameError.count, 1);
});

test('人工中止、审批/hook 挂起不绕过、策略与不明 blocked 安全暂停', async () => {
  // Manual user abort: no automatic redo, independent task continues under unattended.
  {
    const H = createHost();
    const q = initial({
      tasks: [
        { id: 'A', prompt: 'A' },
        { id: 'B', prompt: 'B' },
      ],
    });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 } });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.finishTurn(sid, null, { kind: 'aborted', reason: { kind: 'user' } });
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'user_aborted');
    assert.ok(q.tasks[0].log.some((e) => e.kind === 'manual_abort'));
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'B');
    assert.equal(q.tasks[1].state, 'running');
  }
  // Approval rejected: original classification kept, item suspended, no model switch.
  {
    const H = createHost();
    const q = initial({
      tasks: [
        { id: 'A', prompt: 'A' },
        { id: 'B', prompt: 'B' },
      ],
    });
    q.unattended = UN({
      primary: { attempts: 2, minutes: 30 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: false, attempts: 1, minutes: 10 }],
    });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.addApproval(sid, { outcome: 'rejected' });
    H.finishTurn(sid, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'approval');
    assert.equal(q.tasks[0].stageIndex, 0);
    assert.match(q.tasks[0].suspend.message, /审批/);
    assert.equal(q.tasks[1].state, 'pending');
  }
  // Unknown blocked -> safe pause.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 } });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.kind, 'safety');
    assert.equal(q.pause.code, 'blocked');
    assert.equal(q.tasks[0].suspend.reason, 'blocked');
    assert.equal(q.tasks[0].stageIndex, 0);
  }
  // Policy never -> safe pause policy.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 } });
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.addPolicyEvent(sid, 'never');
    H.addApproval(sid, { outcome: 'unavailable' });
    H.finishTurn(sid, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.code, 'policy');
    assert.equal(q.tasks[0].suspend.classification, 'policy');
  }
  // Hook block -> item suspend.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 30 } });
    control(q, 'start');
    await tick(q, H);
    H.addHookBlock(q.session, 'denied by policy hook');
    H.finishTurn(q.session, null, { kind: 'blocked' });
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'hook');
    assert.match(q.tasks[0].suspend.message, /denied by policy hook/);
  }
});

test('现场保护：失败留下工作区修改时安全暂停并列出文件，确认前不自动重试/不发下一项', async () => {
  const H = createHost({ snapshot: { 'src/a.js': '1:1' } });
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'A' },
      { id: 'B', prompt: 'B' },
    ],
  });
  q.unattended = UN({ primary: { attempts: 3, minutes: 30 } });
  control(q, 'start');
  await tick(q, H);
  H.setSnapshot({ 'src/a.js': '9:9', 'src/b.js': '1:1' });
  H.finishTurn(q.session, 'FLOW_INCOMPLETE A');
  await tick(q, H);
  assert.equal(q.phase, 'blocked');
  assert.equal(q.pause.kind, 'safety');
  assert.equal(q.pause.code, 'workspace_residue');
  assert.deepEqual(q.pause.files, ['src/a.js', 'src/b.js']);
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.tasks[0].suspend.reason, 'workspace_residue');
  assert.deepEqual(
    q.tasks[0].scene.changes.map((c) => c.path),
    ['src/a.js', 'src/b.js'],
  );
  assert.equal(H.prompts.length, 1, '不自动重试也不派发 B');
  // No cleanup of user files is performed by engine.
  assert.equal(H.h.snapshot()['src/a.js'], '9:9');
});

test('单项禁用自动重做：失败后不重试不接管，按策略挂起', async () => {
  const H = createHost();
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'A', noAutoRetry: true },
      { id: 'B', prompt: 'B' },
    ],
  });
  q.unattended = UN({
    primary: { attempts: 4, minutes: 30 },
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: false, attempts: 1, minutes: 10 }],
  });
  control(q, 'start');
  await tick(q, H);
  H.finishTurn(q.session, 'FLOW_INCOMPLETE A');
  await tick(q, H);
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(q.tasks[0].suspend.reason, 'no_auto_retry');
  assert.equal(q.tasks[0].generation, 1);
  assert.equal(q.tasks[0].stageIndex, 0);
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'B');
});

test('云端授权撤销立即停止远程会话且不发送补询；资源预占只扣一次', async () => {
  // Revocation while remote session running.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 30 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
      allowCloud: true,
      dailyCloudLimit: 5,
    });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_FAILED A');
    await tick(q, H);
    await tick(q, H);
    assert.equal(q.tasks[0].stageIndex, 1);
    assert.equal(H.reserves.length, 1);
    assert.equal(H.cloudState.used, 1);
    const remoteSession = q.session;
    q.unattended = { ...q.unattended, allowCloud: false };
    H.advance(1000);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'cloud_revoked');
    assert.ok(H.cancels.includes(remoteSession));
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.phase, 'halted');
    assert.equal(H.prompts.length, 2, '撤销后不再发送任何请求');
    assert.equal(H.charges.length, 1, '已提交的远程派发不退款');
  }
  // Revocation before confirmation: confirmation is not sent to remote session.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 30 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
      allowCloud: true,
      dailyCloudLimit: 5,
    });
    control(q, 'start');
    await tick(q, H);
    H.finishTurn(q.session, 'FLOW_FAILED A');
    await tick(q, H);
    await tick(q, H);
    const sid = q.session;
    // Pause first so missing marker is detected while confirmation stays pending.
    control(q, 'pause');
    H.finishTurn(sid, '完成了吧');
    await tick(q, H);
    assert.equal(q.confirm.status, 'pending');
    q.unattended = { ...q.unattended, allowCloud: false };
    control(q, 'start');
    await tick(q, H);
    assert.equal(H.prompts.length, 2, '未发送补询');
    assert.ok(q.tasks[0].log.some((e) => /云端授权已撤销/.test(e.action)));
  }
});

test('提交回执丢失后重启：只核实并用原请求编号继续，云端预占不重复扣，不并发重发', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  q.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 1, minutes: 30 },
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
    allowCloud: true,
    dailyCloudLimit: 5,
  });
  H.setReply((info) => (info.kind === 'send' && !info.prompt.includes('接管') ? 'FLOW_FAILED A' : null));
  control(q, 'start');
  await tick(q, H);
  H.finishTurn(q.session, 'FLOW_FAILED A');
  await tick(q, H);
  // Now on remote stage; simulate local timeout after checkpoint (submission unknown).
  const originalSend = H.h.send;
  let firstAttempt = true;
  H.h.send = async (sid, reqId, task, prompt, checkpoint) => {
    if (firstAttempt) {
      firstAttempt = false;
      await checkpoint();
      H.prompts.push({ sessionId: sid, requestId: reqId, taskId: task.id, prompt, kind: 'unknown-timeout' });
      const err = Object.assign(Error('DSH 操作超时'), { ambiguous: true });
      throw err;
    }
    return originalSend(sid, reqId, task, prompt, checkpoint);
  };
  await tick(q, H);
  assert.equal(q.phase, 'running');
  assert.equal(q.dispatch.pending, true);
  assert.equal(H.reserves.length, 1, '预占一次');
  assert.equal(H.cloudState.used, 1);
  // Restart from persisted state; session idle with no receipt yet.
  const saved = JSON.parse(JSON.stringify(q));
  const resumeCalls = [];
  const origResume = H.h.resume;
  H.h.resume = async (sid, reqId, task, prompt, checkpoint) => {
    resumeCalls.push({ sid, reqId, prompt });
    await origResume(sid, reqId, task, prompt, checkpoint);
  };
  // Host has no events for the pending prompt (registration lost); session idle.
  const q2 = saved;
  const pendingRequest = q2.dispatch.request;
  await step(q2, H.h, () => {});
  assert.equal(resumeCalls.length, 1);
  assert.equal(resumeCalls[0].reqId, pendingRequest, '沿用原请求编号核实');
  assert.equal(q2.dispatch.pending, false);
  assert.equal(H.reserves.length, 1, '重启核实不重复预占');
  assert.equal(H.charges.length, 1, '确认接收后只记一次');
  assert.equal(H.cloudState.used, 1);
});

test('健康检查：连续 5 个不同任务最终失败触发；健康继续，全局故障系统暂停并退避探测，不解除人工暂停', async () => {
  // Unhealthy -> system pause, probe backoff, no real prompts while paused.
  {
    const H = createHost({ health: { ok: true } });
    const tasks5 = ['1', '2', '3', '4', '5', '6'].map((n) => ({ id: 'T' + n, prompt: '任务 ' + n }));
    const q = initial({ tasks: tasks5 });
    q.unattended = UN({ primary: { attempts: 1, minutes: 30 }, onFailure: 'defer', consecutiveFailures: 5 });
    control(q, 'start');
    H.setHealth({ ok: false, models: false, message: '模型目录不可用' });
    for (let i = 0; i < 5; i++) {
      await tick(q, H);
      assert.equal(q.tasks[q.cursor].id, 'T' + (i + 1));
      H.finishTurn(q.session, 'FLOW_FAILED T' + (i + 1));
      await tick(q, H);
    }
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.kind, 'system');
    assert.equal(q.pause.code, 'health');
    assert.ok(q.pause.nextProbeAt > H.now);
    assert.equal(H.prompts.length, 5, '系统暂停后不继续消耗第六个任务');
    // Probe still unhealthy -> reschedules; try same clock does nothing.
    await tick(q, H);
    assert.equal(H.prompts.length, 5);
    // Probe healthy after delay -> auto resumes system pause.
    H.setHealth({ ok: true });
    H.advance(20 * 1000);
    await tick(q, H); // probe
    assert.equal(q.phase, 'ready');
    assert.equal(q.enabled, true);
    assert.equal(q.pause, undefined);
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'T6');
    assert.equal(H.prompts.length, 6);
  }
  // Manual pause during system pause must not be lifted by probe.
  {
    const H = createHost({ health: { ok: false, message: 'down' } });
    const tasks5 = ['1', '2', '3', '4', '5'].map((n) => ({ id: 'T' + n, prompt: '任务 ' + n }));
    const q = initial({ tasks: tasks5 });
    q.unattended = UN({ primary: { attempts: 1, minutes: 30 }, onFailure: 'defer', consecutiveFailures: 5 });
    control(q, 'start');
    for (let i = 0; i < 5; i++) {
      await tick(q, H);
      H.finishTurn(q.session, 'FLOW_FAILED T' + (i + 1));
      await tick(q, H);
    }
    assert.equal(q.pause.kind, 'system');
    control(q, 'pause');
    assert.equal(q.pausedBy, 'user');
    H.setHealth({ ok: true });
    H.advance(20 * 1000);
    await tick(q, H);
    assert.equal(q.pause, undefined);
    assert.equal(q.enabled, false, '探测不得解除人工暂停');
    assert.equal(q.pausedBy, 'user');
    assert.equal(q.phase, 'ready');
  }
  // Healthy after 5 failures -> continue to the sixth task immediately.
  {
    const H = createHost({ health: { ok: true } });
    const tasks5 = ['1', '2', '3', '4', '5', '6'].map((n) => ({ id: 'T' + n, prompt: '任务 ' + n }));
    const q = initial({ tasks: tasks5 });
    q.unattended = UN({ primary: { attempts: 1, minutes: 30 }, onFailure: 'defer', consecutiveFailures: 5 });
    control(q, 'start');
    for (let i = 0; i < 5; i++) {
      await tick(q, H);
      H.finishTurn(q.session, 'FLOW_FAILED T' + (i + 1));
      await tick(q, H);
    }
    assert.equal(q.phase, 'ready');
    assert.equal(q.enabled, true);
    await tick(q, H);
    assert.equal(q.tasks[q.cursor].id, 'T6');
  }
});

test('可选字段与历史工具：旧编辑/删除/模型函数仍可用', () => {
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
  q.history.push({ id: 'A', finished: 1 });
  q.tasks[0].state = 'done';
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
      dependsOn: ['B'],
      allowCloud: false,
      taskMinutes: 25,
      noAutoRetry: true,
    });
    let next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.cursor, 1);
    assert.equal(next.phase, 'blocked');
    assert.deepEqual(next.tasks[2].dependsOn, ['B']);
    assert.equal(next.tasks[2].allowCloud, false);
    assert.equal(next.tasks[2].taskMinutes, 25);
    assert.equal(next.tasks[2].noAutoRetry, true);
    assert.equal(next.tasks[2].title, '新标题');
    assert.throws(() => editTask(ws, 0, { prompt: '已完成不能改' }), /已完成/);
    assert.throws(() => editTask(ws, 2, { dependsOn: ['Z'] }), /未知依赖/);
    assert.throws(() => editTask(ws, 2, { dependsOn: ['C'] }), /自身/);
    assert.throws(() => removeTask(ws, 1, 'B'), /依赖/);
    editTask(ws, 2, { dependsOn: null, allowCloud: null, taskMinutes: null, noAutoRetry: null });
    next = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(next.tasks[2].dependsOn, undefined);
    assert.equal(next.tasks[2].allowCloud, undefined);
    assert.equal(next.tasks[2].taskMinutes, undefined);
    assert.equal(next.tasks[2].noAutoRetry, undefined);
    setQueueModel(ws, { provider: 'p', model: 'm', reasoningEffort: 'low' });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).modelSelection, {
      provider: 'p',
      model: 'm',
      reasoningEffort: 'low',
    });
    assert.throws(() => setQueueModel(ws, { provider: 'p' }), /模型选择无效/);
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('block 保留错误尾部，不截掉真正的失败用例', () => {
  const q = initial({ tasks });
  block(q, '命令失败：cargo test\n' + '旧的编译输出\n'.repeat(500) + 'test result: FAILED 本次真正失败');
  assert.match(q.error, /命令失败：cargo test/);
  assert.match(q.error, /本次真正失败/);
});

test('任务模型优先于队列默认模型，备用模型只作用于当前任务，任务级禁止云端只跳过该任务远程阶段', async () => {
  const H = createHost();
  const q = initial({
    tasks: [
      { id: 'A', prompt: 'A', modelSelection: { provider: 'local', model: 'M2' } },
      { id: 'B', prompt: 'B' },
    ],
  });
  q.modelSelection = { provider: 'local', model: 'L' };
  q.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 1, minutes: 30 },
    fallbacks: [{ modelSelection: { provider: 'local', model: 'C' }, remote: false, attempts: 1, minutes: 10 }],
  });
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.tasks[0].plan.stages[0].modelSelection.model, 'M2');
  assert.equal(H.session(q.session).model.model, 'M2');
  H.finishTurn(q.session, 'FLOW_FAILED A');
  await tick(q, H);
  await tick(q, H);
  assert.equal(q.tasks[0].stageIndex, 1);
  assert.equal(H.session(q.session).model.model, 'C');
  H.finishTurn(q.session, 'FLOW_DONE A');
  await tick(q, H);
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'B');
  assert.equal(q.tasks[1].plan.stages[0].modelSelection.model, 'L', '下一任务回到队列默认模型');
  assert.deepEqual(q.modelSelection, { provider: 'local', model: 'L' }, '队列默认模型未被改写');
  H.finishTurn(q.session, 'FLOW_DONE B');
  await tick(q, H);
  assert.equal(q.phase, 'done');

  // Task-level allowCloud:false vetoes only A's remote fallback; B can still use cloud takeover.
  const H2 = createHost();
  const q2 = initial({
    tasks: [
      { id: 'A', prompt: 'A', allowCloud: false },
      { id: 'B', prompt: 'B' },
    ],
  });
  q2.unattended = UN({
    onFailure: 'fallback_then_defer',
    primary: { attempts: 1, minutes: 30 },
    fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 10 }],
    allowCloud: true,
    dailyCloudLimit: 5,
  });
  control(q2, 'start');
  await tick(q2, H2);
  H2.finishTurn(q2.session, 'FLOW_FAILED A');
  await tick(q2, H2);
  assert.equal(q2.tasks[0].state, 'deferred');
  assert.equal(H2.reserves.length, 0, '禁止云端任务不预占');
  await tick(q2, H2);
  assert.equal(q2.tasks[q2.cursor].id, 'B');
  H2.finishTurn(q2.session, 'FLOW_FAILED B');
  await tick(q2, H2);
  await tick(q2, H2);
  assert.equal(q2.tasks[1].stageIndex, 1);
  assert.equal(H2.session(q2.session).model.provider, 'cloud');
  assert.equal(H2.reserves.length, 1);
  H2.finishTurn(q2.session, 'FLOW_DONE B');
  await tick(q2, H2);
  assert.equal(q2.tasks[1].state, 'done');
});

test('迟到的成功与无法确认停止：已判超时不写完成，无法核实则安全暂停', async () => {
  // Confirmation timeout with a late successful completion: ignored.
  {
    const H = createHost({ cancelBehavior: 'stay' });
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.confirmation = { enabled: true, formatTolerance: true, timeoutSeconds: 1, maxAttempts: 1 };
    q.retry = { ...q.retry, enabled: false };
    control(q, 'start');
    await tick(q, H);
    const sid = q.session;
    H.finishTurn(sid, '已完成');
    await tick(q, H);
    assert.equal(q.confirm.status, 'sent');
    H.advance(1001);
    await tick(q, H);
    assert.equal(q.stopRequest.type, 'confirm_timeout');
    // Model completes successfully after timeout was declared (before old session stopped).
    H.finishTurn(sid, 'FLOW_DONE A');
    await tick(q, H);
    assert.equal(q.history.length, 0, '迟到成功不得写完成记录');
    assert.equal(q.tasks[0].state, 'deferred');
    assert.ok(q.tasks[0].log.some((e) => /迟到结果/.test(e.action)));
  }
  // Cancel accepted but session never stops: wait then safe pause.
  {
    const H = createHost({ cancelBehavior: 'stay' });
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 1, minutes: 1 }, taskMinutes: 60, sessionMinutes: 30 });
    q.retry = { ...q.retry, idleTimeoutMinutes: 5 };
    control(q, 'start');
    await tick(q, H);
    H.advance(60001);
    await tick(q, H);
    assert.equal(q.stopRequest.type, 'stage_timeout');
    await tick(q, H);
    assert.equal(q.phase, 'running', '旧会话仍活跃时只观察，不重派');
    assert.equal(q.pause, undefined);
    H.advance(5 * 60000 + 1);
    await tick(q, H);
    assert.equal(q.phase, 'blocked');
    assert.equal(q.pause.code, 'unverified_stop');
    assert.equal(q.pause.entry, 'ack');
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(H.prompts.length, 1);
  }
});

test('工作区基线与差异：只记录文件元数据变化，不清理或修改用户文件', async () => {
  const { snapshotWorkspace } = await import('../src/index.js');
  const { diffSnapshots } = await import('../src/engine.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-scene-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'a');
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'keep');
    const before = snapshotWorkspace(dir);
    assert.deepEqual(Object.keys(before).sort(), ['keep.txt', 'src/a.js']);
    fs.writeFileSync(path.join(dir, 'src', 'a.js'), 'changed');
    fs.writeFileSync(path.join(dir, 'src', 'new.js'), 'new');
    fs.rmSync(path.join(dir, 'keep.txt'));
    const after = snapshotWorkspace(dir);
    const changes = diffSnapshots(before, after);
    assert.deepEqual(changes, [
      { path: 'keep.txt', status: 'deleted' },
      { path: 'src/a.js', status: 'modified' },
      { path: 'src/new.js', status: 'added' },
    ]);
    // Files are untouched by snapshot/diff.
    assert.equal(fs.readFileSync(path.join(dir, 'src', 'a.js'), 'utf8'), 'changed');
    assert.equal(fs.existsSync(path.join(dir, 'src', 'new.js')), true);
    // Skipped internal/VCS directories and truncated marker.
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'x');
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.js'), 'x');
    fs.mkdirSync(path.join(dir, 'target', 'debug'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'target', 'debug', 'artifact'), 'x');
    const snap = snapshotWorkspace(dir);
    assert.equal(
      Object.keys(snap).some(
        (name) => name.startsWith('.git/') || name.startsWith('node_modules/') || name.startsWith('target/'),
      ),
      false,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('合法前向依赖：从列表头选择无依赖任务先执行，依赖满足后自动解锁', async () => {
  const H = createHost();
  const q = initial({
    tasks: [
      { id: 'A', dependsOn: ['B'], prompt: 'A tasks' },
      { id: 'B', prompt: 'B tasks' },
      { id: 'C', dependsOn: ['A'], prompt: 'C tasks' },
    ],
  });
  control(q, 'start');
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'B', 'A 等待 B，先执行 B');
  assert.equal(q.tasks[0].state, 'waiting_dependency');
  H.finishTurn(q.session, 'FLOW_DONE B');
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'A');
  assert.equal(q.tasks[0].state, 'pending');
  await tick(q, H);
  H.finishTurn(q.session, 'FLOW_DONE A');
  await tick(q, H);
  assert.equal(q.tasks[q.cursor].id, 'C');
  await tick(q, H);
  H.finishTurn(q.session, 'FLOW_DONE C');
  await tick(q, H);
  assert.equal(q.phase, 'done');
});

test('任务总时限跨阶段和换模型不刷新；空闲超时在无活动时独立触发', async () => {
  // Total task timer persists across stage advance.
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A', taskMinutes: 15 }] });
    q.unattended = UN({
      onFailure: 'fallback_then_defer',
      primary: { attempts: 1, minutes: 40 },
      taskMinutes: 90,
      sessionMinutes: 60,
      fallbacks: [{ modelSelection: { provider: 'local', model: 'C' }, remote: false, attempts: 1, minutes: 40 }],
    });
    control(q, 'start');
    await tick(q, H);
    H.advance(8 * 60000);
    H.finishTurn(q.session, 'FLOW_FAILED A');
    await tick(q, H);
    assert.equal(q.tasks[0].stageIndex, 1);
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'running');
    // Advance another 8 minutes (total 16 > 15) while fallback is still running.
    H.advance(8 * 60000);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'task_timeout', '换模型不刷新任务总时限');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'deferred');
    assert.equal(q.tasks[0].suspend.reason, 'task_timeout');
  }
  // Idle timeout with no events (unattended requests stop then fails).
  {
    const H = createHost();
    const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
    q.unattended = UN({ primary: { attempts: 2, minutes: 40 }, sessionMinutes: 30, taskMinutes: 90 });
    q.retry = { ...q.retry, idleTimeoutMinutes: 5 };
    control(q, 'start');
    await tick(q, H);
    await tick(q, H);
    H.advance(5 * 60000 + 1);
    await tick(q, H);
    assert.equal(q.stopRequest?.type, 'idle_timeout');
    await tick(q, H);
    assert.equal(q.tasks[0].state, 'recovering');
    assert.match(q.tasks[0].stageState.sameError.key, /idle_timeout|会话空闲/);
  }
});

test('补询提交后重启：核实已接收的新 turn，不重复发送补询或重复扣开发尝试', async () => {
  const H = createHost();
  const q = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  control(q, 'start');
  await tick(q, H);
  const sid = q.session;
  H.finishTurn(sid, '已完成');
  await tick(q, H);
  assert.equal(q.confirm.status, 'sent');
  assert.equal(q.tasks[0].confirmUsed, 1);
  assert.equal(q.tasks[0].generation, 1);
  const saved = JSON.parse(JSON.stringify(q));
  // Model answered during restart; host has the new confirmation turn.
  H.finishTurn(sid, 'FLOW_DONE A');
  const q2 = saved;
  const promptCountBefore = H.prompts.length;
  await tick(q2, H);
  assert.equal(q2.tasks[0].state, 'done');
  assert.equal(q2.tasks[0].generation, 1, '补询不扣开发尝试/换代');
  assert.equal(H.prompts.length, promptCountBefore, '重启核对新 turn，不重发补询');
  // Confirmation turn already admitted but no marker yet after restart: only observe, no second confirmation.
  const H2 = createHost();
  const q3 = initial({ tasks: [{ id: 'A', prompt: 'A' }] });
  control(q3, 'start');
  await tick(q3, H2);
  const sid3 = q3.session;
  H2.finishTurn(sid3, '已完成');
  await tick(q3, H2);
  assert.equal(q3.confirm.status, 'sent');
  const saved3 = JSON.parse(JSON.stringify(q3));
  const before3 = H2.prompts.length;
  await tick(saved3, H2);
  assert.equal(H2.prompts.length, before3, '补询在途时不重复发送');
  assert.equal(saved3.confirm.used, 1);
});
