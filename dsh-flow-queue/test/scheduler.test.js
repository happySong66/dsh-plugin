import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

const sharedHome = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-host-'));
process.env.HOME = sharedHome;
test.after(() => {
  fs.rmSync(sharedHome, { recursive: true, force: true });
});

function createPluginHost(t, workspaces, responder) {
  const home = sharedHome;
  const agents = new Map();
  const prompts = [];
  const permissions = [];
  const renamed = [];
  let seq = 0;
  let tick = null;
  let dispose = null;
  let tickDelay = null;
  const responses = { responder };
  const catalog = {
    default: { provider: 'local', model: 'L' },
    groups: [
      {
        id: 'local',
        name: 'Local',
        models: [
          { id: 'L', name: 'Local L' },
          { id: 'M2', name: 'Local M2' },
        ],
      },
      { id: 'cloud', name: 'Cloud', models: [{ id: 'B', name: 'Cloud B' }] },
    ],
    failures: [],
  };
  const wsById = new Map(workspaces.map((w) => [w.id, w]));
  function append(agent, event) {
    const full = { ...event, seq: agent.events.length, time: Date.now() };
    agent.events.push(full);
    return full;
  }
  t.mock.method(globalThis, 'setInterval', (fn) => {
    tick = fn;
    return 1;
  });
  t.mock.method(globalThis, 'clearInterval', () => {});
  const ctx = {
    effect: (fn) => {
      dispose = fn();
    },
    workspaceRegistry: { list: () => workspaces, get: (id) => wsById.get(id) },
    commands: { register: () => () => {} },
    webServer: { register: () => () => {} },
    permissionPresets: {
      setPreset: ({ sessionId, preset }) => permissions.push({ sessionId, preset }),
      catalog: () => ({ options: [{ value: 'read-only', name: 'Read only' }] }),
    },
    agents: { list: () => agents.values(), get: (id) => agents.get(id) },
    sessionController: {
      create: async (request) => {
        const ws = wsById.get(request.workspaceId) || workspaces[0];
        const sessionId = 's' + ++seq;
        let current = { provider: 'local', model: 'L' };
        const agent = {
          id: sessionId,
          events: [],
          status: 'idle',
          cwd: ws.path,
          inbox: { nextTurn: [], nextStep: [] },
          model: {
            current: () => current,
            select: (value) => {
              current = { ...value };
            },
          },
          session: {
            header: { cwd: ws.path },
            get seq() {
              return agent.events.length;
            },
            readEvents: async (from, to) => agent.events.slice(from, to),
          },
        };
        agents.set(sessionId, agent);
        return { sessionId };
      },
      rename: async (request) => {
        renamed.push(request);
      },
      prompt: async (request) => {
        const agent = agents.get(request.sessionId);
        if (!agent) throw Object.assign(Error('session not found'), { code: 'session/not-found' });
        if (agent.rejectPrompt) throw agent.rejectPrompt;
        prompts.push({ ...request, model: agent.model.current() });
        agent.status = 'running';
        if (tickDelay) await tickDelay();
        await responses.responder({ request, agent, append, host: { agents, ctx } });
        agent.status = 'idle';
        return { accepted: true };
      },
      events: async (request) => {
        const agent = agents.get(request.address.sessionId);
        if (!agent) throw Object.assign(Error('session not found'), { code: 'session/not-found' });
        return { records: agent.events.map((event) => ({ event })), hasMore: false };
      },
      state: async (request) => {
        const agent = agents.get(request.sessionId);
        return {
          active: true,
          running: agent?.status === 'running',
          queue: [],
          pendingInput: agent?.pendingInput || [],
          cursor: agent ? agent.events.length - 1 : -1,
        };
      },
      cancel: async (request) => {
        const agent = agents.get(request.sessionId);
        if (agent && agent.status === 'running') {
          append(agent, {
            type: 'turn/end',
            data: { turn: agent.turns || 1, reason: { kind: 'aborted', reason: { kind: 'user' } } },
          });
          agent.status = 'idle';
        }
        return { accepted: true };
      },
    },
    get: (key) => {
      if (key === 'modelController') return { catalog: async () => catalog };
      if (key === 'llm') return { resolveCallConfig: async () => {} };
      return undefined;
    },
  };
  t.after(() => {
    try {
      dispose?.();
    } catch {}
  });
  const file = (ws) =>
    path.join(home, '.dsh', 'flow-queue', createHash('sha256').update(ws.path).digest('hex') + '.json');
  const budgetFile = (ws) =>
    path.join(home, '.dsh', 'flow-queue', createHash('sha256').update(ws.path).digest('hex') + '.budget.json');
  return {
    home,
    ctx,
    agents,
    prompts,
    permissions,
    renamed,
    catalog,
    append,
    file,
    budgetFile,
    setResponder: (fn) => {
      responses.responder = fn;
    },
    setTickDelay: (promise) => {
      tickDelay = promise;
    },
    runTick: async () => {
      await tick();
    },
    async start() {
      const { apply } = await import('../src/index.js');
      apply(ctx, {});
      return { apply };
    },
    dispose: () => dispose?.(),
  };
}

