import test from 'node:test';
import assert from 'node:assert/strict';
import { resume, send } from '../src/desktop.js';

test('任务模型通过会话级 model.select 生效，不传给 prompt', async () => {
  const calls = [];
  const selection = { provider: 'splash-local', model: 'qwen', reasoningEffort: 'low' };
  const agent = { model: { select: (value) => calls.push(['select', value]) } };
  const ctx = {
    permissionPresets: { setPreset: (value) => calls.push(['permission', value]) },
    sessionController: {
      rename: async () => calls.push(['rename']),
      prompt: async (request) => {
        calls.push(['prompt', request]);
        return { accepted: true };
      },
    },
    agents: {
      get: (id) => {
        calls.push(['get', id]);
        return agent;
      },
    },
    get: (key) => (key === 'llm' ? { resolveCallConfig: async (value) => calls.push(['resolve', value]) } : undefined),
  };
  await send(ctx, 's', 'T', 'title', 'prompt', new AbortController().signal, selection, 'read-only');
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['permission', 'rename', 'get', 'resolve', 'select', 'prompt'],
  );
  assert.equal(calls.find((call) => call[0] === 'permission')[1].preset, 'read-only');
  assert.equal(calls.find((call) => call[0] === 'prompt')[1].modelSelection, undefined);
});

test('未指定任务模型时不调用 select，沿用新会话默认模型', async () => {
  const calls = [];
  const ctx = {
    permissionPresets: { setPreset: (value) => calls.push(['permission', value]) },
    sessionController: {
      rename: async () => {},
      prompt: async () => {
        calls.push(['prompt']);
        return { accepted: true };
      },
    },
    agents: {
      get: () => {
        throw Error('should not resolve an agent for default model');
      },
    },
    get: () => undefined,
  };
  await send(ctx, 's', 'T', 'title', 'prompt', new AbortController().signal);
  assert.deepEqual(
    calls.map((call) => call[0]),
    ['permission', 'prompt'],
  );
  assert.equal(calls[0][1].preset, 'danger-full-access');
});

test('重试向原会话发送继续提示，不重新选择模型或改标题', async () => {
  const calls = [];
  const ctx = {
    sessionController: {
      prompt: async (request) => {
        calls.push(request);
        return { accepted: true };
      },
    },
  };
  await resume(ctx, 'session-old', 'request-new', '继续当前编号 A', new AbortController().signal);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    sessionId: 'session-old',
    requestId: 'request-new-prompt',
    mode: 'queue',
    content: [{ type: 'text', text: '继续当前编号 A' }],
  });
});

test('读取宿主状态、停止会话与当前实际模型能力', async () => {
  const { cancel, readState, currentModel } = await import('../src/desktop.js');
  let cancelled = null;
  const ctx = {
    sessionController: {
      state: async (request) => ({
        cursor: 5,
        active: true,
        running: true,
        queue: [{ id: 'm1' }],
        pendingInput: ['question', 'approval'],
      }),
      cancel: async (request) => {
        cancelled = request;
        return { accepted: true };
      },
    },
    agents: {
      get: (id) =>
        id === 'live'
          ? { model: { current: () => ({ provider: 'p', model: 'm', reasoningEffort: 'low' }) } }
          : undefined,
    },
  };
  const state = await readState(ctx, 's1');
  assert.deepEqual(state, {
    active: true,
    running: true,
    queue: [{ id: 'm1' }],
    pendingInput: ['question', 'approval'],
    cursor: 5,
  });
  assert.equal(await readState({ sessionController: {} }, 's1'), null);
  await cancel(ctx, 's1');
  assert.deepEqual(cancelled, { sessionId: 's1' });
  await assert.rejects(cancel({ sessionController: {} }, 's1'), /不支持停止/);
  await assert.rejects(
    cancel({ sessionController: { cancel: async () => ({ accepted: false }) } }, 's1'),
    /未接受停止/,
  );
  assert.deepEqual(currentModel(ctx, 'live'), { provider: 'p', model: 'm', reasoningEffort: 'low' });
  assert.equal(currentModel(ctx, 'cold'), null);
  assert.equal(currentModel({ agents: { get: () => ({ model: { current: () => null } }) } }, 'x'), null);
});

test('按轮限制工具：优先会话级 restrict，过滤 run_code/cua_run_code，不可用时降级仅提示约束', async () => {
  const { restrictTools } = await import('../src/desktop.js');
  const calls = [];
  let released = 0;
  const agent = {
    ctx: {
      tools: {
        names: (scope) => {
          assert.equal(scope, agent);
          return {
            restrictable: new Set(['bash', 'write_file', 'run_code', 'cua_run_code', 'bash']),
            known: new Set(),
          };
        },
        restrict: (filter) => {
          calls.push(filter);
          return () => {
            released += 1;
          };
        },
      },
    },
  };
  const ctx = { agents: { get: () => agent } };
  const handle = restrictTools(ctx, 's1');
  assert.equal(handle.mode, 'enforced');
  assert.deepEqual(calls, [{ deny: ['bash', 'write_file'] }]);
  handle.release();
  assert.equal(released, 1);
  // Cold session / missing tools / failing filter degrade to prompt-only.
  assert.equal(restrictTools({ agents: { get: () => undefined } }, 's2').mode, 'prompt-only');
  assert.equal(restrictTools({ agents: { get: () => ({ ctx: {} }) } }, 's3').mode, 'prompt-only');
  const throwing = {
    ctx: {
      tools: {
        names: () => ({ restrictable: ['bash'] }),
        restrict: () => {
          throw Error('unknown tool');
        },
      },
    },
  };
  assert.equal(restrictTools({ agents: { get: () => throwing } }, 's4').mode, 'prompt-only');
  // No restrictable tools: enforced no-op.
  const empty = {
    ctx: {
      tools: {
        names: () => ({ restrictable: [] }),
        restrict: () => {
          throw Error('should not call');
        },
      },
    },
  };
  const noop = restrictTools({ agents: { get: () => empty } }, 's5');
  assert.equal(noop.mode, 'enforced');
  noop.release();
});

test('创建会话传递工作区与预设；读取会话兼容热/冷路径', async () => {
  const { create, readSession } = await import('../src/desktop.js');
  let created = null;
  const ctx = {
    sessionController: {
      create: async (request) => {
        created = request;
        return { sessionId: 's-new' };
      },
    },
    agents: { get: () => undefined },
  };
  const id = await create(ctx, { id: 'ws1' }, 'req', new AbortController().signal);
  assert.equal(id, 's-new');
  assert.deepEqual(created, { workspaceId: 'ws1', agentPreset: 'standard', requestId: 'req-create' });
  const events = [
    { type: 'turn/start', data: { turn: 1 }, seq: 0 },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } }, seq: 1 },
  ];
  const coldCtx = {
    agents: { get: () => undefined },
    sessionController: {
      events: async (request) => {
        assert.equal(request.address.sessionId, 's-cold');
        return { records: events.map((event) => ({ event })) };
      },
    },
  };
  const snap = await readSession(coldCtx, 's-cold', 1);
  assert.equal(snap.events.length, 1);
  assert.equal(snap.seq, 2);
  assert.equal(snap.active, false);
  await assert.rejects(readSession({ agents: { get: () => undefined }, sessionController: {} }, 'x'), /无法核实状态/);
});
