import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const pluginDir = path.resolve(dir, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
const tempHome = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-routes-'));
process.env.HOME = tempHome;

const { apply, API_BASE } = await import('../src/index.js');

const OWNER = { principal: { kind: 'owner' } };
const GUEST = { principal: { kind: 'guest' } };

function createFakeContext() {
  const routes = new Map();
  const workspaces = [{ id: 'ws-1', path: path.join(tempHome, 'project'), title: 'Project' }];
  fs.mkdirSync(workspaces[0].path, { recursive: true });
  let dispose = null;
  let interval = null;
  const ctx = {
    effect: (fn) => {
      dispose = fn();
    },
    workspaceRegistry: {
      list: () => workspaces,
      get: (id) => workspaces.find((w) => w.id === id),
    },
    commands: { register: () => () => {} },
    webServer: {
      register: (route) => {
        assert.equal(route.kind, 'exact');
        assert.ok(!routes.has(route.path), `duplicate route ${route.path}`);
        routes.set(route.path, route);
        return () => routes.delete(route.path);
      },
    },
    permissionPresets: { catalog: () => ({ options: [{ value: 'read-only', name: 'Read only' }] }) },
    agents: { list: () => [], get: () => undefined },
    sessionController: { create: async () => ({ sessionId: 's1' }), cancel: async () => ({}) },
    get: (name) => {
      if (name === 'modelController') return { catalog: async () => ({ default: { provider: 'local', model: 'L' } }) };
      throw Error(`unexpected service ${name}`);
    },
  };
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (fn) => {
    interval = fn;
    return 1;
  };
  try {
    apply(ctx);
  } finally {
    globalThis.setInterval = realSetInterval;
  }
  return {
    ctx,
    routes,
    workspaces,
    uninstall: () => dispose(),
    reinstall: () => {
      const real = globalThis.setInterval;
      globalThis.setInterval = () => 1;
      try {
        apply(ctx);
      } finally {
        globalThis.setInterval = real;
      }
    },
    tick: () => interval?.(),
  };
}

async function callRoute(route, { method = 'GET', url = '/', body = '', peer = OWNER } = {}) {
  // Simulate DSH >=0.2.3 WebServer.authorize: host enforces route.auth before handler.
  assert.equal(route.auth, 'required', `${route.path} must declare auth: 'required'`);
  if (peer?.principal.kind !== 'owner') return { status: 403, body: { ok: false, error: 'host admission denied' } };
  let status = 200;
  let headers = {};
  let text = '';
  const res = {
    writeHead(code, extra = {}) {
      status = code;
      headers = extra;
    },
    end(payload) {
      text = payload ?? '';
    },
  };
  const req = {
    method,
    url,
    headers: { 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(body);
    },
  };
  await route.handler(req, res, peer);
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status, headers, body: json ?? text };
}

test.after(() => {
  fs.rmSync(tempHome, { recursive: true, force: true });
});

test('package.json 声明 engines.dsh >=0.2.3 且 bundle 清单完整', () => {
  assert.equal(pkg.engines.dsh, '>=0.2.3');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  const patch = fs.readFileSync(path.join(pluginDir, pkg.dsh.bundle.patch), 'utf8');
  assert.match(patch, new RegExp(`id:\\s*${pkg.name}`));
  assert.match(patch, new RegExp(`name:\\s*['"]?${pkg.name}`));
});

test('全部 HTTP 路由仅注册一次且均声明 auth: required', () => {
  const { routes, uninstall } = createFakeContext();
  const expected = [
    '/state',
    '/task',
    '/edit',
    '/queue-model',
    '/remove-task',
    '/retry',
    '/task-state',
    '/catalog',
    '/command',
  ].map((suffix) => API_BASE + suffix);
  assert.deepEqual([...routes.keys()].sort(), expected.sort());
  for (const route of routes.values()) {
    assert.equal(route.kind, 'exact');
    assert.equal(route.auth, 'required');
  }
  uninstall();
  assert.equal(routes.size, 0);
});

test('未授权与非所有者 Peer 对所有路由均返回 403 且不触碰队列文件', async () => {
  const { routes, uninstall } = createFakeContext();
  const before = fs.existsSync(path.join(tempHome, '.dsh', 'flow-queue', 'queues.json'));
  for (const route of routes.values()) {
    for (const peer of [null, GUEST]) {
      const result = await callRoute(route, {
        method:
          route.path.endsWith('/state') || route.path.endsWith('/catalog') || route.path.endsWith('/task')
            ? 'GET'
            : 'POST',
        body: JSON.stringify({ workspaceId: 'ws-1', index: 0, input: 'status' }),
        peer,
      });
      assert.equal(result.status, 403, `${route.path} should deny ${peer?.principal?.kind ?? 'anonymous'}`);
    }
  }
  assert.equal(fs.existsSync(path.join(tempHome, '.dsh', 'flow-queue', 'queues.json')), before);
  uninstall();
});

test('所有者请求可正常访问只读路由与命令，错误方法与非法参数被拒绝', async () => {
  const { routes, uninstall } = createFakeContext();
  const state = routes.get(API_BASE + '/state');
  const snapshot = await callRoute(state, { method: 'GET' });
  assert.equal(snapshot.status, 200);
  assert.equal(snapshot.body.ok, true);
  assert.deepEqual(
    snapshot.body.workspaces.map((w) => w.id),
    ['ws-1'],
  );
  assert.equal((await callRoute(state, { method: 'POST' })).status, 405);

  const command = routes.get(API_BASE + '/command');
  assert.equal((await callRoute(command, { method: 'GET' })).status, 405);
  assert.equal((await callRoute(command, { method: 'POST', body: '{bad json' })).body.ok, false);
  assert.equal(
    (await callRoute(command, { method: 'POST', body: JSON.stringify({ workspaceId: 'missing', input: 'status' }) }))
      .body.error,
    '找不到该工作区',
  );
  const added = await callRoute(command, {
    method: 'POST',
    body: JSON.stringify({ workspaceId: 'ws-1', task: { id: 'A', title: '任务 A', prompt: '计算 2+3。' } }),
  });
  assert.equal(added.status, 200);
  assert.equal(added.body.ok, true);

  const task = await callRoute(routes.get(API_BASE + '/task'), { method: 'GET', url: '/?workspaceId=ws-1&id=A' });
  assert.equal(task.body.ok, true);
  assert.equal(task.body.task.id, 'A');
  assert.equal((await callRoute(routes.get(API_BASE + '/catalog'), { method: 'GET' })).body.ok, true);
  uninstall();
});

test('卸载后重新安装可再次注册全部受准入保护的路由', () => {
  const host = createFakeContext();
  assert.equal(host.routes.size, 9);
  host.uninstall();
  assert.equal(host.routes.size, 0);
  host.reinstall();
  assert.equal(host.routes.size, 9);
  for (const route of host.routes.values()) assert.equal(route.auth, 'required');
  host.uninstall();
});
