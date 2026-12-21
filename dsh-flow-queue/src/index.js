import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { initial, control, step, evidenceAt, clearTask, completedIds, selectNext } from './engine.js';
import { create, resume, send, occupied, readSession, bounded } from './desktop.js';
import { deliver } from './external.js';
import { recover, dueAutoRecovery, policy, block } from './recovery.js';
import { migrateLegacy } from './migrate.js';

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
function backupLegacy(file) {
  const base = file + '.' + Date.now() + '.legacy.bak';
  let target = base;
  for (let i = 1; fs.existsSync(target); i++) target = base + '.' + i;
  fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(target, 0o600);
}
// Reading a 0.2.x queue upgrades it in place after keeping the original bytes as a backup.
const read = (file) => {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!raw || typeof raw !== 'object' || (!raw.workflow && !raw.submit)) return raw;
  const migrated = migrateLegacy(raw);
  if (!migrated) return raw;
  backupLegacy(file);
  write(file, migrated);
  return migrated;
};
const key = (ws) => createHash('sha256').update(ws.path).digest('hex');
const store = (ws) => path.join(home, key(ws) + '.json');
const help =
  '/flow add 编号 任务说明 ｜ /flow load JSON ｜ /flow start ｜ /flow status ｜ /flow pause ｜ /flow retry 编号 ｜ /flow replace 编号 ｜ /flow reset CONFIRM';