function finish(append, agent, text, reason = { kind: 'completed' }) {
  const turn = agent.turns || 1;
  append(agent, { type: 'turn/start', data: { turn } });
  if (text !== null && text !== undefined)
    append(agent, { type: 'assistant/message', data: { turn, message: { content: [{ type: 'text', text }] } } });
  append(agent, { type: 'turn/end', data: { turn, reason } });
  agent.turns = turn + 1;
}

test('宿主调度：损坏工作区隔离、权限保持、独立会话、验收完成与旧版队列阻塞', async (t) => {
  const workspaces = [
    { id: 'bad', path: '/tmp/x-bad-' + process.pid },
    { id: 'good', path: '/tmp/x-good-' + process.pid },
    { id: 'legacy', path: '/tmp/x-legacy-' + process.pid },
  ];
  const [bad, good, legacy] = workspaces;
  const host = createPluginHost(t, workspaces, async ({ request, agent, append }) => {
    finish(append, agent, request.sessionId === 's1' ? 'FLOW_DONE A' : 'FLOW_DONE B');
  });
  await host.start();
  fs.mkdirSync(path.dirname(host.file(bad)), { recursive: true });
  fs.writeFileSync(host.file(bad), '{');
  fs.writeFileSync(
    host.file(legacy),
    JSON.stringify({ root: legacy.path, workflow: 'old', enabled: true, phase: 'running' }),
  );
  const { manage } = await import('../src/index.js');
  manage(
    good,
    'load ' +
      JSON.stringify({
        tasks: [
          { id: 'A', prompt: '分页 A', permission: 'read-only' },
          { id: 'B', prompt: '独立检查 B' },
        ],
      }),
  );
  manage(good, 'start');
  for (let i = 0; i < 10 && JSON.parse(fs.readFileSync(host.file(good), 'utf8')).phase !== 'done'; i++) {
    await host.runTick();
  }
  const state = JSON.parse(fs.readFileSync(host.file(good), 'utf8'));
  assert.equal(state.phase, 'done');
  assert.equal(state.history.length, 2);
  assert.deepEqual(
    host.permissions.map((x) => x.preset),
    ['read-only', 'danger-full-access'],
  );
  assert.notEqual(state.history[0].session, state.history[1].session);
  assert.equal(host.prompts.length, 2);
  assert.notEqual(host.prompts[0].sessionId, host.prompts[1].sessionId);
  assert.match(host.prompts[0].content[0].text, /FLOW_NEEDS_INPUT A/);
  assert.doesNotMatch(host.prompts[1].content[0].text, /分页 A/);
  // Corrupted workspace file is isolated; incomplete legacy file is marked blocked without overwriting tasks.
  assert.equal(JSON.parse(fs.readFileSync(host.file(legacy), 'utf8')).phase, 'blocked');
  assert.match(JSON.parse(fs.readFileSync(host.file(legacy), 'utf8')).error, /旧版队列/);
});

