import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import {
  initial,
  control,
  step,
  evidenceAt,
  clearTask,
  completedIds,
  selectNext,
  settingsOf,
  resetConfirmMasks,
  isRemoteStage,
  FORMAT_VERSION,
  validate,
  handleHostError,
} from './engine.js';
import {
  create,
  resume,
  send,
  occupied,
  readSession,
  bounded,
  readState,
  cancel,
  restrictTools,
  currentModel,
} from './desktop.js';
import { deliver } from './external.js';
import { policy, sanitize, recover, block, record } from './recovery.js';
import { migrateLegacy, upgradeQueue } from './migrate.js';
import {
  confirmationPolicy,
  unattendedPolicy,
  normalizeModelSelection,
  taskModelConflict,
  CONFIRMATION_DEFAULTS,
  UNATTENDED_DEFAULTS,
} from './config.js';
import { CloudBudget } from './budget.js';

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
const ACTIVE_PHASES = ['creating', 'running', 'recovering', 'replacing'];

function write(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

function backupQueue(file, suffix) {
  const base = file + '.' + Date.now() + suffix;
  let target = base;
  for (let i = 1; fs.existsSync(target); i++) target = base + '.' + i;
  fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(target, 0o600);
  return target;
}

// Reading an older queue upgrades it in place after keeping the original bytes as a backup.
const read = (file) => {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!raw || typeof raw !== 'object') return raw;
  if (raw.workflow || raw.submit) {
    const migrated = migrateLegacy(raw);
    if (!migrated) return raw;
    backupQueue(file, '.legacy.bak');
    write(file, migrated);
    return migrated;
  }
  if (!raw.formatVersion || raw.formatVersion < FORMAT_VERSION) {
    const upgraded = upgradeQueue(raw);
    if (!upgraded) return raw;
    backupQueue(file, '.upgrade.bak');
    write(file, upgraded);
    return upgraded;
  }
  return raw;
};
const key = (ws) => createHash('sha256').update(ws.path).digest('hex');
const store = (ws) => path.join(home, key(ws) + '.json');
const budgetStore = (ws) => path.join(home, key(ws) + '.budget.json');
const archiveFile = /^([0-9a-f]{64})\.json\.(\d{10,16})\.bak$/;
const archiveSummaries = new Map();

function archiveSummary(id, archivedAt, q) {
  if (!q || typeof q !== 'object' || !Array.isArray(q.tasks)) throw Error('归档文件缺少任务列表');
  const view = publicQueue(q, false, archivedAt);
  if (!view) throw Error('归档文件缺少任务列表');
  return {
    id,
    archivedAt,
    workspacePath: typeof q.root === 'string' && q.root ? q.root : null,
    phase: view.phase || null,
    enabled: Boolean(view.enabled),
    total: view.total,
    completed: view.completed,
    ...(view.legacy ? { legacy: true } : {}),
  };
}

function attachArchiveWorkspace(summary, hash, workspaces) {
  const ws =
    workspaces.find((item) => item.path === summary.workspacePath) || workspaces.find((item) => key(item) === hash);
  return {
    ...summary,
    workspacePath: summary.workspacePath || ws?.path || null,
    workspaceId: ws?.id ?? null,
    workspaceTitle: ws?.title || null,
  };
}

function listArchives(workspaces) {
  let names;
  try {
    names = fs.readdirSync(home);
  } catch {
    return [];
  }
  const kept = new Set();
  const list = [];
  for (const name of names) {
    const match = archiveFile.exec(name);
    if (!match) continue;
    const file = path.join(home, name);
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    const cacheKey = [stat.size, stat.mtimeMs, stat.ino].join(':');
    const archivedAt = Number(match[2]);
    let cached = archiveSummaries.get(name);
    if (!cached || cached.key !== cacheKey) {
      let summary;
      try {
        summary = archiveSummary(name, archivedAt, JSON.parse(fs.readFileSync(file, 'utf8')));
      } catch (error) {
        summary = {
          id: name,
          archivedAt,
          error: String(error?.message ?? error).slice(0, 200),
        };
      }
      cached = { key: cacheKey, summary };
      archiveSummaries.set(name, cached);
    }
    kept.add(name);
    list.push(attachArchiveWorkspace(cached.summary, match[1], workspaces));
  }
  for (const name of archiveSummaries.keys()) if (!kept.has(name)) archiveSummaries.delete(name);
  list.sort((a, b) => b.archivedAt - a.archivedAt || String(a.id).localeCompare(String(b.id)));
  return list;
}