export function publicQueue(q, withPrompts = false) {
  if (!q || !Array.isArray(q.tasks)) return null;
  return {
    phase: q.phase,
    enabled: Boolean(q.enabled),
    cursor: q.cursor,
    retry: policy(q.retry),
    retryDefaults: policy(),
    completed: completedIds(q).size,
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
    history: (q.history || []).map(({ id, session, finished, log }) => ({ id, session, finished, log })),
    recovery: q.recovery
      ? {
          attempts: q.recovery.attempts,
          maxAttempts: policy(q.retry).maxAttempts,
          at: q.recovery.at,
          strategy: q.recovery.strategy,
          log: q.recovery.log,
          replacements: q.recovery.replacements,
        }
      : null,
    legacy: Boolean(q.workflow || q.submit),
    migratedFrom: q.migratedFrom || null,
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
  const done = completedIds(q);
  const list = [q.tasks[q.cursor], ...q.tasks.filter((task, i) => i !== q.cursor && !done.has(task.id))]
    .filter(Boolean)
    .slice(0, 6)
    .map((t) => t.id + ' ' + t.title);
  return [
    q.phase === 'done' ? '全部完成' : q.enabled ? '调度中' : '已暂停',
    done.size + '/' + q.tasks.length,
    q.phase,
    q.session,
    q.error,
    q.recovery &&
      `恢复 ${q.recovery.attempts}/${policy(q.retry).maxAttempts} ${q.recovery.strategy} ${q.recovery.at ? new Date(q.recovery.at).toLocaleString() : ''}`,
    ...list,
  ]
    .filter(Boolean)
    .join('\n');
}
export function saveSettings(ws, settings) {
  const file = store(ws);
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (typeof settings.rules !== 'string' || settings.rules.length > 8000) throw Error('公共规则最多 8000 字符');
  if (!settings.retry) throw Error('缺少恢复设置');
  q.rules = settings.rules;
  const previous = policy(q.retry);
  const p = (q.retry = policy(settings.retry));
  const r = q.recovery;
  if (q.phase === 'retry_wait' && r) {
    if (!p.enabled || r.attempts > p.maxAttempts) {
      delete r.at;
      r.attempts = Math.max(0, r.attempts - 1);
      block(q, q.error + '\n已取消本次自动恢复。');
    } else {
      const delay = (cfg) => 1000 * cfg.delaysSeconds[Math.min(r.attempts, cfg.delaysSeconds.length) - 1];
      r.at += delay(p) - delay(previous);
      if (r.strategy === 'replace' && (!p.autoReplaceSession || r.replacements >= p.maxSessionReplacements))
        r.strategy = 'resume';
      else if (
        r.strategy === 'resume' &&
        p.autoReplaceSession &&
        r.replacements < p.maxSessionReplacements &&
        r.failures > p.maxSameSessionFailures
      )
        r.strategy = 'replace';
    }
  }
  write(file, q);
  return status(q);
}
export function appendTask(ws, task, afterId) {
  const file = store(ws);
  let q = fs.existsSync(file) ? read(file) : null;
  if (q?.workflow || q?.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  const tasks = q?.tasks.slice() ?? [];
  const anchor = afterId === undefined ? tasks.length - 1 : tasks.findIndex((t) => t.id === afterId);
  if (afterId !== undefined && anchor < 0) throw Error('所选任务已不存在，请刷新后重新选择');
  tasks.splice(anchor + 1, 0, task);
  const plan = initial({ tasks });
  if (!q) q = plan;
  else {
    const current = q.tasks[q.cursor]?.id;
    const done = completedIds(q);
    const pinned = q.phase !== 'done' && (q.phase !== 'ready' || q.session || q.request || q.recovery);
    q.tasks = plan.tasks;
    if (pinned) q.cursor = q.tasks.findIndex((t) => t.id === current);
    else selectNext(q, done);
  }
  q.root = ws.path;
  write(file, q);
  return status(q);
}
export function editTask(ws, index, patch, expectedId) {
  if (!Number.isInteger(index)) throw Error('任务序号无效');
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (index < 0 || index >= q.tasks.length) throw Error('找不到该任务');
  if (q.phase === 'done') throw Error('已完成的队列不能编辑');
  if (expectedId !== undefined && q.tasks[index].id !== expectedId) throw Error('任务位置已变，请刷新后重试');
  if (completedIds(q).has(q.tasks[index].id)) throw Error('已完成的任务不能编辑');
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
  if (index === q.cursor) {
    if (next.evidence !== current.evidence) delete q.before;
    if (
      JSON.stringify(next.modelSelection) !== JSON.stringify(current.modelSelection) ||
      next.permission !== current.permission
    ) {
      delete q.settings;
      if (q.session) q.sent = false;
    }
  }
  q.tasks = plan.tasks;
  write(file, q);
  return status(q);
}
export function setQueueModel(ws, modelSelection) {
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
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
export function removeTask(ws, index, expectedId) {
  if (!Number.isInteger(index)) throw Error('任务序号无效');
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (index < 0 || index >= q.tasks.length) throw Error('找不到该任务');
  if (q.phase === 'done') throw Error('已完成的队列不能删除任务');
  if (expectedId !== undefined && q.tasks[index].id !== expectedId) throw Error('任务位置已变，请刷新后重试');
  if (completedIds(q).has(q.tasks[index].id)) throw Error('已完成的任务不能删除');
  const currentRemovable = q.phase === 'blocked' || (q.phase === 'ready' && !q.enabled);
  if (index === q.cursor && !currentRemovable) throw Error('只能删除尚未开始的任务，或已中止或暂停队列的当前任务');
  const done = completedIds(q);
  q.tasks.splice(index, 1);
  if (index === q.cursor) {
    clearTask(q);
    selectNext(q, done);
    q.enabled = false;
  } else if (index < q.cursor) q.cursor--;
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
    if (!q || q.enabled || ['creating', 'replacing', 'recovering', 'running'].includes(q.phase))
      throw Error('仅可归档已经停止的队列');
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
    const locks = new Set();
    const active = async (ws) => {
      for (const agent of ctx.agents.list()) {
        const s = agent.session;
        if (s.header.cwd !== ws.path) continue;
        if (occupied(agent)) return true;
        if (agent.status === 'idle') continue;
        const ev = await bounded(signal, () => s.readEvents(Math.max(0, s.seq - 80)));
        const edge = ev.findLast((x) => x.type === 'turn/start' || x.type === 'turn/end');
        if (edge?.type === 'turn/start' || (!edge && ev.some((x) => x.type === 'step/start'))) return true;
      }
      return false;
    };
    function command(ws, input) {
      if (!ws) throw Error('先选择已登记的本地工作区');
      if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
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
      input: { hint: 'status | add 编号 任务 | load JSON | start | pause | retry 编号 | replace 编号' },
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
      return { ok: true, now: Date.now(), busy: locks.size > 0, heartbeat, workspaces: items };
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
          if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: editTask(ws, payload.index, payload.task, payload.id) });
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
          if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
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
          if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: removeTask(ws, payload.index, payload.id) });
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
            (!payload.settings &&
              typeof payload.input !== 'string' &&
              (typeof payload.task !== 'object' || payload.task === null))
          )
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, input} 或 {workspaceId, task}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (payload.task || payload.settings) {
            if (ws.id === external?.workspaceId || ws.path === external?.root) throw Error('该工作区由外部调度器管理');
            if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
            sendJson(res, 200, {
              ok: true,
              text: payload.settings
                ? saveSettings(ws, payload.settings)
                : appendTask(ws, payload.task, payload.afterId),
            });
          } else sendJson(res, 200, { ok: true, text: command(ws, payload.input) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const report = (e) => {
      if (!signal.aborted) write(path.join(home, 'error.json'), { time: Date.now(), error: String(e).slice(0, 350) });
    };
    async function runWorkspace(ws) {
      const file = store(ws);
      if (!fs.existsSync(file)) return;
      const q = read(file);
      if (q.root !== ws.path) return;
      const save = () => {
        signal.throwIfAborted();
        write(file, q);
      };
      if (q.workflow || q.submit) {
        if (q.phase !== 'done' && (q.enabled || q.phase !== 'blocked')) {
          block(q, '旧版队列格式不完整，无法自动迁移。请核对工作区后归档或修复队列文件。');
          save();
        }
        return;
      }
      if (dueAutoRecovery(q)) save();
      if (q.phase === 'retry_wait' || (!q.enabled && q.phase !== 'running')) return;
      const task = q.tasks[q.cursor];
      if (task && !q.settings)
        q.settings = {
          model: task.modelSelection || q.modelSelection || config.modelSelection,
          permission: task.permission || (config.readOnly ? 'read-only' : 'danger-full-access'),
        };
      try {
        await step(
          q,
          {
            busy: () => active(ws),
            evidence: (r) => evidenceAt(ws.path, r),
            create: (id) => bounded(signal, (s) => create(ctx, ws, id, s)),
            offset: (sid) => {
              const agent = ctx.agents.get(sid);
              if (agent) {
                q.settings.model ??= agent.model?.current?.();
                return agent.session.seq;
              }
              return bounded(signal, async (s) => (await readSession(ctx, sid, 0, s)).seq);
            },
            send: (sid, id, t, prompt, checkpoint) =>
              bounded(signal, (s) =>
                send(
                  ctx,
                  sid,
                  id,
                  '[' + t.id + '] ' + t.title,
                  prompt,
                  s,
                  q.settings.model,
                  q.settings.permission,
                  checkpoint,
                ),
              ),
            resume: (sid, id, t, prompt, checkpoint) =>
              bounded(signal, (s) => resume(ctx, sid, id, prompt, s, checkpoint)),
            read: (sid, from) => bounded(signal, (s) => readSession(ctx, sid, from, s)),
          },
          save,
        );
      } catch (e) {
        if (signal.aborted) return;
        if (q.phase === 'done' || !q.tasks[q.cursor]) throw e;
        recover(q, e);
        save();
      }
    }
    async function locked(key, fn) {
      if (locks.has(key) || signal.aborted) return;
      locks.add(key);
      try {
        await fn();
      } catch (e) {
        report(e);
      } finally {
        locks.delete(key);
      }
    }
    const tick = async () => {
      if (signal.aborted) return;
      try {
        const workspaces = ctx.workspaceRegistry.list();
        write(path.join(home, 'host.json'), {
          pid: process.pid,
          time: Date.now(),
          workspaces: workspaces.map((w) => w.path),
        });
        const jobs = [];
        if (external) jobs.push(locked(external.root, () => deliver(ctx, external, signal, write)));
        for (const ws of workspaces) {
          if (!ws.path || ws.path === external?.root || ws.id === external?.workspaceId) continue;
          jobs.push(locked(ws.path, () => runWorkspace(ws)));
        }
        await Promise.all(jobs);
      } catch (e) {
        report(e);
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