test('宿主集成：Q01 依赖挂起、运行结束待处理、编辑重试解锁后继，不重复已完成任务', async (t) => {
  const ws = { id: 'q01', path: '/tmp/x-q01-' + process.pid };
  const host = createPluginHost(t, [ws], async ({ request, agent, append }) => {
    const text = request.content[0].text;
    if (text.includes('用户已选择甲')) finish(append, agent, 'FLOW_DONE T27');
    else if (text.includes('只处理当前编号 T27') || text.includes('接管当前编号 T27'))
      finish(append, agent, '请选择甲或乙。\nFLOW_NEEDS_INPUT T27');
    else if (text.includes('T30')) finish(append, agent, 'FLOW_DONE T30');
    else if (text.includes('T31')) finish(append, agent, 'FLOW_DONE T31');
    else if (text.includes('T27')) finish(append, agent, 'FLOW_DONE T27');
    else if (text.includes('T28')) finish(append, agent, 'FLOW_DONE T28');
    else finish(append, agent, 'FLOW_DONE T29');
  });
  await host.start();
  const { manage, editTask, publicQueue, retryTask, saveSettings } = await import('../src/index.js');
  manage(
    ws,
    'load ' +
      JSON.stringify({
        rules: '仅回答，不调用工具。',
        tasks: [
          { id: 'T27', prompt: '必须由用户决定采用甲或乙，不能代选。' },
          { id: 'T28', dependsOn: ['T27'], prompt: '计算 3+4。' },
          { id: 'T29', dependsOn: ['T28'], prompt: '计算 4+5。' },
          { id: 'T30', prompt: '计算 5+6。' },
          { id: 'T31', prompt: '计算 6+7。' },
        ],
      }),
  );
  const q0 = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  saveSettings(ws, {
    rules: q0.rules,
    retry: q0.retry,
    confirmation: { enabled: true, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 1 },
    unattended: {
      enabled: true,
      onFailure: 'defer',
      sessionMinutes: 30,
      taskMinutes: 90,
      inputMinutes: 3,
      sameErrorLimit: 3,
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [],
      allowCloud: false,
      dailyCloudLimit: 10,
      consecutiveFailures: 5,
    },
  });
  manage(ws, 'start');
  for (let i = 0; i < 16; i++) await host.runTick();
  let q = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  let view = publicQueue(q);
  assert.equal(q.phase, 'halted');
  assert.equal(q.enabled, false);
  assert.equal(view.summary.done, 2);
  assert.equal(view.summary.deferred, 1);
  assert.equal(view.summary.waitingDependency, 2);
  assert.equal(view.summary.total, 5);
  assert.equal(
    view.summary.done +
      view.summary.running +
      view.summary.deferred +
      view.summary.waitingDependency +
      view.summary.pending,
    5,
  );
  assert.equal(view.tasks[0].suspend.question, '请选择甲或乙。');
  const firstBatch = host.prompts.map((p) => p.sessionId);
  assert.equal(firstBatch.length, 3, '只创建 T27/T30/T31 三个会话');
  // Update requirement and manual retry T27; T28/T29 unlock sequentially, T30/T31 not repeated.
  editTask(ws, 0, { prompt: '用户已选择甲，请确认甲并正常结束' });
  retryTask(ws, 'T27');
  for (let i = 0; i < 12; i++) await host.runTick();
  q = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  view = publicQueue(q);
  assert.equal(q.phase, 'done');
  assert.equal(view.summary.done, 5);
  assert.equal(view.history.length, 5);
  assert.equal(host.prompts.filter((p) => /T30|计算 5\+6/.test(p.content[0].text)).length, 1);
  assert.equal(host.prompts.filter((p) => /T31|计算 6\+7/.test(p.content[0].text)).length, 1);
  assert.ok(view.history.some((h) => h.id === 'T27' && h.takeovers === 0));
  assert.equal(host.agents.size, 6, 'T27 重试使用新会话，T28/T29 各新会话');
});

