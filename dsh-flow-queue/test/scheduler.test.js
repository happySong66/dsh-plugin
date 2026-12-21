import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';

test('宿主调度：损坏工作区隔离、原会话拒收、接管、新会话验收、下一项独立执行', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'queue-host-'));
  const old = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    if (old === undefined) delete process.env.HOME;
    else process.env.HOME = old;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const { apply, manage } = await import('../src/index.js');
  const workspaces = ['bad', 'good', 'legacy'].map((id) => ({ id, path: path.join(home, id) }));
  const file = (ws) =>
    path.join(home, '.dsh', 'flow-queue', createHash('sha256').update(ws.path).digest('hex') + '.json');
  const [bad, ws, legacy] = workspaces;
  const agents = new Map();
  const prompts = [];
  const permissions = [];
  let tick, dispose;
  t.mock.method(globalThis, 'setInterval', (fn) => {
    tick = fn;
    return 1;
  });
  t.mock.method(globalThis, 'clearInterval', () => {});
  apply({
    effect: (fn) => {
      dispose = fn();
    },
    workspaceRegistry: { list: () => workspaces },
    commands: { register: () => () => {} },
    webServer: { register: () => () => {} },
    permissionPresets: { setPreset: ({ preset }) => permissions.push(preset) },
    agents: { list: () => agents.values(), get: (id) => agents.get(id) },
    sessionController: {
      create: async () => {
        const sessionId = 's' + agents.size;
        const events = [];
        agents.set(sessionId, {
          events,
          status: 'idle',
          session: {
            header: { cwd: ws.path },
            get seq() {
              return events.length;
            },
            readEvents: async (from, to) => events.slice(from, to),
          },
        });
        return { sessionId };
      },
      rename: async () => {},
      prompt: async (req) => {
        prompts.push(req);
        const events = agents.get(req.sessionId).events;
        if (req.sessionId === 's0' && events.length) throw Error('host refused prompt');
        const text = req.sessionId === 's0' ? '已更新分页逻辑' : req.sessionId === 's1' ? 'FLOW_DONE A' : 'FLOW_DONE B';
        events.push(
          { type: 'assistant/message', data: { turn: 1, message: { content: [{ type: 'text', text }] } } },
          { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
        );
        return { accepted: true };
      },
    },
  });
  t.after(() => dispose());
  fs.writeFileSync(file(bad), '{');
  fs.writeFileSync(
    file(legacy),
    JSON.stringify({ root: legacy.path, workflow: 'old', enabled: true, phase: 'running' }),
  );
  manage(
    ws,
    'load ' +
      JSON.stringify({
        tasks: [
          { id: 'A', prompt: '分页', permission: 'read-only' },
          { id: 'B', prompt: '独立检查' },
        ],
      }),
  );
  manage(ws, 'start');
  const state = () => JSON.parse(fs.readFileSync(file(ws), 'utf8'));
  for (let i = 0; i < 15 && state().phase !== 'done'; i++) {
    if (state().phase === 'retry_wait') manage(ws, 'retry A');
    await tick();
  }
  assert.equal(state().phase, 'done', JSON.stringify(state()));
  assert.equal(JSON.parse(fs.readFileSync(file(legacy))).phase, 'blocked');
  assert.deepEqual(permissions, ['read-only', 'read-only', 'danger-full-access']);
  assert.deepEqual(
    state().history.map((x) => x.session),
    ['s1', 's2'],
  );
  assert.match(prompts.find((x) => x.sessionId === 's1').content[0].text, /已更新分页逻辑/);
  assert.doesNotMatch(prompts.at(-1).content[0].text, /分页/);
  assert.equal(prompts[1].requestId, prompts[2].requestId);
});
