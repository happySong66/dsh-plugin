import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import * as hostPlugin from '../plugin/dsh/index.js';
import { receive, send } from '../plugin/dsh/index.js';
import { buildHistory } from '../plugin/dsh/history.js';

const [modules, binary] = process.argv.slice(2);
if (!modules || !binary)
  throw new Error('用法: node scripts/test-dsh-handoff.mjs <DSH 的 @deepseek-ai 包目录> <桥接可执行文件>');
const load = (name) => import(pathToFileURL(resolve(modules, name, 'lib/index.js')));
const [{ Context }, { deriveEventMessage }, persistence, { foldSessionTitle }] = await Promise.all([
  load('cordis'),
  load('dsh-session'),
  load('dsh-session-persistence-jsonl'),
  load('dsh-session-title'),
]);
const root = await mkdtemp(join(tmpdir(), 'codex-dsh-test-'));
const ctx = new Context();
process.env.CODEX_DSH_BRIDGE_HOME = join(root, 'bridge');
try {
  await ctx.plugin(persistence, { root: join(root, 'dsh'), compression: 'zstd', listConcurrency: 1 });
  const bridge = (args, input) => {
    const output = execFileSync(resolve(binary), args, {
      encoding: 'utf8',
      input,
    });
    return output ? JSON.parse(output) : undefined;
  };
  const id = 'session-bridge-fixture';
  const cwd = await realpath(root);
  const { project } = bridge(['pair', '--project', cwd, '--codex', 'codex-fixture', '--dsh', id]);
  const header = { version: 4, id, cwd, createdAt: Date.now(), isSeeded: false };
  const writer = await ctx.sessionPersistence.create(header);
  await writer.flush();
  await writer.close();

  const conversation = [
    { id: 'u-1', role: 'user', text: '第一条消息' },
    { id: 'a-1', role: 'assistant', text: '第二条消息' },
  ];
  const stage = () =>
    bridge(
      ['stage', '--project', cwd, '--client', 'codex', '--session', 'codex-fixture'],
      JSON.stringify(conversation),
    );
  let opened = true;
  const host = { agents: { get: () => opened }, sessionPersistence: ctx.sessionPersistence };
  const checkInbox = () => bridge(['inbox', '--client', 'dsh']);
  assert.equal(stage().queued, 2);
  const [target] = checkInbox();
  assert.deepEqual(target, { project, client: 'dsh', sessionId: id });
  await receive(host, target, bridge);
  assert.equal(checkInbox().length, 1);
  opened = false;

  // 模拟 DSH 已持久化但桥接回执暂时失败，再投递时仍只保留一份消息。
  await assert.rejects(
    receive(host, target, (args, input) => {
      if (args[0] === 'ack') throw new Error('回执模拟中断');
      return bridge(args, input);
    }),
    /回执模拟中断/,
  );
  await receive(host, target, bridge);
  assert.equal(checkInbox().length, 0);
  assert.equal(stage().queued, 0);

  const reader = await ctx.sessionPersistence.open(id, 'read');
  try {
    const { events } = await reader.read();
    const messages = events
      .map((event) => deriveEventMessage(event))
      .filter((message) => message && (message.role === 'user' || message.role === 'assistant'));
    assert.deepEqual(
      messages.map(({ role, content }) => ({ role, text: content[0].text })),
      conversation.map(({ role, text }) => ({ role, text })),
    );
  } finally {
    await reader.close();
  }
  const responseWriter = await ctx.sessionPersistence.open(id, 'write');
  try {
    const { events } = await responseWriter.read();
    const newTurn = buildHistory(events, [{ id: 999, message: { role: 'user', text: 'DSH 本地消息' } }]);
    newTurn.find(({ type }) => type === 'user/message').data.id = 'local-dsh-message';
    await responseWriter.append(newTurn);
    await responseWriter.flush();
  } finally {
    await responseWriter.close();
  }
  bridge(['send-dsh', '--project', cwd]);
  const [request] = bridge(['dsh-exports']);
  await send(host, request, bridge);
  assert.deepEqual(bridge(['dsh-exports']), []);
  const returned = bridge(['pending', '--project', cwd, '--client', 'codex', '--session', 'codex-fixture']);
  assert.deepEqual(
    returned.map(({ message }) => message),
    [{ id: 'local-dsh-message', role: 'user', text: 'DSH 本地消息' }],
  );
  const hookInput = { hook_event_name: 'UserPromptSubmit', session_id: 'codex-fixture', cwd, prompt: '继续' };
  const hook = bridge(['hook'], JSON.stringify(hookInput));
  assert.match(hook.hookSpecificOutput.additionalContext, /DSH 本地消息/);
  assert.deepEqual(bridge(['hook'], JSON.stringify(hookInput)), {});

  conversation.push({ id: 'a-2', role: 'assistant', text: '后续助手消息' });
  assert.equal(stage().queued, 1);
  ctx.provide('agents', host.agents);
  ctx.provide('workspaceRegistry', {
    create() {
      throw new Error('该测试会话已经存在');
    },
  });
  ctx.provide('webServer', {
    register(route) {
      assert.equal(route.path, '/codex-dsh-bridge/switch');
      return () => {};
    },
  });
  ctx.provide('connection', { requestRejection: () => undefined });
  await ctx.plugin(hostPlugin, { bridgeCommand: resolve(binary) });
  for (let attempt = 0; attempt < 20 && checkInbox().length; attempt++) await delay(250);
  assert.equal(checkInbox().length, 0);
  const automatic = 'session-bridge-00000000000000000000000000000000';
  bridge(['pair', '--project', cwd, '--codex', 'codex-fixture', '--dsh', automatic]);
  let attached;
  const automaticHost = {
    ...host,
    workspaceRegistry: {
      async create(directory) {
        assert.equal(directory, cwd);
        return {
          async attachSession(sessionId) {
            attached = sessionId;
          },
        };
      },
    },
  };
  assert.equal(stage().queued, 3);
  await receive(automaticHost, checkInbox()[0], bridge);
  assert.equal(attached, automatic);
  assert.deepEqual(checkInbox(), []);

  const titleTarget = { project, sessionId: automatic, title: 'Codex 原会话名称', token: 'title-fixture' };
  await receive(automaticHost, titleTarget, bridge);
  await receive(automaticHost, { ...titleTarget, title: '不能覆盖已有名称' }, bridge);
  const named = await ctx.sessionPersistence.open(automatic, 'read');
  try {
    const { events } = await named.read();
    assert.equal(foldSessionTitle(events)?.title, 'Codex 原会话名称');
    assert.equal(events.filter(({ type }) => type === 'session/title').length, 1);
  } finally {
    await named.close();
  }
  console.log('DSH 原生消息、回执去重、历史会话补名和已有标题保护通过');
} finally {
  await ctx.fiber.dispose();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