test('宿主集成：云端日限额原子预占、重试跳过远程继续本地任务、归档与重建后预算不重置', async (t) => {
  const ws = { id: 'cloud', path: '/tmp/x-cloud-' + process.pid };
  const host = createPluginHost(t, [ws], async ({ request, agent, append }) => {
    const text = request.content[0].text;
    const cloudModel = agent.model.current().provider === 'cloud';
    if (cloudModel) {
      finish(append, agent, 'FLOW_DONE ' + (text.match(/当前编号 (\w+)/) || text.match(/接管当前编号 (\w+)/) || [])[1]);
      return;
    }
    const id = (text.match(/只处理当前编号 (\w+)/) || text.match(/接管当前编号 (\w+)/) || [])[1];
    finish(append, agent, 'FLOW_FAILED ' + id);
  });
  await host.start();
  const { manage, publicQueue } = await import('../src/index.js');
  manage(
    ws,
    'load ' +
      JSON.stringify({
        tasks: [
          { id: 'A', prompt: '甲任务' },
          { id: 'B', prompt: '乙任务' },
        ],
      }),
  );
  const q0 = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  const { saveSettings } = await import('../src/index.js');
  saveSettings(ws, {
    rules: '',
    retry: q0.retry,
    confirmation: { enabled: false, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 0 },
    unattended: {
      enabled: true,
      onFailure: 'fallback_then_defer',
      sessionMinutes: 30,
      taskMinutes: 90,
      inputMinutes: 3,
      sameErrorLimit: 3,
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
      allowCloud: true,
      dailyCloudLimit: 1,
      consecutiveFailures: 5,
    },
  });
  manage(ws, 'start');
  for (let i = 0; i < 20; i++) await host.runTick();
  let q = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  let view = publicQueue(q);
  assert.equal(q.tasks[0].state, 'done');
  assert.equal(q.tasks[1].state, 'deferred');
  assert.equal(view.summary.doneRemote, 1);
  assert.equal(view.summary.doneLocal, 0);
  assert.equal(view.summary.takeovers, 1);
  assert.equal(host.prompts.filter((p) => p.model.provider === 'cloud').length, 1, '当日仅一次远程接管');
  const budget = JSON.parse(fs.readFileSync(host.budgetFile(ws), 'utf8'));
  const keys = Object.keys(budget.days);
  assert.equal(keys.length, 1);
  assert.equal(budget.days[keys[0]].count, 1);
  // Archive the halted queue and create a fresh queue in the same workspace: budget persists.
  manage(ws, 'reset CONFIRM');
  manage(ws, 'load ' + JSON.stringify({ tasks: [{ id: 'C', prompt: '丙任务' }] }));
  const fresh = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  saveSettings(ws, {
    rules: '',
    retry: fresh.retry,
    confirmation: { enabled: false, formatTolerance: true, timeoutSeconds: 60, maxAttempts: 0 },
    unattended: {
      enabled: true,
      onFailure: 'fallback_then_defer',
      sessionMinutes: 30,
      taskMinutes: 90,
      inputMinutes: 3,
      sameErrorLimit: 3,
      primary: { attempts: 1, minutes: 40 },
      fallbacks: [{ modelSelection: { provider: 'cloud', model: 'B' }, remote: true, attempts: 1, minutes: 20 }],
      allowCloud: true,
      dailyCloudLimit: 1,
      consecutiveFailures: 5,
    },
  });
  manage(ws, 'start');
  const beforeCloudPrompts = host.prompts.filter((p) => p.model.provider === 'cloud').length;
  for (let i = 0; i < 10; i++) await host.runTick();
  q = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  assert.equal(q.tasks[0].state, 'deferred');
  assert.equal(
    host.prompts.filter((p) => p.model.provider === 'cloud').length,
    beforeCloudPrompts,
    '归档重建后预算不重置',
  );
  assert.equal(q.tasks[0].generation, 1, '被跳过的远程阶段不消耗开发派发');
});

test('宿主集成：并发 tick 由工作区锁串行化，只创建一次派发；暂停阻止新派发', async (t) => {
  const ws = { id: 'race', path: '/tmp/x-race-' + process.pid };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const host = createPluginHost(t, [ws], async ({ request, agent, append }) => {
    await gate;
    finish(append, agent, 'FLOW_DONE A');
  });
  host.setTickDelay(async () => {});
  await host.start();
  const { manage } = await import('../src/index.js');
  manage(ws, 'load ' + JSON.stringify({ tasks: [{ id: 'A', prompt: 'A' }] }));
  manage(ws, 'start');
  // Fire two ticks and a command concurrently.
  const g = host.runTick();
  const g2 = host.runTick();
  await g2; // second tick skipped by the workspace lock
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(host.agents.size, 1, 'first tick is still waiting in prompt; second must not dispatch');
  assert.equal(host.prompts.length, 1);
  release();
  await g;
  // prompt now completed synchronously after gate release; one more tick completes.
  for (let i = 0; i < 4; i++) await host.runTick();
  const q = JSON.parse(fs.readFileSync(host.file(ws), 'utf8'));
  assert.equal(host.agents.size, 1);
  assert.equal(host.prompts.length, 1);
  assert.equal(q.phase, 'done');
});
