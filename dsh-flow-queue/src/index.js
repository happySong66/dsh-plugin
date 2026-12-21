import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { initial, control, block, step, outcome, evidenceAt, scheduleAutoRecovery, dueAutoRecovery } from './engine.js';
import { create, resume, send } from './desktop.js';
import { deliver } from './external.js';
import { afterTask } from './t25a.js';

export const name = 'dsh-flow-queue';
export const inject = [
  'sessionController',
  'workspaceRegistry',
  'permissionPresets',
  'agents',
  'commands',
  'webServer',
];
const home = path.join(homedir(), '.dsh', 'flow-queue');
export const API_BASE = '/dsh-flow-queue/api';
const BODY_LIMIT = 32 * 1024 * 1024;
function write(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const key = (ws) => createHash('sha256').update(ws.path).digest('hex');
const store = (ws) => path.join(home, key(ws) + '.json');
const help =
  '/flow add 编号 任务说明 ｜ /flow load JSON ｜ /flow start ｜ /flow status ｜ /flow pause ｜ /flow retry 编号 ｜ /flow reset CONFIRM';
export function publicQueue(q, withPrompts = false) {
  if (!q || !Array.isArray(q.tasks)) return null;
  return {
    phase: q.phase,
    enabled: Boolean(q.enabled),
    cursor: q.cursor,
    total: q.tasks.length,
    tasks: withPrompts
      ? q.tasks
      : q.tasks.map(({ id, title, evidence, modelSelection, permission }) => ({
          id,
          title,
          evidence,
          ...(modelSelection ? { modelSelection } : {}),
          ...(permission ? { permission } : {}),
        })),
    rules: q.rules || '',
    session: q.session || null,
    error: q.error || null,
    history: (q.history || []).map(({ id, session, finished }) => ({ id, session, finished })),
    workflow: q.workflow || null,
    activity: q.submit?.stage || null,
    modelSelection: q.modelSelection || null,
  };
}
function sendJson(res, status, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': body.length,
    ...headers,
  });
  res.end(body);
}
async function readText(req, limit) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit)
    throw Object.assign(Error('请求内容超过上限'), { statusCode: 413 });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(Error('请求内容超过上限'), { statusCode: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
export function status(q) {
  if (!q) return '本工作区没有队列。' + help;
  const list = q.tasks.slice(q.cursor, q.cursor + 6).map((t) => t.id + ' ' + t.title);
  return [
    q.phase === 'done' ? '全部完成' : q.enabled ? '调度中' : '已暂停',
    q.cursor + '/' + q.tasks.length,
    q.phase,
    q.session,
    q.error,
    ...list,
  ]
    .filter(Boolean)
    .join('\n');
}
export function appendTask(ws, task) {
  const file = store(ws);
  const q = fs.existsSync(file) ? read(file) : null;
  if (q && (q.phase === 'blocked' || q.phase === 'done')) throw Error('已阻塞或已完成的队列不能追加任务，请先归档');
  const plan = initial({ tasks: [...(q?.tasks || []), task] });
  if (q) q.tasks = plan.tasks;
  else q = plan;
  q.root = ws.path;
  write(file, q);
  return status(q);
}
export function editTask(ws, index, patch) {
  if (!Number.isInteger(index)) throw Error('任务序号无效');
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (index < 0 || index >= q.tasks.length) throw Error('找不到该任务');
  if (q.phase === 'done') throw Error('已完成的队列不能编辑');
  if (index < q.cursor) throw Error('已完成的任务不能编辑');
  const currentEditable = q.phase === 'blocked' || (q.phase === 'ready' && !q.enabled);
  if (index === q.cursor && !currentEditable) throw Error('只能编辑尚未开始的任务，或已中止或暂停队列的当前任务');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('编辑内容无效');
  const current = q.tasks[index];
  if (patch.id !== undefined && patch.id !== current.id) throw Error('任务编号不可修改');
  const next = { ...current };
  for (const field of ['title', 'prompt', 'evidence', 'modelSelection', 'permission']) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    if (patch[field] === null || patch[field] === undefined) delete next[field];
    else next[field] = patch[field];
  }
  const plan = initial({ tasks: q.tasks.map((item, i) => (i === index ? next : item)) });
  q.tasks = plan.tasks;
  write(file, q);
  return status(q);
}
export function setQueueModel(ws, modelSelection) {
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (modelSelection === null || modelSelection === undefined) {
    delete q.modelSelection;
  } else {
    if (
      typeof modelSelection !== 'object' ||
      typeof modelSelection.provider !== 'string' ||
      !modelSelection.provider ||
      typeof modelSelection.model !== 'string' ||
      !modelSelection.model ||
      (modelSelection.reasoningEffort !== undefined && typeof modelSelection.reasoningEffort !== 'string')
    )
      throw Error('模型选择无效');
    q.modelSelection = {
      provider: modelSelection.provider,
      model: modelSelection.model,
      ...(modelSelection.reasoningEffort ? { reasoningEffort: modelSelection.reasoningEffort } : {}),
    };
  }
  write(file, q);
  return status(q);
}
export function removeTask(ws, index) {
  if (!Number.isInteger(index)) throw Error('任务序号无效');
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (index < 0 || index >= q.tasks.length) throw Error('找不到该任务');
  if (q.phase === 'done') throw Error('已完成的队列不能删除任务');
  if (index < q.cursor) throw Error('已完成的任务不能删除');
  const currentRemovable = q.phase === 'blocked' || (q.phase === 'ready' && !q.enabled);
  if (index === q.cursor && !currentRemovable) throw Error('只能删除尚未开始的任务，或已中止或暂停队列的当前任务');
  q.tasks.splice(index, 1);
  if (index === q.cursor) {
    delete q.session;
    delete q.before;
    delete q.request;
    delete q.error;
    delete q.submit;
    q.phase = q.cursor >= q.tasks.length ? 'done' : 'ready';
    q.enabled = false;
  }
  write(file, q);
  return status(q);
}
export function manage(ws, raw) {
  const file = store(ws);
  let q = fs.existsSync(file) ? read(file) : null;
  const [, verb, arg] = raw.trim().match(/^(\S*)\s*([\s\S]*)$/);
  if (!verb || verb === 'status') return status(q);
  if (verb === 'help') return help;
  if (verb === 'reset' && arg === 'CONFIRM') {
    if (!q || q.enabled || ['creating', 'running'].includes(q.phase)) throw Error('仅可归档已经停止的队列');
    fs.renameSync(file, file + '.' + Date.now() + '.bak');
    return '原队列已归档，会话保留。';
  }
  if (verb === 'load') {
    if (q) throw Error('队列已存在，不能覆盖');
    q = initial(JSON.parse(arg));
  } else if (verb === 'add') {
    const [, id, prompt] = arg.match(/^(\S+)\s+([\s\S]+)$/) || [];
    return appendTask(ws, { id, prompt });
  } else {
    if (!q) throw Error(help);
    control(q, verb, arg);
  }
  q.root = ws.path;
  write(file, q);
  return status(q);
}
export function apply(ctx, config = {}) {
  fs.mkdirSync(home, { mode: 0o700, recursive: true });
  ctx.effect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const external = config.external;
    let busy = false;
    const active = async (ws) => {
      for (const agent of ctx.agents.list()) {
        const s = agent.session;
        if (s.header.cwd !== ws.path) continue;
        const ev = await s.readEvents(Math.max(0, s.seq - 80));
        const edge = ev.findLast((x) => x.type === 'turn/start' || x.type === 'turn/end');
        if (edge?.type === 'turn/start' || (!edge && ev.some((x) => x.type === 'step/start'))) return true;
      }
      return false;
    };
    function command(ws, input) {
      if (!ws) throw Error('先选择已登记的本地工作区');
      if (busy) throw Error('调度状态更新中，请稍后重试');
      if (ws.id === external?.workspaceId || ws.path === external?.root) {
        if (!['', 'status', 'help'].includes(input.trim())) throw Error('该工作区由外部调度器管理，禁止重复派发');
        const s = read(path.join(external.directory, 'state.json'));
        return '外部队列 ' + s.item + ' · ' + s.phase + ' ' + (s.session || '');
      }
      return manage(ws, input);
    }
    const unregister = ctx.commands.register({
      definitionId: 'dsh-flow-queue/flow',
      name: 'flow',
      input: { hint: 'status | add 编号 任务 | load JSON | start | pause | retry 编号' },
      description: '管理本工作区的独立会话队列',
      handler: async (inv) => {
        try {
          const ws = ctx.workspaceRegistry.list().find((w) => w.path === inv.agent.session.header.cwd);
          return { kind: 'success', text: command(ws, inv.rawInput) };
        } catch (e) {
          return { kind: 'error', text: String(e) };
        }
      },
    });
    async function snapshot() {
      const items = [];
      for (const ws of ctx.workspaceRegistry.list()) {
        const file = store(ws);
        let q = null;
        let readError = null;
        let updatedAt = null;
        let externalState = null;
        const isExternal = Boolean(external && (ws.id === external.workspaceId || ws.path === external.root));
        if (isExternal) {
          try {
            const s = read(path.join(external.directory, 'state.json'));
            externalState = { item: s.item ?? null, phase: s.phase ?? null, session: s.session ?? null };
          } catch (e) {
            externalState = { error: String(e?.message ?? e).slice(0, 200) };
          }
        } else {
          try {
            if (fs.existsSync(file)) {
              q = read(file);
              if (!Array.isArray(q.tasks)) throw Error('队列文件格式无效');
              updatedAt = fs.statSync(file).mtimeMs;
            }
          } catch (e) {
            readError = String(e?.message ?? e).slice(0, 200);
          }
        }
        let waiting = false;
        if (q && q.enabled && q.phase === 'ready') {
          try {
            waiting = await active(ws);
          } catch {}
        }
        items.push({
          id: ws.id,
          title: ws.title || ws.path,
          path: ws.path,
          queue: isExternal ? null : publicQueue(q),
          external: externalState,
          isExternal,
          readError,
          updatedAt,
          waiting,
        });
      }
      let heartbeat = null;
      try {
        heartbeat = read(path.join(home, 'host.json')).time || null;
      } catch {}
      return { ok: true, now: Date.now(), busy, heartbeat, workspaces: items };
    }
    const unregisterState = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/state',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者查看队列' });
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '仅支持 GET' }, { allow: 'GET' });
        try {
          sendJson(res, 200, await snapshot());
        } catch (e) {
          sendJson(res, 500, { ok: false, error: String(e?.message ?? e).slice(0, 300) });
        }
      },
    });
    const unregisterTask = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/task',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者查看队列' });
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '仅支持 GET' }, { allow: 'GET' });
        try {
          const url = new URL(req.url || '/', 'http://flow-queue.invalid');
          const ws = ctx.workspaceRegistry.get(url.searchParams.get('workspaceId'));
          const id = url.searchParams.get('id');
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (!id) return sendJson(res, 400, { ok: false, error: '缺少任务编号' });
          const q = read(store(ws));
          const task = q.tasks.find((item) => item.id === id);
          if (!task) return sendJson(res, 200, { ok: false, error: '找不到该任务' });
          sendJson(res, 200, { ok: true, task });
        } catch (e) {
          sendJson(res, 200, { ok: false, error: String(e?.message ?? e).slice(0, 300) });
        }
      },
    });
    const unregisterEdit = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/edit',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者操作队列' });
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '仅支持 POST' }, { allow: 'POST' });
        try {
          const body = await readText(req, BODY_LIMIT);
          let payload;
          try {
            payload = JSON.parse(body);
          } catch {
            return sendJson(res, 400, { ok: false, error: '请求 JSON 无法解析' });
          }
          if (
            !payload ||
            typeof payload.workspaceId !== 'string' ||
            !Number.isInteger(payload.index) ||
            typeof payload.task !== 'object' ||
            payload.task === null ||
            Array.isArray(payload.task)
          )
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, index, task}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (busy) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: editTask(ws, payload.index, payload.task) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const unregisterQueueModel = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/queue-model',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者操作队列' });
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '仅支持 POST' }, { allow: 'POST' });
        try {
          const body = await readText(req, BODY_LIMIT);
          let payload;
          try {
            payload = JSON.parse(body);
          } catch {
            return sendJson(res, 400, { ok: false, error: '请求 JSON 无法解析' });
          }
          if (
            !payload ||
            typeof payload.workspaceId !== 'string' ||
            !Object.prototype.hasOwnProperty.call(payload, 'modelSelection')
          )
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, modelSelection}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (busy) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: setQueueModel(ws, payload.modelSelection) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const unregisterRemove = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/remove-task',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者操作队列' });
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '仅支持 POST' }, { allow: 'POST' });
        try {
          const body = await readText(req, BODY_LIMIT);
          let payload;
          try {
            payload = JSON.parse(body);
          } catch {
            return sendJson(res, 400, { ok: false, error: '请求 JSON 无法解析' });
          }
          if (!payload || typeof payload.workspaceId !== 'string' || !Number.isInteger(payload.index))
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, index}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (busy) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: removeTask(ws, payload.index) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const unregisterCatalog = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/catalog',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者查看配置' });
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '仅支持 GET' }, { allow: 'GET' });
        try {
          const models = await ctx.get('modelController').catalog();
          const permissions = ctx.permissionPresets.catalog();
          sendJson(res, 200, { ok: true, models, permissions });
        } catch (e) {
          sendJson(res, 200, { ok: false, error: String(e?.message ?? e).slice(0, 300) });
        }
      },
    });
    const unregisterCommand = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/command',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者操作队列' });
        if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: '仅支持 POST' }, { allow: 'POST' });
        try {
          const body = await readText(req, BODY_LIMIT);
          let payload;
          try {
            payload = JSON.parse(body);
          } catch {
            return sendJson(res, 400, { ok: false, error: '请求 JSON 无法解析' });
          }
          if (
            !payload ||
            typeof payload.workspaceId !== 'string' ||
            (typeof payload.input !== 'string' && (typeof payload.task !== 'object' || payload.task === null))
          )
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, input} 或 {workspaceId, task}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (payload.task) {
            if (busy) throw Error('调度状态更新中，请稍后重试');
            sendJson(res, 200, { ok: true, text: appendTask(ws, payload.task) });
          } else sendJson(res, 200, { ok: true, text: command(ws, payload.input) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const tick = async () => {
      if (busy || signal.aborted) return;
      busy = true;
      try {
        const workspaces = ctx.workspaceRegistry.list();
        write(path.join(home, 'host.json'), {
          pid: process.pid,
          time: Date.now(),
          workspaces: workspaces.map((w) => w.path),
        });
        if (external) await deliver(ctx, external, signal, write);
        for (const ws of workspaces) {
          if (!ws.path || ws.path === external?.root || ws.id === external?.workspaceId) continue;
          const file = store(ws);
          if (!fs.existsSync(file)) continue;
          const q = read(file);
          const save = () => write(file, q);
          if (q.root !== ws.path) continue;
          if (q.workflow === 't25a' && q.submit && q.submit.index < q.cursor) {
            delete q.submit;
            save();
          }
          if (dueAutoRecovery(q)) save();
          if (!q.enabled && q.phase !== 'running') continue;
          if (q.workflow === 't25a' && q.submit && q.phase === 'ready' && q.enabled && !q.submit.failure) {
            q.phase = 'running';
            save();
          }
          try {
            await step(
              q,
              {
                busy: () => active(ws),
                evidence: (r) => evidenceAt(ws.path, r),
                create: (id) => create(ctx, ws, id, signal),
                send: (sid, id, t, prompt) =>
                  send(
                    ctx,
                    sid,
                    id,
                    '[' + t.id + '] ' + t.title,
                    prompt,
                    signal,
                    t.modelSelection || q.modelSelection || config.modelSelection,
                    t.permission || (config.readOnly ? 'read-only' : 'danger-full-access'),
                  ),
                resume: (sid, id, _task, prompt) => resume(ctx, sid, id, prompt, signal),
                outcome: async (sid, id) => {
                  const a = ctx.agents.get(sid);
                  if (!a) throw Error('原会话未载入，请先核实原任务后再重试');
                  const s = a.session;
                  return outcome(await s.readEvents(Math.max(0, s.seq - 80)), id);
                },
                after: q.workflow === 't25a' ? (task) => afterTask(q, task, { save, signal }) : undefined,
              },
              save,
            );
          } catch (e) {
            const wasEnabled = q.enabled;
            block(q, e);
            if (q.workflow === 't25a' && q.submit && (q.submit.stage === 'review' || q.submit.stage === 'verify'))
              q.submit.failure = String(e).slice(0, 5000);
            scheduleAutoRecovery(q, wasEnabled);
            save();
          }
        }
      } catch (e) {
        write(path.join(home, 'error.json'), { time: Date.now(), error: String(e).slice(0, 350) });
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(tick, 4000);
    return () => {
      controller.abort();
      clearInterval(timer);
      unregister();
      unregisterState();
      unregisterTask();
      unregisterEdit();
      unregisterQueueModel();
      unregisterRemove();
      unregisterCatalog();
      unregisterCommand();
    };
  });
}
