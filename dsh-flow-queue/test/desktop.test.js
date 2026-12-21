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