function readArchive(id, workspaces) {
  const match = archiveFile.exec(String(id || ''));
  if (!match) throw Object.assign(Error('归档编号无效'), { statusCode: 400 });
  let q;
  try {
    q = JSON.parse(fs.readFileSync(path.join(home, id), 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') throw Object.assign(Error('找不到该归档'), { statusCode: 404 });
    throw error;
  }
  const archivedAt = Number(match[2]);
  const summary = archiveSummary(id, archivedAt, q);
  const view = publicQueue(q, false, archivedAt);
  const historyById = new Map((Array.isArray(q.history) ? q.history : []).map((item) => [item?.id, item]));
  const tasks = view.tasks.map((task, index) => {
    const raw = Array.isArray(q.tasks) ? q.tasks[index] : {};
    const history = historyById.get(task.id);
    const session = history?.session || raw?.suspend?.session || (index === view.cursor ? view.session : null) || null;
    return {
      ...task,
      prompt: typeof raw?.prompt === 'string' ? raw.prompt : '',
      ...(session ? { session } : {}),
      ...(history?.finished !== undefined ? { finished: history.finished } : {}),
      ...(history?.durationMs !== undefined ? { durationMs: history.durationMs } : {}),
      ...(history?.remote !== undefined ? { remote: Boolean(history.remote) } : {}),
      ...(history?.manual ? { manual: true } : {}),
    };
  });
  return {
    ...attachArchiveWorkspace(summary, match[1], workspaces),
    rules: view.rules || '',
    tasks,
  };
}
const help =
  '/flow add 编号 任务说明 ｜ /flow load JSON ｜ /flow start ｜ /flow status ｜ /flow pause ｜ /flow retry 编号 ｜ /flow replace 编号 ｜ /flow state 编号 done|deferred|pending ｜ /flow ack ｜ /flow reset CONFIRM';

function publicTask(q, task, now) {
  const plan = task.plan;
  const stages = plan?.stages || [];
  const idx = stages.length ? Math.min(Math.max(0, task.stageIndex ?? 0), stages.length - 1) : null;
  const stage = idx === null ? null : stages[idx];
  const st = task.stageState || {};
  const elapsedMs =
    task.firstStartedAt !== undefined
      ? (task.elapsedMs || 0) + Math.max(0, now - task.firstStartedAt)
      : task.elapsedMs || 0;
  let nextAction = null;
  if (task.state === 'running' || task.state === 'confirming' || task.state === 'recovering') {
    if (task.state === 'confirming') nextAction = '等待补询结果';
    else if (task.waitUntil && task.waitUntil > now)
      nextAction = '退避等待至 ' + new Date(task.waitUntil).toLocaleTimeString();
    else if (task.state === 'recovering') nextAction = '准备新会话重试';
    else nextAction = '观察当前会话';
  } else if (task.state === 'deferred') nextAction = '待处理（需人工确认或重试）';
  else if (task.state === 'waiting_dependency') nextAction = '等待依赖完成';
  const base = {
    id: task.id,
    title: task.title,
    evidence: task.evidence,
    ...(task.modelSelection ? { modelSelection: task.modelSelection } : {}),
    ...(task.permission ? { permission: task.permission } : {}),
    ...(task.dependsOn?.length ? { dependsOn: task.dependsOn } : {}),
    ...(task.allowCloud !== undefined ? { allowCloud: task.allowCloud } : {}),
    ...(task.taskMinutes !== undefined ? { taskMinutes: task.taskMinutes } : {}),
    ...(task.noAutoRetry ? { noAutoRetry: true } : {}),
    state: task.state || (completedIds(q).has(task.id) ? 'done' : 'pending'),
    generation: task.generation || 0,
    ...(task.suspend ? { suspend: task.suspend } : {}),
    ...(task.suspendHistory?.length ? { suspendHistory: task.suspendHistory.slice(-5) } : {}),
    ...(task.scene ? { scene: task.scene } : {}),
    ...(task.plan
      ? {
          plan: {
            mode: task.plan.mode,
            onFailure: task.plan.onFailure,
            taskMinutes: task.plan.taskMinutes,
            sessionMinutes: task.plan.sessionMinutes,
            inputMinutes: task.plan.inputMinutes,
            sameErrorLimit: task.plan.sameErrorLimit,
            stageCount: stages.length,
            stage: stage
              ? {
                  index: idx,
                  kind: stage.kind,
                  label: stage.label,
                  remote: Boolean(stage.remote),
                  attempts: stage.attempts,
                  attemptsUsed: st.attemptsUsed || 0,
                  minutes: stage.minutes,
                  modelSelection: stage.modelSelection || null,
                }
              : null,
          },
        }
      : {}),
    actualModel: task.actualModel || null,
    elapsedMs,
    nextAction,
    takeovers: task.takeovers || 0,
    ...(task.waitUntil ? { waitUntil: task.waitUntil } : {}),
    ...(task.log?.length ? { log: task.log.slice(-20) } : {}),
    conflict: taskModelConflict(task, q.unattended, q.modelSelection),
  };
  if (base.scene) {
    base.scene = {
      ...base.scene,
      changes: (base.scene.changes || []).map((c) => ({ path: c.path, status: c.status })),
    };
  }
  return base;
}

export function publicQueue(q, withPrompts = false, now = Date.now()) {
  if (!q || !Array.isArray(q.tasks)) return null;
  let retry;
  let confirmation;
  let unattended;
  try {
    ({ retry, confirmation, unattended } = settingsOf(q));
  } catch {
    retry = policy();
    confirmation = confirmationPolicy();
    unattended = unattendedPolicy();
  }
  const completed = completedIds(q);
  const tasks = q.tasks.map((task) => publicTask(q, task, now));
  const history = (q.history || []).map((item) => ({
    id: item.id,
    session: item.session,
    finished: item.finished,
    log: item.log,
    ...(item.generation !== undefined ? { generation: item.generation } : {}),
    ...(item.model ? { model: item.model } : {}),
    ...(item.remote !== undefined ? { remote: item.remote } : {}),
    ...(item.durationMs !== undefined ? { durationMs: item.durationMs } : {}),
    ...(item.takeovers !== undefined ? { takeovers: item.takeovers } : {}),
    ...(item.manual ? { manual: true } : {}),
  }));
  const historyById = new Map(history.map((item) => [item.id, item]));
  let doneLocal = 0;
  let doneRemote = 0;
  let doneCount = 0;
  let running = 0;
  let deferred = 0;
  let waitingDependency = 0;
  let pending = 0;
  let elapsedMs = 0;
  let takeovers = 0;
  for (const task of tasks) {
    takeovers += task.takeovers || 0;
    if (task.state === 'done') {
      doneCount += 1;
      const h = historyById.get(task.id);
      if (h?.remote) doneRemote += 1;
      else doneLocal += 1;
      elapsedMs += h?.durationMs ?? task.elapsedMs ?? 0;
    } else {
      elapsedMs += task.elapsedMs || 0;
      if (['running', 'confirming', 'recovering'].includes(task.state)) running += 1;
      else if (task.state === 'deferred') deferred += 1;
      else if (task.state === 'waiting_dependency') waitingDependency += 1;
      else pending += 1;
    }
  }
  const pause = q.pause ? { ...q.pause } : null;
  const resumeAvailable = Boolean(pause) || q.phase === 'blocked' || q.phase === 'halted' || q.phase === 'retry_wait';
  const summary = {
    total: tasks.length,
    done: doneCount,
    doneLocal,
    doneRemote,
    running,
    deferred,
    waitingDependency,
    pending,
    elapsedMs,
    takeovers,
  };
  return {
    phase: q.phase,
    enabled: Boolean(q.enabled),
    pausedBy: q.pausedBy || null,
    pause,
    residue: q.residue || null,
    resumeAvailable,
    cursor: q.cursor,
    retry,
    retryDefaults: policy(),
    confirmation,
    confirmationDefaults: { ...CONFIRMATION_DEFAULTS },
    unattended,
    unattendedDefaults: structuredClone(UNATTENDED_DEFAULTS),
    completed: completed.size,
    total: q.tasks.length,
    summary,
    tasks: withPrompts ? q.tasks : tasks,
    rules: q.rules || '',
    session: q.session || null,
    error: q.error || null,
    confirm: q.confirm
      ? {
          status: q.confirm.status,
          taskId: q.confirm.taskId,
          turn: q.confirm.turn,
          used: q.confirm.used,
          maxAttempts: q.confirm.maxAttempts,
          toolsMode: q.confirm.toolsMode || null,
          startedAt: q.confirm.startedAt || null,
          deadline: q.confirm.deadline || null,
          anomaly: q.confirm.anomaly || null,
          originalReply: q.confirm.originalReply || null,
        }
      : null,
    waiting: q.waiting || null,
    stopRequest: q.stopRequest || null,
    health: q.health
      ? {
          consecutiveFailures: q.health.consecutiveFailures ?? 0,
          failedTasks: q.health.failedIds || [],
          lastCheckAt: q.health.lastCheckAt || null,
          lastResult: q.health.lastResult || null,
        }
      : null,
    history,
    recovery: q.recovery
      ? {
          attempts: q.recovery.attempts,
          maxAttempts: retry.maxAttempts,
          at: q.recovery.at,
          strategy: q.recovery.strategy,
          log: q.recovery.log,
          replacements: q.recovery.replacements,
        }
      : null,
    legacy: Boolean(q.workflow || q.submit),
    migratedFrom: q.migratedFrom || null,
    upgradedFrom: q.upgradedFrom || null,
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

export function status(q, now = Date.now()) {
  if (!q) return '本工作区没有队列。' + help;
  const done = completedIds(q);
  const list = [
    q.tasks[q.cursor],
    ...q.tasks.filter((task, i) => i !== q.cursor && task.state !== 'done' && !done.has(task.id)),
  ]
    .filter(Boolean)
    .slice(0, 6)
    .map((t) => t.id + ' ' + (t.title || ''));
  const headline =
    q.phase === 'done'
      ? '全部完成'
      : q.phase === 'halted'
        ? '运行结束，待处理'
        : q.phase === 'blocked'
          ? '已暂停或阻塞'
          : q.enabled
            ? '调度中'
            : '已暂停';
  return [
    headline,
    done.size + '/' + q.tasks.length,
    q.phase,
    q.session,
    q.error,
    q.pause && q.pause.kind === 'system'
      ? '系统暂停：' +
        q.pause.message +
        (q.pause.nextProbeAt ? '（下次探测 ' + new Date(q.pause.nextProbeAt).toLocaleTimeString() + '）' : '')
      : null,
    q.residue ? '待确认文件：' + (q.residue.files || []).join(', ') : null,
    q.confirm && `补询 ${q.confirm.status} ${q.confirm.toolsMode || ''}`,
    q.recovery &&
      `恢复 ${q.recovery.attempts}/${policy(q.retry).maxAttempts} ${q.recovery.strategy} ${q.recovery.at ? new Date(q.recovery.at).toLocaleString() : ''}`,
    ...list,
  ]
    .filter(Boolean)
    .join('\n');
}

function validModelConfig(modelSelection) {
  if (modelSelection === null || modelSelection === undefined) return null;
  return normalizeModelSelection(modelSelection);
}

export function saveSettings(ws, settings) {
  const file = store(ws);
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (!settings || typeof settings !== 'object') throw Error('设置无效');
  const rules = settings.rules === undefined ? q.rules || '' : settings.rules;
  if (typeof rules !== 'string' || rules.length > 8000) throw Error('公共规则最多 8000 字符');
  if (!settings.retry) throw Error('缺少恢复设置');
  // Validate everything before mutating the queue so a rejected save leaves the existing state intact.
  const nextRetry = policy(settings.retry);
  const nextConfirmation =
    settings.confirmation === undefined
      ? confirmationPolicy(q.confirmation === undefined ? { ...CONFIRMATION_DEFAULTS } : q.confirmation)
      : confirmationPolicy(settings.confirmation);
  const nextUnattended =
    settings.unattended === undefined
      ? unattendedPolicy(q.unattended === undefined ? undefined : q.unattended)
      : unattendedPolicy(settings.unattended);
  q.rules = rules;
  const previous = policy(q.retry);
  const p = (q.retry = nextRetry);
  q.confirmation = nextConfirmation;
  q.unattended = nextUnattended;
  const r = q.recovery;
  if (q.phase === 'retry_wait' && r && r.at !== undefined) {
    if (!p.enabled || r.attempts > p.maxAttempts) {
      delete r.at;
      r.attempts = Math.max(0, r.attempts - 1);
      block(q, (q.error || '') + '\n已取消本次自动恢复。');
      record(q, '已取消本次自动恢复。');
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
  const currentId = q?.tasks[q.cursor]?.id;
  const pendingInsert = tasks.slice();
  pendingInsert.splice(anchor + 1, 0, task);
  const plan = validateTasksOnly({ tasks: pendingInsert, rules: q?.rules || '' });
  const oldById = new Map(tasks.map((item) => [item.id, item]));
  const merged = plan.tasks.map((item) => {
    const old = oldById.get(item.id);
    if (!old) return { ...item, state: 'pending', generation: 0 };
    return { ...old, ...item, state: old.state, generation: old.generation || 0 };
  });
  if (!q) {
    const fresh = initial({ tasks: plan.tasks, rules: plan.rules });
    q = fresh;
  } else {
    q.tasks = merged;
    const pinned =
      q.phase !== 'done' &&
      q.phase !== 'halted' &&
      (q.phase !== 'ready' ||
        Boolean(q.session || q.request || q.recovery) ||
        q.tasks.some((item) => ['running', 'confirming', 'recovering'].includes(item.state)));
    if (pinned) {
      q.cursor = q.tasks.findIndex((item) => item.id === currentId);
      if (q.cursor < 0) q.cursor = 0;
      const completed = completedIds(q);
      for (const item of q.tasks) {
        if (['done', 'deferred', 'running', 'confirming', 'recovering'].includes(item.state)) continue;
        item.state = (item.dependsOn || []).every((dep) => completed.has(dep)) ? 'pending' : 'waiting_dependency';
      }
    } else {
      selectNext(q);
    }
  }
  q.root = ws.path;
  write(file, q);
  return status(q);
}

function validateTasksOnly(input) {
  return validate({ tasks: input.tasks, rules: input.rules || '' });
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
  const completed = completedIds(q);
  if (completed.has(q.tasks[index].id) || q.tasks[index].state === 'done') throw Error('已完成的任务不能编辑');
  const current = q.tasks[index];
  const deferred = current.state === 'deferred';
  const currentEditable =
    deferred || q.phase === 'blocked' || q.phase === 'halted' || (q.phase === 'ready' && !q.enabled);
  if (index === q.cursor && !currentEditable) throw Error('只能编辑尚未开始的任务，或已中止、挂起或暂停队列的当前任务');
  if (['running', 'confirming', 'recovering'].includes(current.state)) throw Error('正在执行的任务不能编辑');
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw Error('编辑内容无效');
  if (patch.id !== undefined && patch.id !== current.id) throw Error('任务编号不可修改');
  const nextRaw = { ...current };
  for (const field of [
    'title',
    'prompt',
    'evidence',
    'modelSelection',
    'permission',
    'dependsOn',
    'allowCloud',
    'taskMinutes',
    'noAutoRetry',
  ]) {
    if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
    if (patch[field] === null || patch[field] === undefined) delete nextRaw[field];
    else nextRaw[field] = patch[field];
  }
  const candidate = q.tasks.map((item, i) => (i === index ? nextRaw : item));
  const plan = validate({ tasks: candidate, rules: q.rules || '' });
  const cleaned = plan.tasks[index];
  const RUNTIME_KEYS = [
    'state',
    'generation',
    'plan',
    'stageIndex',
    'stageState',
    'takeovers',
    'log',
    'suspend',
    'scene',
    'baselineFiles',
    'baselineAt',
    'actualModel',
    'elapsedMs',
    'firstStartedAt',
    'confirmUsed',
    'dispatchedCount',
    'failureRecord',
    'checks',
    'evidenceBefore',
    'waitUntil',
    'readFailures',
    'reservation',
  ];
  const next = { ...cleaned };
  for (const key of RUNTIME_KEYS) if (Object.hasOwn(current, key)) next[key] = current[key];
  if (next.evidence !== current.evidence) {
    delete current.evidenceBefore;
    delete next.evidenceBefore;
    if (index === q.cursor) delete q.before;
  }
  if (index === q.cursor) {
    if (
      JSON.stringify(next.modelSelection) !== JSON.stringify(current.modelSelection) ||
      next.permission !== current.permission
    ) {
      delete q.settings;
      if (q.session) q.sent = false;
      delete next.plan;
      next.stageIndex = 0;
      delete next.stageState;
    }
    if (
      next.taskMinutes !== current.taskMinutes ||
      JSON.stringify(next.dependsOn) !== JSON.stringify(current.dependsOn) ||
      next.allowCloud !== current.allowCloud
    ) {
      delete next.plan;
      next.stageIndex = 0;
      delete next.stageState;
    }
  }
  if (deferred && next.prompt !== current.prompt) {
    // Requirements updated while suspended; keep the task suspended until the user retries it.
    if (next.suspend) next.suspend.previousQuestion = next.suspend.question;
  }
  q.tasks = q.tasks.map((item, i) => (i === index ? next : item));
  // Revalidate dependency states after edit.
  for (const item of q.tasks) {
    if (['done', 'deferred', 'running', 'confirming', 'recovering'].includes(item.state)) continue;
    const done = completedIds(q);
    item.state = (item.dependsOn || []).every((dep) => done.has(dep)) ? 'pending' : 'waiting_dependency';
  }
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
    q.modelSelection = validModelConfig(modelSelection);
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
  const target = q.tasks[index];
  if (completedIds(q).has(target.id) || target.state === 'done') throw Error('已完成的任务不能删除');
  const currentRemovable =
    target.state === 'deferred' || q.phase === 'blocked' || q.phase === 'halted' || (q.phase === 'ready' && !q.enabled);
  if (index === q.cursor && !currentRemovable)
    throw Error('只能删除尚未开始的任务，或已中止、挂起或暂停队列的当前任务');
  if (['running', 'confirming', 'recovering'].includes(target.state)) throw Error('正在执行的任务不能删除');
  const dependent = q.tasks.find((item) => item.id !== target.id && (item.dependsOn || []).includes(target.id));
  if (dependent) throw Error('任务 ' + dependent.id + ' 依赖 ' + target.id + '，不能删除');
  const done = completedIds(q);
  const currentId = q.tasks[q.cursor]?.id;
  q.tasks.splice(index, 1);
  if (index === q.cursor) {
    clearTask(q);
    delete q.pause;
    delete q.residue;
    delete q.pausedBy;
    q.error = undefined;
    q.phase = 'ready';
    q.enabled = false;
    selectNext(q);
  } else {
    if (currentId && q.cursor !== 0 && index < q.cursor) {
      const idx = q.tasks.findIndex((item) => item.id === currentId);
      if (idx >= 0) q.cursor = idx;
    }
    for (const item of q.tasks) {
      if (['done', 'deferred', 'running', 'confirming', 'recovering'].includes(item.state)) continue;
      item.state = (item.dependsOn || []).every((dep) => done.has(dep)) ? 'pending' : 'waiting_dependency';
    }
    if (q.phase === 'done' || q.phase === 'halted') {
      // keep consistent after removal
      const remaining = q.tasks.some((item) => item.state !== 'done');
      if (!remaining) {
        q.phase = 'done';
        q.enabled = false;
      }
    }
  }
  write(file, q);
  return status(q);
}

function pushManualLog(task, action, now, extra = {}) {
  task.log ??= [];
  task.log.push({ time: now, task: task.id, generation: task.generation ?? 0, action, ...extra });
  task.log = task.log.slice(-80);
}

export function retryTasks(ws, ids, options = {}) {
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => typeof id !== 'string'))
    throw Error('缺少要重试的任务编号');
  const unique = [...new Set(ids)];
  let modelSelection = null;
  if (options.modelSelection !== undefined && options.modelSelection !== null) {
    if (unique.length > 1 && options.modelSelection !== undefined) throw Error('指定模型重试一次只能选择一个任务');
    modelSelection = validModelConfig(options.modelSelection);
  }
  if (q.pause?.kind === 'safety') throw Error('队列因安全原因暂停，请先确认已处理现场并继续。');
  const now = Date.now();
  const targets = [];
  for (const id of unique) {
    const task = q.tasks.find((item) => item.id === id);
    if (!task) throw Error('找不到任务 ' + id);
    if (task.state === 'done' || completedIds(q).has(id)) throw Error('任务 ' + id + ' 已完成，不能重试');
    const isCurrent = q.tasks[q.cursor]?.id === id;
    const legacyBlocked = isCurrent && ['blocked', 'retry_wait'].includes(q.phase);
    if (task.state !== 'deferred' && !legacyBlocked) throw Error('仅可重试已挂起或被阻塞的任务：' + id);
    if (['running', 'confirming', 'recovering'].includes(task.state)) throw Error('任务正在执行，不能重试：' + id);
    targets.push(task);
  }
  const activeTask = q.tasks.find((item) => ['running', 'confirming', 'recovering'].includes(item.state));
  const activeId =
    activeTask?.id ||
    (ACTIVE_PHASES.includes(q.phase) && q.tasks[q.cursor]?.state !== 'deferred' ? q.tasks[q.cursor]?.id : null);
  const affectsActive = Boolean(activeId && targets.some((task) => task.id === activeId));
  if (activeId && !affectsActive) {
    for (const task of targets) {
      const previousSuspend = task.suspend ? { ...task.suspend } : null;
      const previousSession = task.suspend?.session || null;
      if (task.suspend) {
        task.suspendHistory = [...(task.suspendHistory || []), task.suspend].slice(-5);
      }
      delete task.suspend;
      delete task.plan;
      task.stageIndex = 0;
      delete task.stageState;
      delete task.waitUntil;
      task.confirmUsed = 0;
      delete task.firstStartedAt;
      delete task.readFailures;
      delete task.baselineFiles;
      delete task.baselineAt;
      task.state = 'pending';
      if (modelSelection) task.modelSelection = modelSelection;
      pushManualLog(task, '手动重试（新代次）', now, {
        kind: 'manual_retry',
        session: previousSession,
        ...(previousSuspend?.question ? { question: previousSuspend.question } : {}),
        ...(previousSuspend?.reason ? { reason: previousSuspend.reason } : {}),
        ...(modelSelection ? { model: modelSelection.provider + ' / ' + modelSelection.model } : {}),
      });
    }
    write(file, q);
    return status(q, now);
  }
  for (const task of targets) {
    const wasCurrent = q.tasks[q.cursor]?.id === task.id;
    const previousGeneration = task.generation || 0;
    const previousSuspend = task.suspend ? { ...task.suspend } : null;
    const previousSession = task.suspend?.session || (wasCurrent ? q.session : null);
    if (task.suspend) {
      task.suspendHistory = [...(task.suspendHistory || []), task.suspend].slice(-5);
    }
    // New generation for a suspend/blocked item; history and daily cloud budget are kept.
    task.generation = previousGeneration;
    delete task.suspend;
    delete task.plan;
    task.stageIndex = 0;
    delete task.stageState;
    delete task.waitUntil;
    task.confirmUsed = 0;
    delete task.firstStartedAt;
    delete task.readFailures;
    delete task.baselineFiles;
    delete task.baselineAt;
    task.state = 'pending';
    if (modelSelection) task.modelSelection = modelSelection;
    pushManualLog(task, '手动重试（新代次）', now, {
      kind: 'manual_retry',
      session: previousSession,
      ...(previousSuspend?.question ? { question: previousSuspend.question } : {}),
      ...(previousSuspend?.reason ? { reason: previousSuspend.reason } : {}),
      ...(modelSelection ? { model: modelSelection.provider + ' / ' + modelSelection.model } : {}),
    });
    if (wasCurrent) {
      if (modelSelection && q.session) {
        q.previousSession = q.session;
        delete q.session;
        delete q.sent;
        delete q.dispatch;
        delete q.request;
      }
      if (q.recovery) {
        if (q.phase === 'retry_wait') {
          delete q.recovery.at;
        } else {
          q.recovery.attempts = 0;
          q.recovery.failures = 0;
          q.recovery.replacements = 0;
          q.recovery.strategy = q.session ? (modelSelection ? 'replace' : 'resume') : 'create';
        }
        delete q.recovery.waitSince;
        delete q.recovery.unloaded;
      }
      delete q.confirm;
      delete q.stopRequest;
      delete q.waiting;
      delete q.waitUntil;
      delete q.actualModel;
      delete q.error;
    }
  }
  delete q.pause;
  delete q.pausedBy;
  delete q.error;
  q.enabled = true;
  q.phase = 'ready';
  selectNext(q);
  write(file, q);
  return status(q, now);
}

export function retryTask(ws, id, options = {}) {
  return retryTasks(ws, [id], options);
}

function taskElapsed(task, now) {
  return (task.elapsedMs || 0) + (task.firstStartedAt !== undefined ? Math.max(0, now - task.firstStartedAt) : 0);
}

// Manual status override for tasks the user handled outside the queue or wants to hold.
// Never touches a running session; keeps history and dependency state consistent.
export function setTaskState(ws, id, target) {
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (!['done', 'deferred', 'pending'].includes(target)) throw Error('目标状态仅支持 done / deferred / pending');
  const task = (q.tasks || []).find((item) => item.id === id);
  if (!task) throw Error('找不到任务 ' + id);
  const now = Date.now();
  const isCurrent = q.tasks[q.cursor]?.id === id;
  const isActive =
    ['running', 'confirming', 'recovering'].includes(task.state) || (ACTIVE_PHASES.includes(q.phase) && isCurrent);
  if (isActive) throw Error('任务正在执行，不能手动修改状态：' + id);
  const completed = completedIds(q);
  const previousState = task.state || (completed.has(id) ? 'done' : 'pending');
  const historyIndex = (q.history || []).findIndex((item) => item.id === id);
  const historyEntry = historyIndex >= 0 ? q.history[historyIndex] : null;

  if (target === 'done') {
    if (task.state === 'done' || completed.has(id)) throw Error('任务 ' + id + ' 已完成，不能重复标记');
    const elapsed = taskElapsed(task, now);
    const session = task.suspend?.session || (isCurrent ? q.session : null) || null;
    if (task.suspend) task.suspendHistory = [...(task.suspendHistory || []), task.suspend].slice(-5);
    for (const key of [
      'suspend',
      'plan',
      'stageIndex',
      'stageState',
      'waitUntil',
      'confirmUsed',
      'firstStartedAt',
      'readFailures',
      'baselineFiles',
      'baselineAt',
      'scene',
      'conflict',
    ])
      delete task[key];
    task.state = 'done';
    task.elapsedMs = elapsed;
    pushManualLog(task, '手动标记完成', now, {
      kind: 'manual_done',
      previousState,
      ...(session ? { session } : {}),
    });
    q.history ??= [];
    q.history.push({
      id: task.id,
      session,
      finished: now,
      log: (task.log || []).slice(-80),
      generation: task.generation || 0,
      model: task.actualModel || q.actualModel || null,
      remote: false,
      durationMs: elapsed,
      takeovers: task.takeovers || 0,
      manual: true,
    });
    if (isCurrent || ['blocked', 'halted', 'retry_wait'].includes(q.phase) || q.pause?.kind === 'safety') {
      for (const key of ['confirm', 'stopRequest', 'waiting', 'waitUntil', 'error', 'recovery', 'actualModel'])
        delete q[key];
      if (q.pause?.kind === 'safety') {
        delete q.pause;
        delete q.residue;
        delete q.pausedBy;
      }
      q.phase = 'ready';
      if (q.pausedBy !== 'user') q.enabled = true;
      selectNext(q);
    } else {
      const done = completedIds(q);
      for (const item of q.tasks) {
        if (item.state === 'waiting_dependency' && (item.dependsOn || []).every((dep) => done.has(dep)))
          item.state = 'pending';
      }
      if (['done', 'halted'].includes(q.phase)) selectNext(q);
    }
    write(file, q);
    return status(q, now);
  }

  if (target === 'deferred') {
    if (task.state === 'done' || completed.has(id)) throw Error('已完成的任务不能改为待处理：' + id);
    if (previousState === 'deferred') return status(q, now);
    task.elapsedMs = taskElapsed(task, now);
    delete task.firstStartedAt;
    task.state = 'deferred';
    task.suspend = { reason: '人工挂起', message: '手动标记为待处理', at: now };
    pushManualLog(task, '手动标记为待处理', now, { kind: 'manual_deferred', previousState });
    write(file, q);
    return status(q, now);
  }

  if (previousState === 'deferred') {
    if (task.suspend) task.suspendHistory = [...(task.suspendHistory || []), task.suspend].slice(-5);
    delete task.suspend;
    task.state = 'pending';
    pushManualLog(task, '手动恢复为未完成', now, { kind: 'manual_pending', previousState });
    if (isCurrent && ['halted', 'blocked'].includes(q.phase)) {
      q.phase = 'ready';
      if (q.pausedBy !== 'user') q.enabled = true;
    }
    write(file, q);
    return status(q, now);
  }
  if (previousState === 'done') {
    if (!historyEntry?.manual) throw Error('仅可撤销手动标记完成的任务：' + id);
    const downstream = q.tasks.find(
      (item) =>
        item.id !== id && (item.dependsOn || []).includes(id) && (item.state === 'done' || completed.has(item.id)),
    );
    if (downstream) throw Error('已有依赖此任务的项目完成，不能撤销：' + id);
    q.history.splice(historyIndex, 1);
    task.state = 'pending';
    pushManualLog(task, '撤销手动完成', now, { kind: 'manual_undo_done' });
    selectNext(q);
    write(file, q);
    return status(q, now);
  }
  throw Error('当前状态不能改为未完成：' + id);
}

export function acknowledge(ws) {
  const file = store(ws);
  if (!fs.existsSync(file)) throw Error('队列不存在');
  const q = read(file);
  if (q.workflow || q.submit) throw Error('旧版队列格式不完整，无法自动迁移，仅可归档');
  if (!q.pause || q.pause.kind !== 'safety') {
    if (q.pause?.kind === 'system') throw Error('系统暂停正在等待健康探测恢复，请使用继续调度或等待探测。');
    throw Error('当前没有需要确认处理的现场');
  }
  delete q.pause;
  delete q.residue;
  delete q.error;
  delete q.pausedBy;
  q.enabled = true;
  q.phase = 'ready';
  selectNext(q);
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
    if (
      !q ||
      q.enabled ||
      ACTIVE_PHASES.includes(q.phase) ||
      (q.tasks || []).some((t) => ['running', 'confirming', 'recovering'].includes(t.state))
    )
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
  } else if (verb === 'retry') {
    return retryTask(ws, arg.trim());
  } else if (verb === 'state') {
    const [id, target] = arg.trim().split(/\s+/);
    return setTaskState(ws, id, target);
  } else if (verb === 'ack' || verb === 'continue') {
    return acknowledge(ws);
  } else {
    if (!q) throw Error(help);
    control(q, verb, arg);
  }
  q.root = ws.path;
  write(file, q);
  return status(q);
}

// ------------------------------ workspace snapshots & health ------------------------------

const SNAPSHOT_SKIP = new Set(['.git', 'node_modules', '.workbuddy', '.DS_Store', 'target']);

export function snapshotWorkspace(root, limit = 4000) {
  const files = {};
  let count = 0;
  let truncated = false;
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (SNAPSHOT_SKIP.has(ent.name) || ent.name.startsWith('.dsh-flow-queue-health-')) continue;
      const abs = path.join(dir, ent.name);
      const name = rel ? rel + '/' + ent.name : ent.name;
      try {
        if (ent.isSymbolicLink()) continue;
        if (ent.isDirectory()) walk(abs, name);
        else if (ent.isFile()) {
          if (count >= limit) {
            truncated = true;
            continue;
          }
          const st = fs.statSync(abs);
          files[name] = st.size + ':' + Math.floor(st.mtimeMs);
          count += 1;
        }
      } catch {}
    }
  };
  walk(root, '');
  if (truncated) files['.__flow_queue_truncated__'] = String(count);
  return files;
}

async function healthCheck(ctx, ws, signal, boundedFn) {
  let models = true;
  let writable = true;
  let scheduler = true;
  const messages = [];
  try {
    const mc = ctx.get?.('modelController');
    if (mc && typeof mc.catalog === 'function') {
      const cat = await boundedFn(signal, () => mc.catalog());
      const groups = Array.isArray(cat?.groups) ? cat.groups : [];
      const total = groups.reduce((n, g) => n + (Array.isArray(g.models) ? g.models.length : 0), 0);
      if (!total) {
        models = false;
        messages.push('可用模型目录为空');
      }
    } else {
      models = false;
      messages.push('模型目录服务不可用');
    }
  } catch (error) {
    models = false;
    messages.push('模型目录读取失败：' + String(error?.message ?? error).slice(0, 80));
  }
  try {
    fs.mkdirSync(ws.path, { recursive: true });
    const tmp = path.join(ws.path, '.dsh-flow-queue-health-' + process.pid + '-' + randomUUID());
    fs.writeFileSync(tmp, 'ok', { flag: 'wx', mode: 0o600 });
    fs.rmSync(tmp, { force: true });
  } catch (error) {
    writable = false;
    messages.push('工作区不可写：' + String(error?.message ?? error).slice(0, 80));
  }
  scheduler = Boolean(ctx.workspaceRegistry?.get?.(ws.id) && ctx.sessionController && ctx.agents) && !signal.aborted;
  if (!scheduler) messages.push('调度连接异常');
  return { ok: models && writable && scheduler, models, writable, scheduler, message: messages.join('；') };
}

// ------------------------------ plugin entry ------------------------------

export function apply(ctx, config = {}) {
  fs.mkdirSync(home, { mode: 0o700, recursive: true });
  ctx.effect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const external = config.external;
    const locks = new Set();
    const capabilities = {
      hostCancel: typeof ctx.sessionController?.cancel === 'function',
      hostState: typeof ctx.sessionController?.state === 'function',
      hostEvents:
        typeof ctx.sessionController?.events === 'function' || typeof ctx.sessionController?.page === 'function',
      perTurnToolRestriction: true,
      confirmationPromptOnlyFallback: true,
      persistentCompactionProtocol: false,
      billing: 'count-only',
    };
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
      input: { hint: 'status | add 编号 任务 | load JSON | start | pause | retry 编号 | ack | replace 编号' },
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
      const now = Date.now();
      const items = [];
      const workspaceList = ctx.workspaceRegistry.list();
      for (const ws of workspaceList) {
        const file = store(ws);
        let q = null;
        let readError = null;
        let updatedAt = null;
        let externalState = null;
        let budget = null;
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
              try {
                const limit = q.unattended?.dailyCloudLimit ?? UNATTENDED_DEFAULTS.dailyCloudLimit;
                const b = new CloudBudget(budgetStore(ws));
                budget = b.status(limit);
              } catch {}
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
          queue: isExternal ? null : publicQueue(q, false, now),
          external: externalState,
          isExternal,
          readError,
          updatedAt,
          waiting,
          budget,
        });
      }
      let heartbeat = null;
      try {
        heartbeat = read(path.join(home, 'host.json')).time || null;
      } catch {}
      return {
        ok: true,
        now,
        busy: locks.size > 0,
        heartbeat,
        capabilities,
        workspaces: items,
        archives: listArchives(workspaceList),
      };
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
    const unregisterArchive = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/archive',
      auth: 'required',
      handler: async (req, res, peer) => {
        if (peer?.principal.kind !== 'owner') return sendJson(res, 403, { ok: false, error: '仅限本机所有者查看归档' });
        if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: '仅支持 GET' }, { allow: 'GET' });
        try {
          const url = new URL(req.url || '/', 'http://flow-queue.invalid');
          const id = url.searchParams.get('id');
          if (!id) return sendJson(res, 400, { ok: false, error: '缺少归档编号' });
          sendJson(res, 200, { ok: true, archive: readArchive(id, ctx.workspaceRegistry.list()) });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 300) });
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
    const unregisterRetry = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/retry',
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
          if (!payload || typeof payload.workspaceId !== 'string' || !Array.isArray(payload.ids))
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, ids, modelSelection?}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
          const text = retryTasks(ws, payload.ids, { modelSelection: payload.modelSelection });
          sendJson(res, 200, { ok: true, text });
        } catch (e) {
          const status = Number.isInteger(e?.statusCode) ? e.statusCode : 200;
          sendJson(res, status, { ok: false, error: String(e?.message ?? e).slice(0, 1000) });
        }
      },
    });
    const unregisterTaskState = ctx.webServer.register({
      kind: 'exact',
      path: API_BASE + '/task-state',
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
            typeof payload.id !== 'string' ||
            typeof payload.state !== 'string'
          )
            return sendJson(res, 400, { ok: false, error: '请求格式应为 {workspaceId, id, state}' });
          const ws = ctx.workspaceRegistry.get(payload.workspaceId);
          if (!ws) return sendJson(res, 200, { ok: false, error: '找不到该工作区' });
          if (ws.id === external?.workspaceId || ws.path === external?.root) throw Error('该工作区由外部调度器管理');
          if (locks.has(ws.path)) throw Error('调度状态更新中，请稍后重试');
          sendJson(res, 200, { ok: true, text: setTaskState(ws, payload.id, payload.state) });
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

    async function apiFor(ws, q) {
      const cloud = new CloudBudget(budgetStore(ws));
      return {
        busy: () => active(ws),
        evidence: (r) => evidenceAt(ws.path, r),
        create: (id) => bounded(signal, (s) => create(ctx, ws, id, s)),
        offset: async (sid) => {
          const agent = ctx.agents.get(sid);
          if (agent) return agent.session.seq;
          return bounded(signal, async (s) => (await readSession(ctx, sid, 0, s)).seq);
        },
        send: (sid, id, t, prompt, checkpoint) => {
          const permission = q.settings?.permission || (config.readOnly ? 'read-only' : 'danger-full-access');
          return bounded(signal, (s) =>
            send(
              ctx,
              sid,
              id,
              '[' + t.id + '] ' + (t.title || t.id),
              prompt,
              s,
              q.settings?.model ?? null,
              permission,
              checkpoint,
            ),
          );
        },
        resume: (sid, id, t, prompt, checkpoint) => bounded(signal, (s) => resume(ctx, sid, id, prompt, s, checkpoint)),
        read: (sid, from) => bounded(signal, (s) => readSession(ctx, sid, from, s)),
        state: (sid) => bounded(signal, (s) => readState(ctx, sid, s)),
        cancel: (sid) => bounded(signal, (s) => cancel(ctx, sid, s)),
        restrictTools: (sid) => restrictTools(ctx, sid),
        actualModel: (sid) => currentModel(ctx, sid),
        snapshot: () => snapshotWorkspace(ws.path),
        defaultPermission: () => (config.readOnly ? 'read-only' : 'danger-full-access'),
        defaultModel: () => config.modelSelection || null,
        modelAvailable: async (selection) => {
          if (!selection) return true;
          try {
            const mc = ctx.get?.('modelController');
            if (mc && typeof mc.catalog === 'function') {
              const cat = await bounded(signal, () => mc.catalog());
              if (cat && Array.isArray(cat.groups)) {
                return cat.groups.some(
                  (g) => g.id === selection.provider && (g.models || []).some((m) => m.id === selection.model),
                );
              }
            }
          } catch {}
          try {
            const llm = ctx.get?.('llm');
            if (llm && typeof llm.resolveCallConfig === 'function') {
              await bounded(signal, () => llm.resolveCallConfig(selection));
              return true;
            }
          } catch {
            return false;
          }
          return true;
        },
        cloud: {
          status: (limit) => cloud.status(limit),
          reserve: (args) => cloud.reserve(args),
          charge: (id) => cloud.charge(id),
          release: (id) => cloud.release(id),
        },
        health: () => healthCheck(ctx, ws, signal, bounded),
      };
    }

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
          const { block } = await import('./recovery.js');
          block(q, '旧版队列格式不完整，无法自动迁移。请核对工作区后归档或修复队列文件。');
          save();
        }
        return;
      }
      const api = await apiFor(ws, q);
      try {
        await step(q, api, save);
      } catch (e) {
        if (signal.aborted) return;
        report(e);
        try {
          await handleHostError(q, e, api, save, Date.now());
          save();
        } catch {}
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
      resetConfirmMasks();
      unregister();
      unregisterState();
      unregisterArchive();
      unregisterTask();
      unregisterEdit();
      unregisterQueueModel();
      unregisterRemove();
      unregisterRetry();
      unregisterTaskState();
      unregisterCatalog();
      unregisterCommand();
    };
  });
}
