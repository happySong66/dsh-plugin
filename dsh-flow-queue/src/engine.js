import { policy, record, sanitize, normalizeErrorKey, recover as recoverLegacy, dueAutoRecovery } from './recovery.js';
import {
  confirmationPolicy,
  unattendedPolicy,
  normalizeModelSelection,
  modelIsRemote,
  taskModelConflict,
} from './config.js';
import {
  recoveryPrompt,
  takeoverPrompt,
  confirmationPrompt,
  questionFromText,
  excerpt,
  protocol,
  userInput,
} from './handover.js';
import { randomUUID, createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export { block, control } from './recovery.js';

const FORMAT_VERSION = 2;
const MARKER_RE = /^FLOW_(DONE|INCOMPLETE|NEEDS_INPUT|FAILED) ([A-Za-z0-9_-]{1,48})$/;
const STATUS_OF = { DONE: 'done', INCOMPLETE: 'incomplete', NEEDS_INPUT: 'needs_input', FAILED: 'failed' };
const ACTIVE_TASK_STATES = ['running', 'confirming', 'recovering'];
const ID_RE = /^[A-Za-z0-9_-]{1,48}$/;

function nowOf(api) {
  return typeof api?.now === 'function' ? api.now() : Date.now();
}

function safeMessage(error) {
  return String(error?.message ?? error ?? '未知错误');
}

function clip(text, max = 350) {
  const value = sanitize(text);
  return value.length <= max ? value : value.slice(0, Math.max(0, max - 3)) + '...';
}

export function settingsOf(q) {
  return {
    retry: policy(q?.retry ?? {}),
    confirmation: q?.confirmation === undefined ? confirmationPolicy() : confirmationPolicy(q.confirmation),
    unattended: q?.unattended === undefined ? unattendedPolicy() : unattendedPolicy(q.unattended),
  };
}

// ------------------------------ plan validation ------------------------------

export function validate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('任务计划必须是对象');
  if (!Array.isArray(input.tasks) || !input.tasks.length || input.tasks.length > 500)
    throw Error('任务数应为 1 到 500');
  if (input.retry !== undefined || input.confirmation !== undefined || input.unattended !== undefined)
    throw Error('请移除计划中的队列设置字段，导入后在「队列设置」中调整自动重试、补询与无人值守');
  if (input.workflow || input.submit) throw Error('仅支持通用任务计划，请移除旧版专用工作流字段');
  if (input.allowCloud !== undefined) throw Error('导入计划不能授予云端权限，请在队列设置中配置');
  const ids = new Set();
  const tasks = input.tasks.map((task) => {
    if (!task || typeof task !== 'object' || Array.isArray(task)) throw Error('任务格式无效');
    const { id, title, prompt, evidence, modelSelection, permission, dependsOn, allowCloud, taskMinutes, noAutoRetry } =
      task;
    if (!ID_RE.test(id || '') || typeof id !== 'string' || ids.has(id)) throw Error('编号无效或重复');
    ids.add(id);
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 12000)
      throw Error('任务说明不能为空或超过 12000 字符');
    if (
      evidence !== undefined &&
      (typeof evidence !== 'string' ||
        !evidence ||
        path.isAbsolute(evidence) ||
        /(^|[/\\])\.\.([/\\]|$)|[:\\]/.test(evidence))
    )
      throw Error('验收文件必须是工作区相对路径');
    const out = {
      id,
      title: String(title || prompt)
        .split('\n')[0]
        .slice(0, 70),
      prompt,
      evidence,
    };
    if (modelSelection !== undefined) out.modelSelection = normalizeModelSelection(modelSelection, '模型选择无效');
    if (permission !== undefined) {
      if (typeof permission !== 'string' || !permission || permission.length > 80) throw Error('访问权限无效');
      out.permission = permission;
    }
    if (dependsOn !== undefined) {
      if (!Array.isArray(dependsOn)) throw Error('dependsOn 必须是任务编号数组');
      if (dependsOn.length > 500) throw Error('dependsOn 数量过多');
      const seen = new Set();
      const deps = [];
      for (const dep of dependsOn) {
        if (typeof dep !== 'string' || !ID_RE.test(dep)) throw Error('依赖编号无效：' + String(dep));
        if (dep === id) throw Error('任务不能依赖自身：' + id);
        if (seen.has(dep)) throw Error('依赖编号重复：' + id + ' → ' + dep);
        seen.add(dep);
        deps.push(dep);
      }
      if (deps.length) out.dependsOn = deps;
    }
    if (allowCloud !== undefined) {
      if (typeof allowCloud !== 'boolean') throw Error('allowCloud 必须是布尔值');
      out.allowCloud = allowCloud;
    }
    if (taskMinutes !== undefined) {
      if (!Number.isInteger(taskMinutes) || taskMinutes < 0 || taskMinutes > 10080)
        throw Error('taskMinutes 范围为 0–10080 的整数（0 表示不限制）');
      out.taskMinutes = taskMinutes;
    }
    if (noAutoRetry !== undefined) {
      if (typeof noAutoRetry !== 'boolean') throw Error('noAutoRetry 必须是布尔值');
      if (noAutoRetry) out.noAutoRetry = true;
    }
    return out;
  });
  // Dependency graph: unknown references, duplicates and cycles are rejected; forward references are allowed.
  const byId = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    for (const dep of task.dependsOn || []) {
      if (!byId.has(dep)) throw Error('未知依赖：' + task.id + ' → ' + dep);
    }
  }
  const color = new Map();
  const stack = [];
  const visit = (id) => {
    const state = color.get(id) || 0;
    if (state === 1) {
      const from = stack.indexOf(id);
      throw Error('任务依赖存在循环：' + [...stack.slice(from), id].join(' → '));
    }
    if (state === 2) return;
    color.set(id, 1);
    stack.push(id);
    for (const dep of byId.get(id).dependsOn || []) visit(dep);
    stack.pop();
    color.set(id, 2);
  };
  for (const task of tasks) visit(task.id);
  return { tasks, rules: String(input.rules || '').slice(0, 8000) };
}

// ------------------------------ prompts ------------------------------

export function message(plan, task, options = {}) {
  const unattended = Boolean(options.unattended);
  return [
    '只处理当前编号 ' + task.id + '。遵守项目规则，不创建后续会话、目标、定时任务或其他代理。默认不要提交或推送。',
    plan.rules,
    task.prompt,
    task.evidence ? '本次必须新建或更新验收文件 ' + task.evidence + '。' : '',
    unattended
      ? '当前为无人值守执行：可逆的技术细节请按项目现有架构自行判断处理；不要扩大任务范围，不要猜测业务决策。需要用户决定时，先写出具体问题，再以 FLOW_NEEDS_INPUT ' +
        task.id +
        ' 结束。'
      : '',
    task.dependsOn?.length ? '本项依赖已完成任务：' + task.dependsOn.join('、') + '。' : '',
    protocol(task.id),
  ]
    .filter(Boolean)
    .join('\n\n');
}

// ------------------------------ marker parsing ------------------------------

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function invalidMarker(reason, extra = {}) {
  return { status: null, reason, ...extra };
}

export function parseFlowMarker(text, id, options = {}) {
  const tolerance = options.formatTolerance !== false;
  if (typeof text !== 'string' || !text.trim()) return invalidMarker('empty');
  const raw = text.replace(/\r\n?/g, '\n').replace(/[ \t\n]+$/, '');
  const occ = [];
  const anyRe = /\bFLOW_(DONE|INCOMPLETE|NEEDS_INPUT|FAILED)\b[ \t]+([A-Za-z0-9_-]{1,48})/g;
  let m;
  while ((m = anyRe.exec(raw))) occ.push({ status: STATUS_OF[m[1]], id: m[2], index: m.index });
  const statesForTask = new Set(occ.filter((item) => item.id === id).map((item) => item.status));
  if (statesForTask.size > 1) return invalidMarker('conflict', { states: [...statesForTask], occurrences: occ });
  if (occ.some((item) => item.id !== id)) return invalidMarker('other_task_marker', { occurrences: occ });

  const lines = raw.split('\n');
  const last = lines[lines.length - 1];
  let candidate = last;
  let prefix = raw.slice(0, raw.length - last.length);
  let fenced = false;
  const close = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(last);
  if (close) {
    const fenceChar = close[1][0];
    const fenceLen = close[1].length;
    for (let i = lines.length - 2; i >= 0; i--) {
      const openRe = new RegExp(
        '^[ \\t]*' + (fenceChar === '`' ? '`' : '~') + '{' + fenceLen + ',}[ \\t]*[A-Za-z0-9_+-]*[ \\t]*$',
      );
      if (!openRe.test(lines[i])) continue;
      const inner = lines.slice(i + 1, lines.length - 1).filter((line) => line.trim() !== '');
      if (inner.length === 1 && !/^[ \t]*(`{3,}|~{3,})/.test(inner[0])) {
        candidate = inner[0];
        prefix = lines.slice(0, i).join('\n');
        fenced = true;
      }
      break;
    }
  }

  let line = candidate.trim();
  if (!line) return invalidMarker('empty');
  if (/^>/.test(line)) return invalidMarker('quote');
  if (/^([-*+]\s|\d+[.)]\s|#{1,6}\s)/.test(line)) return invalidMarker('extra_text');
  if (/^[`"“”'‘’「」『』《》<>]/.test(line) || /[`"“”'‘’「」『』《》<>]$/.test(line)) return invalidMarker('quote');

  let wrapped = false;
  let hadCheck = false;
  let changed = true;
  while (changed && tolerance) {
    changed = false;
    let mm = /^(\*\*|__)(.+)\1$/.exec(line);
    if (mm && !mm[2].includes(mm[1])) {
      line = mm[2].trim();
      wrapped = true;
      changed = true;
    }
    mm = /^✅\uFE0F?\s*(.+)$/.exec(line);
    if (mm && mm[1].trim()) {
      line = mm[1].trim();
      hadCheck = true;
      changed = true;
    }
  }

  const strict = MARKER_RE.exec(line);
  if (!strict) {
    // Diagnose common rejection shapes; none of them may pass.
    const near = /^FLOW_(DONE|INCOMPLETE|NEEDS_INPUT|FAILED)[ \t]+([A-Za-z0-9_-]{1,48})$/.exec(line);
    if (near) {
      return invalidMarker(near[2].toLowerCase() === id.toLowerCase() ? 'wrong_case' : 'wrong_id', {
        foundId: near[2],
      });
    }
    const markerInLine = /\bFLOW_(DONE|INCOMPLETE|NEEDS_INPUT|FAILED)\b[ \t]+\S+/.exec(line);
    if (markerInLine) {
      if (/(示例|例如|比如|举例|格式)/.test(line)) return invalidMarker('example');
      if (/(不是|并非|不要|不能|不应|不得|禁止|不写|不输出|未完成|没有完成|无法完成|不算|不能算)/.test(line))
        return invalidMarker('negation');
      if (markerInLine.index > 0) return invalidMarker('extra_text');
      return invalidMarker('trailing');
    }
    if (/(示例|例如|比如)/.test(line)) return invalidMarker('example');
    return invalidMarker('missing');
  }
  const status = STATUS_OF[strict[1]];
  const foundId = strict[2];
  if (foundId !== id)
    return invalidMarker(foundId.toLowerCase() === id.toLowerCase() ? 'wrong_case' : 'wrong_id', { foundId });
  if (hadCheck && status !== 'done') return invalidMarker('check_on_non_done');
  if (!tolerance && (wrapped || hadCheck || fenced)) return invalidMarker('format_not_allowed');

  // Reject quoted/examples/negation that merely cite the marker on the line right before it.
  const prefixLines = prefix.replace(/[ \t\n]+$/, '').split('\n');
  const prev = (prefixLines[prefixLines.length - 1] || '').trim();
  if (prev) {
    if (
      /(示例|例如|比如|举例|示例格式|输出示例|应该输出|应当输出|应输出|正确格式|格式应为|格式如下)[：:。.\s]*$/.test(
        prev,
      )
    )
      return invalidMarker('example');
    if (
      /(未完成|没有完成|尚未完成|无法完成|失败|不通过|不能|不要|不应|不得|不是|并非|禁止)[^。！？!?]{0,40}[：:]\s*$/.test(
        prev,
      )
    )
      return invalidMarker('negation');
    if (/^(未完成|没有完成|尚未完成|没有通过|未通过|失败|不通过|阻塞)[。.!！]?$/.test(prev))
      return invalidMarker('negation');
  }
  return {
    status,
    id: foundId,
    format: hadCheck ? 'check' : wrapped ? 'bold' : fenced ? 'fence' : 'strict',
    line,
  };
}

// ------------------------------ turn evaluation ------------------------------

function normalizeModel(selection) {
  if (!selection || typeof selection !== 'object') return null;
  if (typeof selection.provider !== 'string' || !selection.provider) return null;
  if (typeof selection.model !== 'string' || !selection.model) return null;
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort ? { reasoningEffort: selection.reasoningEffort } : {}),
  };
}

export function extractActualModel(events) {
  for (let i = (events?.length ?? 0) - 1; i >= 0; i--) {
    const e = events[i];
    if (e.type === 'request/header') {
      const model = normalizeModel(e.data?.header?.config);
      if (model) return model;
    }
    if (e.type === 'model/selection') {
      const model = normalizeModel(e.data);
      if (model) return model;
    }
  }
  return null;
}

function scopeTurn(events, endIdx, turn) {
  let start = -1;
  for (let i = endIdx - 1; i >= 0; i--) {
    if (events[i].type === 'turn/start' && events[i].data?.turn === turn) {
      start = i;
      break;
    }
  }
  if (start < 0) {
    let prevEnd = -1;
    for (let i = endIdx - 1; i >= 0; i--) {
      if (events[i].type === 'turn/end') {
        prevEnd = i;
        break;
      }
    }
    start = prevEnd + 1;
  }
  return events
    .slice(start, endIdx + 1)
    .filter((e) => e.data?.turn === undefined || e.data?.turn === null || e.data?.turn === turn);
}

export function evaluateTurn(events, id, options = {}) {
  const tolerance = options.formatTolerance !== false;
  if (!Array.isArray(events) || !events.length) return { state: 'running' };
  const endIdx = events.findLastIndex((e) => e.type === 'turn/end');
  const startAfter = events.findLastIndex((e, i) => i > endIdx && e.type === 'turn/start');
  if (endIdx < 0) return { state: 'running' };
  if (startAfter >= 0) return { state: 'running' };
  const end = events[endIdx];
  const turn = end.data?.turn;
  if (options.minTurn !== undefined && !(turn > options.minTurn)) return { state: 'running' };
  const scopeEvents = scopeTurn(events, endIdx, turn);
  const tools = scopeEvents
    .filter((e) => e.type === 'tool/call')
    .map((e) => ({
      name: e.data?.name,
      callId: e.data?.callId,
      arguments: e.data?.arguments,
    }));
  const reason = end.data?.reason || {};
  if (reason.kind !== 'completed') return { state: 'ended', turn, reason, scopeEvents, tools, text: '' };
  let assistant = null;
  for (let i = endIdx - 1; i >= 0; i--) {
    const e = events[i];
    if (
      e.type === 'assistant/message' &&
      (e.data?.turn === turn || e.data?.turn === undefined) &&
      !e.data?.interrupted
    ) {
      assistant = e;
      break;
    }
  }
  if (!assistant) return { state: 'empty', turn, reason, scopeEvents, tools, text: '' };
  const text = (assistant.data?.message?.content || [])
    .filter((block) => block?.type === 'text')
    .map((block) => block.text || '')
    .join('');
  if (!text.trim()) return { state: 'empty', turn, reason, scopeEvents, tools, text: '' };
  const parsed = parseFlowMarker(text, id, { formatTolerance: tolerance });
  return { state: 'completed', turn, reason, scopeEvents, tools, text, parsed };
}

// Legacy helper kept for callers that map evaluateTurn to a compact status string.
export function outcome(events, id, options = {}) {
  const res = evaluateTurn(events, id, options);
  if (res.state === 'running') return 'running';
  if (res.state === 'ended') {
    const reason = res.reason;
    if (reason?.kind === 'blocked' || (reason?.kind === 'aborted' && ['user', 'hook'].includes(reason.reason?.kind)))
      throw Object.assign(Error('会话被用户或策略中止，请人工核实'), { ended: true, terminal: true });
    return ['会话中止或截断', reason?.kind, reason?.error?.code, reason?.error?.message].filter(Boolean).join(' · ');
  }
  if (res.state === 'empty') return '缺少本轮回复';
  if (res.parsed.status) return res.parsed.status;
  return res.parsed.reason === 'conflict' ? '状态标记冲突' : '未收到本项完成标记';
}

export function evidenceAt(root, relative) {
  if (!relative) return null;
  const file = path.resolve(root, relative);
  if (!fs.existsSync(file)) return null;
  const resolved = fs.realpathSync(file);
  if (!resolved.startsWith(fs.realpathSync(root) + path.sep)) throw Error('验收文件越过工作区边界');
  const s = fs.statSync(resolved);
  if (!s.isFile() || !s.size) return null;
  return [s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':');
}

export function diffSnapshots(before, after) {
  if (!before || !after) return [];
  const out = [];
  for (const [file, value] of Object.entries(after)) {
    if (!(file in before)) out.push({ path: file, status: 'added' });
    else if (before[file] !== value) out.push({ path: file, status: 'modified' });
  }
  for (const file of Object.keys(before)) if (!(file in after)) out.push({ path: file, status: 'deleted' });
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

export function initial(plan) {
  const p = validate(plan);
  return {
    formatVersion: FORMAT_VERSION,
    ...p,
    tasks: p.tasks.map((task) => ({ ...task, state: 'pending', generation: 0 })),
    cursor: 0,
    enabled: false,
    phase: 'ready',
    history: [],
    retry: policy(),
    confirmation: confirmationPolicy(),
    unattended: unattendedPolicy(),
  };
}

// Insertions can put unfinished tasks before the active session. Completion belongs to the task ID / state.
export function completedIds(q) {
  const set = new Set();
  for (const item of q.history || []) set.add(item.id);
  for (const task of q.tasks || []) if (task.state === 'done') set.add(task.id);
  const hasStates = (q.tasks || []).some((task) => typeof task.state === 'string');
  if (!hasStates && !q.history?.length) {
    for (let i = 0; i < Math.min(q.cursor || 0, q.tasks?.length ?? 0); i++) set.add(q.tasks[i].id);
  }
  return set;
}

export function selectNext(q) {
  const completed = completedIds(q);
  for (const task of q.tasks) {
    if (completed.has(task.id)) {
      task.state = 'done';
      continue;
    }
    if (ACTIVE_TASK_STATES.includes(task.state) || task.state === 'deferred') continue;
    task.state = (task.dependsOn || []).every((id) => completed.has(id)) ? 'pending' : 'waiting_dependency';
  }
  const runnable = q.tasks.findIndex(
    (task) =>
      !completed.has(task.id) &&
      ['pending', 'recovering'].includes(task.state) &&
      (task.dependsOn || []).every((id) => completed.has(id)),
  );
  if (runnable >= 0) {
    q.cursor = runnable;
    q.phase = 'ready';
    return runnable;
  }
  const unfinished = q.tasks.filter((task) => !completed.has(task.id));
  if (!unfinished.length) {
    q.cursor = q.tasks.length;
    q.phase = 'done';
    q.enabled = false;
    return -1;
  }
  q.cursor = q.tasks.findIndex((task) => !completed.has(task.id));
  q.phase = 'halted';
  q.enabled = false;
  return -1;
}

const ACTIVE_KEYS = [
  'session',
  'request',
  'before',
  'error',
  'recovery',
  'dispatch',
  'context',
  'sent',
  'settings',
  'submit',
  'autoRetry',
  'confirm',
  'stopRequest',
  'waiting',
  'backoff',
  'actualModel',
  'remoteReservation',
  'pendingPrompt',
];

export function clearTask(q) {
  for (const key of [...ACTIVE_KEYS, 'previousSession']) delete q[key];
}

function clearActive(q, { keepEvidence = false, keepPreviousSession = false } = {}) {
  for (const key of ACTIVE_KEYS) delete q[key];
  if (!keepEvidence) delete q.before;
  if (!keepPreviousSession) delete q.previousSession;
}

// ------------------------------ runtime helpers ------------------------------

function modelLabel(selection) {
  if (!selection) return 'DSH 默认模型';
  return (
    selection.provider + ' / ' + selection.model + (selection.reasoningEffort ? ' · ' + selection.reasoningEffort : '')
  );
}

function resolvePrimaryModel(q, task, api) {
  if (task.modelSelection) return task.modelSelection;
  if (q.modelSelection) return q.modelSelection;
  const fallback = api.defaultModel?.();
  return normalizeModel(fallback);
}

function buildPlan(q, task, api, s, now) {
  if (!s.unattended.enabled) return { mode: 'legacy', confirmation: s.confirmation, createdAt: now };
  const stages = [
    {
      kind: 'primary',
      label: '主模型',
      modelSelection: resolvePrimaryModel(q, task, api),
      remote: false,
      attempts: s.unattended.primary.attempts,
      minutes: s.unattended.primary.minutes,
    },
  ];
  if (s.unattended.onFailure === 'fallback_then_defer') {
    s.unattended.fallbacks.forEach((fb, index) => {
      stages.push({
        kind: 'fallback',
        label: '备用模型 ' + (index + 1),
        modelSelection: fb.modelSelection,
        remote: fb.remote !== false,
        attempts: fb.attempts,
        minutes: fb.minutes,
      });
    });
  }
  return {
    mode: 'unattended',
    stages,
    onFailure: s.unattended.onFailure,
    taskMinutes: task.taskMinutes ?? s.unattended.taskMinutes,
    sessionMinutes: s.unattended.sessionMinutes,
    inputMinutes: s.unattended.inputMinutes,
    sameErrorLimit: s.unattended.sameErrorLimit,
    confirmation: s.confirmation,
    createdAt: now,
  };
}

export function isRemoteStage(task) {
  const idx = task.plan?.stages ? (task.stageIndex ?? 0) : null;
  if (idx === null || idx < 0) return false;
  return task.plan.stages[idx]?.remote === true;
}

function stageInfo(task) {
  const stages = task.plan?.stages || [];
  if (!stages.length) return { stage: null, index: 0 };
  const index = Math.min(Math.max(0, task.stageIndex ?? 0), stages.length - 1);
  return { stage: stages[index], index };
}

function stageState(task) {
  if (!task.stageState || typeof task.stageState !== 'object') {
    task.stageState = { attemptsUsed: 0, startedAt: null, sameError: null, sessionStartedAt: null };
  }
  return task.stageState;
}

function envPolicy(plan, s) {
  return {
    confirmation: plan?.confirmation || s.confirmation,
    inputMinutes: plan?.inputMinutes ?? s.unattended.inputMinutes,
    idleMs: s.retry.idleTimeoutMinutes * 60000,
  };
}

function liveRemoteAllowed(q, task, s) {
  return (
    s.unattended.enabled === true &&
    s.unattended.allowCloud === true &&
    task.allowCloud !== false &&
    s.unattended.dailyCloudLimit > 0
  );
}

function extractChecks(task) {
  return (task.checks || []).slice(-8);
}

function pushCheck(task, tool) {
  const name = tool?.name;
  if (!name) return;
  let args = '';
  try {
    const parsed = JSON.parse(tool.arguments || '{}');
    args =
      parsed.command ||
      parsed.cmd ||
      parsed.path ||
      parsed.file_path ||
      parsed.query ||
      parsed.description ||
      Object.values(parsed)
        .filter((v) => typeof v === 'string')
        .slice(0, 2)
        .join(' ');
  } catch {
    args = tool.arguments || '';
  }
  const text = name + (args ? '：' + clip(args, 180) : '');
  task.checks ??= [];
  if (task.checks[task.checks.length - 1] !== text) task.checks.push(text);
  task.checks = task.checks.slice(-12);
}

const confirmMasks = new Map();

function acquireMask(api, sessionId) {
  if (!sessionId) return 'prompt-only';
  const existing = confirmMasks.get(sessionId);
  if (existing) return existing.mode;
  let handle = null;
  try {
    handle = api.restrictTools ? api.restrictTools(sessionId) : null;
  } catch {
    handle = null;
  }
  const mode = handle?.mode === 'enforced' ? 'enforced' : 'prompt-only';
  confirmMasks.set(sessionId, {
    mode,
    release: typeof handle?.release === 'function' ? handle.release : null,
  });
  return mode;
}

function releaseMask(api, sessionId) {
  if (!sessionId) return;
  const entry = confirmMasks.get(sessionId);
  confirmMasks.delete(sessionId);
  try {
    entry?.release?.();
  } catch {}
  try {
    api?.releaseTools?.(sessionId);
  } catch {}
}

export function resetConfirmMasks() {
  for (const [, entry] of confirmMasks) {
    try {
      entry.release?.();
    } catch {}
  }
  confirmMasks.clear();
}

async function readActualModel(api, sessionId) {
  if (!sessionId || typeof api.actualModel !== 'function') return null;
  try {
    return normalizeModel(await api.actualModel(sessionId));
  } catch {
    return null;
  }
}

async function modelAvailable(stage, api, task) {
  if (!stage?.modelSelection) return true;
  if (typeof api.modelAvailable !== 'function') return true;
  try {
    const result = await api.modelAvailable(stage.modelSelection, { task, stage });
    return result !== false;
  } catch {
    return true; // cannot verify: let the dispatch surface the real error
  }
}

function logFailure(q, task, failure, now) {
  const category = failure.category || 'failure';
  const message = failure.message || category;
  if (category === 'needs_input' || category === 'input_timeout') {
    record(
      q,
      (category === 'needs_input' ? '需要用户决定，挂起任务：' : '等待用户输入超时，挂起任务：') + message,
      now,
      {
        kind: 'suspend',
        reason: message,
      },
    );
    return;
  }
  if (category === 'manual_abort') {
    record(q, '人工中止：' + message, now, { kind: 'manual_abort', reason: message });
    return;
  }
  if (category.startsWith('confirm')) {
    record(q, '补询失败：' + message, now, { kind: 'confirm', reason: message });
    return;
  }
  if (
    ['evidence_missing', 'evidence_unchanged', 'incomplete', 'failed', 'invalid', 'empty', 'conflict'].includes(
      category,
    )
  ) {
    record(q, '本轮验收未通过：' + message, now, { kind: 'acceptance', reason: message });
    return;
  }
  record(q, '执行失败：' + message, now, { kind: 'retry', reason: message });
}

// ------------------------------ cloud reservations ------------------------------

async function chargeReservation(q, task, api, save, now) {
  const res = task.reservation;
  if (!res || res.state !== 'reserved') return;
  try {
    api.cloud?.charge?.(res.id);
  } catch {}
  res.state = 'charged';
  res.chargedAt = now;
  delete q.remoteReservation;
  save();
}

async function releaseReservation(q, task, api, save, now) {
  const res = task.reservation;
  if (!res || res.state !== 'reserved') return;
  try {
    api.cloud?.release?.(res.id);
  } catch {}
  res.state = 'released';
  res.releasedAt = now;
  delete q.remoteReservation;
  save();
}

// ------------------------------ health ------------------------------

async function checkHealth(api) {
  try {
    if (typeof api.health !== 'function') return { ok: true };
    const result = await api.health();
    if (result === true || result === undefined) return { ok: true };
    if (result && typeof result === 'object') return result;
    return { ok: Boolean(result) };
  } catch (error) {
    return { ok: false, message: safeMessage(error) };
  }
}

function healthMessage(result) {
  if (result?.message) return result.message;
  const parts = [];
  if (result?.models === false) parts.push('可用模型检查失败');
  if (result?.writable === false) parts.push('工作区不可写');
  if (result?.scheduler === false) parts.push('调度连接异常');
  return parts.join('；') || '全局依赖不可用';
}

function probeDelaySeconds(api, q, index = 0) {
  if (Number.isFinite(api.probeDelaySeconds)) return Math.max(1, api.probeDelaySeconds);
  const delays = policy(q.retry).delaysSeconds;
  return Math.max(1, delays[Math.min(index, delays.length - 1)] || 10);
}

async function noteFinalFailureAndHealth(q, task, api, save, now, s) {
  const h = (q.health ??= { consecutiveFailures: 0, failedIds: [] });
  h.failedIds ??= [];
  if (!h.failedIds.includes(task.id)) h.failedIds.push(task.id);
  h.consecutiveFailures = h.failedIds.length;
  const limit = s.unattended.consecutiveFailures;
  if (h.consecutiveFailures < limit) return true;
  const result = await checkHealth(api);
  if (result.ok) {
    q.health = { consecutiveFailures: 0, failedIds: [], lastCheckAt: now, lastResult: { ok: true } };
    record(q, '健康检查通过，继续调度', now, { kind: 'health' });
    save();
    return true;
  }
  const message = healthMessage(result);
  const delay = probeDelaySeconds(api, q, 0);
  q.health = { consecutiveFailures: 0, failedIds: [], lastCheckAt: now, lastResult: { ...result, message } };
  safePause(
    q,
    {
      kind: 'system',
      code: 'health',
      message: '健康检查失败：' + message + '。已暂停调度并退避探测，不会使用真实开发任务或付费请求做探测。',
      at: now,
      nextProbeAt: now + delay * 1000,
      probeIndex: 0,
      entry: 'probe',
      checks: { ...result, message },
    },
    now,
  );
  record(q, '健康检查失败，进入系统暂停并退避探测：' + message, now, { kind: 'safe_pause', reason: message });
  save();
  return false;
}

// ------------------------------ task completion / suspension ------------------------------

function safePause(q, info, now) {
  q.phase = 'blocked';
  q.enabled = false;
  q.pausedBy = 'system';
  q.pause = {
    kind: info.kind || 'safety',
    code: info.code || 'safety',
    message: info.message || '',
    at: now,
    taskId: info.taskId ?? null,
    files: info.files || [],
    entry: info.entry || 'ack',
    ...(info.nextProbeAt !== undefined ? { nextProbeAt: info.nextProbeAt } : {}),
    ...(info.probeIndex !== undefined ? { probeIndex: info.probeIndex } : {}),
    ...(info.checks !== undefined ? { checks: info.checks } : {}),
  };
  q.error = sanitize(info.message || '安全暂停').slice(0, 2000);
}

async function checkEvidence(task, api) {
  if (!task.evidence) return { ok: true };
  let current;
  try {
    current = api.evidence(task.evidence);
  } catch (error) {
    return {
      ok: false,
      failure: {
        category: 'policy',
        scope: 'global',
        message: safeMessage(error),
        check: '验收文件',
        classification: 'policy',
      },
    };
  }
  if (!current)
    return {
      ok: false,
      failure: { category: 'evidence_missing', message: '验收文件缺失：' + task.evidence, check: '验收文件' },
    };
  if (current === task.evidenceBefore)
    return {
      ok: false,
      failure: { category: 'evidence_unchanged', message: '验收文件没有变化：' + task.evidence, check: '验收文件' },
    };
  return { ok: true };
}

function taskElapsed(task, now) {
  if (task.firstStartedAt === undefined) return task.elapsedMs || 0;
  return (task.elapsedMs || 0) + Math.max(0, now - task.firstStartedAt);
}

function freezeElapsed(task, now) {
  const total = taskElapsed(task, now);
  task.elapsedMs = total;
  delete task.firstStartedAt;
  return total;
}

async function completeTask(q, task, api, save, now, extra = {}) {
  if (task.state === 'done' || (q.history || []).some((item) => item.id === task.id)) return false;
  const stage = stageInfo(task).stage;
  const session = q.session || null;
  const totalElapsed = taskElapsed(task, now);
  record(q, extra.action || '验收通过', now, {
    kind: 'acceptance',
    model: modelLabel(q.actualModel || task.actualModel || stage?.modelSelection),
    ...(extra.reason ? { reason: extra.reason } : {}),
  });
  task.state = 'done';
  delete task.suspend;
  const log = (task.log || []).slice(-80);
  const entry = {
    id: task.id,
    session,
    finished: now,
    log,
    generation: task.generation || 0,
    model: task.actualModel || q.actualModel || stage?.modelSelection || null,
    remote: isRemoteStage(task),
    durationMs: totalElapsed,
    takeovers: task.takeovers || 0,
  };
  task.elapsedMs = entry.durationMs;
  delete task.firstStartedAt;
  delete task.baselineFiles;
  delete task.baselineAt;
  delete task.scene;
  q.history ??= [];
  q.history.push(entry);
  q.health = { consecutiveFailures: 0, failedIds: [], lastCheckAt: q.health?.lastCheckAt, lastResult: { ok: true } };
  clearTask(q);
  delete q.pause;
  delete q.residue;
  delete q.pausedBy;
  q.phase = 'ready';
  selectNext(q);
  save();
  return true;
}

async function suspendTask(q, task, api, save, suspend, now) {
  releaseMask(api, q.session || suspend.session);
  task.state = 'deferred';
  freezeElapsed(task, now);
  task.suspend = {
    reason: suspend.reason,
    ...(suspend.classification ? { classification: suspend.classification } : {}),
    message: suspend.message || '',
    error: suspend.error || suspend.message || '',
    ...(suspend.question ? { question: suspend.question } : {}),
    at: now,
    session: suspend.session || q.session || null,
    generation: task.generation || 0,
    files: suspend.files || [],
  };
  delete q.confirm;
  delete q.stopRequest;
  delete q.waiting;
  delete q.error;
  clearActive(q, { keepEvidence: false });
  q.phase = 'ready';
  selectNext(q);
  save();
}

// ------------------------------ failure routing ------------------------------

async function finalizeFailure(q, task, api, save, plan, failure, now, s, opts = {}) {
  const message = sanitize(failure.message || '任务失败');
  const files = (task.scene?.changes || []).map((c) => c.path);
  const policyKind = plan.onFailure || 'fallback_then_defer';
  if (policyKind === 'stop') {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: opts.reason || failure.category || 'failed',
      message,
      error: message,
      ...(failure.question ? { question: failure.question } : {}),
      at: now,
      session: q.session || task.suspend?.session || null,
      generation: task.generation || 0,
      files,
    };
    record(q, '任务最终失败，队列已按停止策略停止：' + message, now, { kind: 'safe_pause', reason: message });
    const savedError = message + '\n失败策略为停止队列，后续任务未执行。手动重试当前编号或处理后可继续。';
    q.phase = 'blocked';
    q.enabled = false;
    q.error = savedError;
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    delete q.pausedBy;
    delete q.pause;
    clearActive(q, { keepEvidence: false });
    q.phase = 'blocked';
    q.enabled = false;
    q.error = savedError;
    save();
    return;
  }
  task.state = 'deferred';
  freezeElapsed(task, now);
  task.suspend = {
    reason: opts.reason || failure.category || 'failed',
    message,
    error: message,
    ...(failure.question ? { question: failure.question } : {}),
    ...(failure.classification ? { classification: failure.classification } : {}),
    at: now,
    session: q.session || task.suspend?.session || null,
    generation: task.generation || 0,
    files,
  };
  record(q, '任务已挂起：' + message, now, { kind: 'suspend', reason: message });
  delete q.confirm;
  delete q.stopRequest;
  delete q.waiting;
  delete q.error;
  clearActive(q, { keepEvidence: false });
  q.phase = 'ready';
  selectNext(q);
  save();
  if (opts.countHealth !== false) await noteFinalFailureAndHealth(q, task, api, save, now, s);
}

async function handleFailure(q, task, api, save, failure, now) {
  const s = settingsOf(q);
  const plan = task.plan || buildPlan(q, task, api, s, now);
  task.plan = plan;
  const session = q.session || task.suspend?.session || q.previousSession || null;
  releaseMask(api, q.session || q.confirm?.session);

  // Workspace change inventory (never modifies user files).
  let changes = [];
  if (task.baselineFiles && typeof api.snapshot === 'function') {
    try {
      const current = await api.snapshot();
      if (current) changes = diffSnapshots(task.baselineFiles, current);
    } catch {}
  }
  const question = failure.question ?? null;
  task.scene = {
    baselineAt: task.baselineAt || null,
    changes,
    session,
    lastQuestion: question,
    sideEffects: { workspaceFiles: changes.map((c) => c.path), external: '外部系统副作用无法自动核验' },
    error: clip(failure.message || '', 1000),
    at: now,
    generation: task.generation || 0,
  };

  const category = failure.category || 'invalid';
  logFailure(q, task, failure, now);

  if (category === 'needs_input' || category === 'input_timeout') {
    await suspendTask(
      q,
      task,
      api,
      save,
      {
        reason: category === 'needs_input' ? 'needs_input' : failure.suspendReason || 'waiting_input_timeout',
        classification: failure.classification || (category === 'needs_input' ? 'needs_input' : 'waiting_input'),
        question: question || failure.message || '需要用户决定',
        message: category === 'needs_input' ? '需要用户决定' : failure.message,
        files: changes.map((c) => c.path),
        session,
      },
      now,
    );
    return;
  }

  if (category === 'tool_anomaly') {
    const msg = failure.message + (changes.length ? '\n涉及文件：' + changes.map((c) => c.path).join(', ') : '');
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: 'confirmation_tool_anomaly',
      message: failure.message,
      error: failure.message,
      at: now,
      session,
      generation: task.generation || 0,
      files: changes.map((c) => c.path),
    };
    record(q, '安全暂停：' + msg, now, { kind: 'safe_pause', reason: failure.message });
    safePause(
      q,
      {
        kind: 'safety',
        code: 'confirmation_tool',
        message: msg,
        files: changes.map((c) => c.path),
        taskId: task.id,
        entry: 'ack',
      },
      now,
    );
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    clearActive(q, { keepEvidence: false });
    save();
    return;
  }

  if (category === 'policy' || (category === 'blocked' && failure.scope !== 'item')) {
    const reasonText = failure.classification || (category === 'policy' ? 'policy' : 'blocked');
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: reasonText,
      classification: reasonText,
      message: failure.message,
      error: failure.message,
      ...(question ? { question } : {}),
      at: now,
      session,
      generation: task.generation || 0,
      files: changes.map((c) => c.path),
    };
    record(q, '安全暂停（保留原始分类 ' + reasonText + '）：' + failure.message, now, {
      kind: 'safe_pause',
      reason: failure.message,
    });
    safePause(
      q,
      {
        kind: 'safety',
        code: reasonText,
        message: failure.message + (failure.scope === 'unknown' ? '\n阻塞范围不明，未换模型绕过。' : ''),
        files: changes.map((c) => c.path),
        taskId: task.id,
        entry: 'ack',
      },
      now,
    );
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    clearActive(q, { keepEvidence: false });
    save();
    return;
  }

  if (category === 'approval' || category === 'hook') {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: category,
      classification: failure.classification || category,
      message: failure.message,
      error: failure.message,
      ...(question ? { question } : {}),
      at: now,
      session,
      generation: task.generation || 0,
      files: changes.map((c) => c.path),
    };
    record(q, '挂起当前任务（保留原始分类 ' + category + '，不换模型绕过）：' + failure.message, now, {
      kind: 'safe_pause',
      reason: failure.message,
    });
    if (changes.length) {
      q.residue = { taskId: task.id, files: changes.map((c) => c.path), at: now };
      safePause(
        q,
        {
          kind: 'safety',
          code: 'workspace_residue',
          message: failure.message + '\n工作区存在未处理修改：' + changes.map((c) => c.path).join(', '),
          files: changes.map((c) => c.path),
          taskId: task.id,
          entry: 'ack',
        },
        now,
      );
      delete q.confirm;
      delete q.stopRequest;
      delete q.waiting;
      clearActive(q, { keepEvidence: false });
      save();
      return;
    }
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    delete q.error;
    clearActive(q, { keepEvidence: false });
    q.phase = 'ready';
    selectNext(q);
    save();
    return;
  }

  // 超时是用户配置触发的计划内停止；不要把它当成“未知副作用残留”而安全暂停锁死。
  // 仍走正常的无人值守策略：还有尝试次数就自动重试，耗尽后按失败策略挂起并继续下一个独立任务。
  const timeoutCategories = ['session_timeout', 'stage_timeout', 'task_timeout', 'idle_timeout', 'confirm_timeout'];
  // Any remaining failure with workspace changes pauses before more writes (no automatic retry/takeover).
  if (changes.length && !timeoutCategories.includes(category)) {
    const files = changes.map((c) => c.path);
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: 'workspace_residue',
      category,
      message: failure.message,
      error: failure.message,
      ...(question ? { question } : {}),
      at: now,
      session,
      generation: task.generation || 0,
      files,
    };
    q.residue = { taskId: task.id, files, at: now };
    const msg =
      failure.message +
      '\n工作区存在未处理修改：' +
      files.join(', ') +
      '\n已安全暂停；确认处理这些文件后再继续独立任务，不得自动清理或覆盖用户修改。';
    record(q, '安全暂停（工作区仍有修改）：' + failure.message, now, { kind: 'safe_pause', reason: failure.message });
    safePause(
      q,
      { kind: 'safety', code: 'workspace_residue', message: msg, files, taskId: task.id, entry: 'ack' },
      now,
    );
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    clearActive(q, { keepEvidence: false });
    save();
    return;
  }

  if (
    category === 'unverified_stop' ||
    category === 'unverified_session' ||
    category === 'unverified_dispatch' ||
    category === 'workspace_busy'
  ) {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: category,
      message: failure.message,
      error: failure.message,
      at: now,
      session,
      generation: task.generation || 0,
      files: [],
    };
    record(q, '安全暂停：' + failure.message, now, { kind: 'safe_pause', reason: failure.message });
    safePause(
      q,
      {
        kind: 'safety',
        code: category,
        message: failure.message + '\n无法核实旧会话或在途提交状态，已安全暂停，请核实后手动重试或确认继续。',
        taskId: task.id,
        entry: 'ack',
      },
      now,
    );
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    clearActive(q, { keepEvidence: false });
    save();
    return;
  }

  if (category === 'manual_abort' && plan.mode !== 'legacy') {
    await suspendTask(
      q,
      task,
      api,
      save,
      {
        reason: 'user_aborted',
        classification: 'user_abort',
        message: failure.message,
        files: [],
        session,
      },
      now,
    );
    return;
  }

  if (plan.mode === 'legacy') {
    await handleLegacyFailure(q, task, api, save, failure, now);
    return;
  }
  await handleUnattendedFailure(q, task, api, save, plan, failure, now, s);
}

async function handleLegacyFailure(q, task, api, save, failure, now) {
  if (failure.category === 'manual_abort') {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: 'user_aborted',
      classification: 'user_abort',
      message: failure.message,
      error: failure.message,
      at: now,
      session: q.session || null,
      generation: task.generation || 0,
      files: [],
    };
    record(q, '人工中止，保留中止现场，不自动重做', now, { kind: 'manual_abort', reason: failure.message });
    q.phase = 'blocked';
    q.enabled = false;
    q.error = sanitize(failure.message).slice(0, 2000);
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    save();
    return;
  }
  if (task.noAutoRetry) {
    q.phase = 'blocked';
    q.enabled = false;
    q.error = sanitize(failure.message + '\n该任务已禁用自动重做。').slice(0, 2000);
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: 'no_auto_retry',
      message: failure.message,
      error: failure.message,
      at: now,
      session: q.session || null,
      generation: task.generation || 0,
      files: [],
    };
    record(q, '任务已禁用自动重做，队列停止：' + failure.message, now, { kind: 'safe_pause', reason: failure.message });
    delete q.confirm;
    delete q.stopRequest;
    delete q.waiting;
    save();
    return;
  }
  const error = Object.assign(Error(failure.message), { ended: true });
  if (failure.code) error.code = failure.code;
  if (failure.category === 'max_tokens') error.code = 'context_length_exceeded';
  if (failure.category === 'model_unavailable') error.code = 'model/unavailable';
  if (q.phase !== 'running' && q.phase !== 'recovering' && q.phase !== 'creating' && q.phase !== 'replacing')
    q.phase = 'running';
  delete q.confirm;
  delete q.stopRequest;
  delete q.waiting;
  recoverLegacy(q, error, now);
  if (q.phase === 'retry_wait') {
    task.state = 'recovering';
  } else {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: failure.category || 'recovery_exhausted',
      message: q.error || failure.message,
      error: q.error || failure.message,
      at: now,
      session: q.session || null,
      generation: task.generation || 0,
      files: [],
    };
  }
  save();
}

function normalizeStageError(failure) {
  return normalizeErrorKey({
    code: failure.code || failure.category || '',
    check: failure.check || '',
    message: failure.message || '',
  });
}

function recordStageError(task, failure, now = Date.now()) {
  const key = normalizeStageError(failure);
  const st = stageState(task);
  if (st.sameError?.key === key) st.sameError.count += 1;
  else st.sameError = { key, count: 1 };
  task.failureRecord ??= [];
  task.failureRecord.push({
    at: now,
    stage: task.stageIndex ?? 0,
    category: failure.category || 'failure',
    message: clip(failure.message || '', 280),
    key,
  });
  task.failureRecord = task.failureRecord.slice(-12);
  return st.sameError.count;
}

async function advanceStage(q, task, api, save, plan, failure, now, s, opts = {}) {
  const previousSession = q.session || null;
  if (!opts.skipCurrentLog) {
    const { stage } = stageInfo(task);
    record(q, '阶段结束（' + (failure.category || 'failure') + '）：' + (failure.message || ''), now, {
      kind: stage?.kind === 'fallback' ? 'switch' : 'retry',
      reason: failure.message,
      session: previousSession,
    });
  }
  const from = task.stageIndex ?? 0;
  let next = -1;
  for (let i = from + 1; i < plan.stages.length; i++) {
    const cand = plan.stages[i];
    if (!cand || cand.attempts <= 0) continue;
    if (cand.remote) {
      if (!liveRemoteAllowed(q, task, s)) {
        record(q, '跳过远程阶段 ' + cand.label + '（未授权云端或日限额为 0）', now, {
          kind: 'switch',
          model: modelLabel(cand.modelSelection),
          reason: 'cloud_unauthorized',
        });
        continue;
      }
      const status = api.cloud?.status ? api.cloud.status(s.unattended.dailyCloudLimit) : null;
      if (status && !status.allowed) {
        record(q, '跳过远程阶段 ' + cand.label + '（云端日限额已用尽）', now, {
          kind: 'switch',
          model: modelLabel(cand.modelSelection),
          reason: 'cloud_daily_limit',
        });
        continue;
      }
    }
    if (!(await modelAvailable(cand, api, task))) {
      record(q, '跳过阶段 ' + cand.label + '（模型不可用）', now, {
        kind: 'switch',
        model: modelLabel(cand.modelSelection),
        reason: 'model_unavailable',
      });
      continue;
    }
    next = i;
    break;
  }
  if (next < 0) {
    await finalizeFailure(q, task, api, save, plan, failure, now, s);
    return;
  }
  task.stageIndex = next;
  task.stageState = { attemptsUsed: 0, startedAt: now, sameError: null, sessionStartedAt: null };
  task.state = 'recovering';
  q.previousSession = q.session || q.previousSession;
  clearActive(q, { keepEvidence: true, keepPreviousSession: true });
  q.phase = 'ready';
  const nextStage = plan.stages[next];
  record(q, '切换到' + nextStage.label + '（' + modelLabel(nextStage.modelSelection) + '）', now, {
    kind: 'switch',
    model: modelLabel(nextStage.modelSelection),
    reason: failure.message,
    session: previousSession,
    takeovers: task.takeovers || 0,
  });
  save();
}

async function handleUnattendedFailure(q, task, api, save, plan, failure, now, s) {
  const { stage } = stageInfo(task);
  const st = stageState(task);
  const category = failure.category || 'invalid';
  if (failure.category !== 'task_timeout') recordStageError(task, failure, now);
  const sameLimit = st.sameError && st.sameError.count >= plan.sameErrorLimit;
  const attemptsExhausted = st.attemptsUsed >= (stage?.attempts ?? 0);
  const endEarly =
    failure.endStageEarly === true ||
    category === 'model_unavailable' ||
    category === 'stage_timeout' ||
    category === 'cloud_revoked' ||
    category === 'cloud_budget' ||
    category === 'cloud_unauthorized';
  const finalPolicy = failure.finalPolicy === true || category === 'task_timeout';

  if (finalPolicy) {
    record(q, '任务总时限到期，不再切模型或补询', now, { kind: 'safe_pause', reason: failure.message });
    await finalizeFailure(q, task, api, save, plan, failure, now, s);
    return;
  }
  if (task.noAutoRetry) {
    record(q, '单项禁用自动重做，停止重派', now, { kind: 'safe_pause', reason: failure.message });
    await finalizeFailure(
      q,
      task,
      api,
      save,
      plan,
      { ...failure, message: failure.message + '\n该任务已禁用自动重做。' },
      now,
      s,
      { reason: 'no_auto_retry' },
    );
    return;
  }
  const mustAdvance = endEarly || attemptsExhausted || Boolean(sameLimit);
  if (mustAdvance) {
    const reasonMsg = sameLimit
      ? failure.message + '\n连续相同错误达到上限（' + plan.sameErrorLimit + ' 次）'
      : attemptsExhausted
        ? failure.message + '\n当前阶段尝试次数已用尽'
        : failure.message;
    await advanceStage(q, task, api, save, plan, { ...failure, message: reasonMsg }, now, s);
    return;
  }
  // Remaining quota in the current stage.
  const previousSession = q.session || null;
  task.state = 'recovering';
  q.previousSession = q.session || q.previousSession;
  clearActive(q, { keepEvidence: true, keepPreviousSession: true });
  if (category === 'transient') {
    const attemptIndex = Math.max(0, st.attemptsUsed - 1);
    const delays = s.retry.delaysSeconds;
    const delay = delays[Math.min(attemptIndex, delays.length - 1)] * 1000;
    task.waitUntil = now + delay;
    q.phase = 'retry_wait';
    record(q, '临时错误，沿用退避等待后重试（' + Math.round(delay / 1000) + ' 秒）', now, {
      kind: 'retry',
      reason: failure.message,
      session: previousSession,
      attempts: st.attemptsUsed + '/' + stage.attempts,
      sameError: st.sameError?.count || 0,
    });
  } else {
    task.waitUntil = undefined;
    q.phase = 'ready';
    record(q, '新会话重试（第 ' + (st.attemptsUsed + 1) + '/' + stage.attempts + ' 次）', now, {
      kind: 'retry',
      reason: failure.message,
      session: previousSession,
      attempts: st.attemptsUsed + '/' + stage.attempts,
      sameError: st.sameError?.count || 0,
    });
  }
  save();
}

// ------------------------------ stop / timeout helpers ------------------------------

function detectWaiting(scopeEvents, host) {
  const pending = host?.pendingInput || [];
  const decided = new Set(scopeEvents.filter((e) => e.type === 'approval/decided').map((e) => e.data?.id));
  const openApproval = scopeEvents.filter((e) => e.type === 'approval/asked' && !decided.has(e.data?.id)).at(-1);
  const results = new Set();
  for (const e of scopeEvents) {
    if (e.type === 'tool/result') {
      const callId = e.data?.message?.toolCallId || e.data?.callId;
      if (callId) results.add(callId);
    }
  }
  const openAsk = scopeEvents
    .filter((e) => e.type === 'tool/call' && e.data?.name === 'ask_user_question' && !results.has(e.data?.callId))
    .at(-1);
  let askQuestion = '';
  if (openAsk) {
    try {
      const parsed = JSON.parse(openAsk.data?.arguments || '{}');
      askQuestion = (parsed.questions || [])
        .map((q) => q.question)
        .filter(Boolean)
        .join('\n');
    } catch {
      askQuestion = clip(openAsk.data?.arguments || '', 400);
    }
  }
  const approvalText = openApproval
    ? [openApproval.data?.toolName && '工具 ' + openApproval.data.toolName, openApproval.data?.reason]
        .filter(Boolean)
        .join(' · ') || '等待用户审批'
    : '';
  if (pending.includes('question'))
    return {
      kind: 'question',
      callId: openAsk?.data?.callId,
      question: askQuestion || '等待用户回答提问',
      at: openAsk?.time,
    };
  if (pending.includes('approval'))
    return { kind: 'approval', question: approvalText || '等待用户审批', at: openApproval?.time };
  if (openApproval) return { kind: 'approval', question: approvalText, at: openApproval.time };
  if (openAsk)
    return {
      kind: 'question',
      callId: openAsk.data?.callId,
      question: askQuestion || '等待用户回答提问',
      at: openAsk.time,
    };
  if (pending.includes('other')) return { kind: 'other', question: '等待宿主输入或外部操作' };
  return null;
}

function classifyBlockedTurn(scopeEvents, allEvents = []) {
  const asked = scopeEvents.filter((e) => e.type === 'approval/asked');
  const decided = scopeEvents.filter((e) => e.type === 'approval/decided');
  const hooks = scopeEvents.filter((e) => e.type === 'hook/invoked' || e.type === 'hook/result');
  const policies = allEvents.filter((e) => e.type === 'approval/policy');
  const lastPolicy = policies.at(-1);
  if (asked.length || decided.length) {
    const lastAsked = asked.at(-1)?.data;
    const lastDecided = decided.at(-1)?.data;
    const text =
      [
        lastAsked?.toolName && '工具 ' + lastAsked.toolName,
        lastAsked?.reason,
        lastDecided && '审批结果：' + lastDecided.outcome,
      ]
        .filter(Boolean)
        .join(' · ') || '等待审批';
    if (lastPolicy?.data?.policy === 'never' && ['unavailable', 'rejected', 'cancelled'].includes(lastDecided?.outcome))
      return {
        category: 'policy',
        scope: 'global',
        message: '审批策略禁止操作：' + text,
        question: text,
        check: '审批',
        classification: 'policy',
      };
    return {
      category: 'approval',
      scope: 'item',
      message: '需要人工审批：' + text,
      question: text,
      check: '审批',
      classification: 'approval',
    };
  }
  if (hooks.length) {
    const last = hooks.filter((e) => e.type === 'hook/result').at(-1)?.data;
    const text = clip(last?.reason || last?.error || JSON.stringify(last || {}), 300);
    return {
      category: 'hook',
      scope: 'item',
      message: '被 hook 阻止：' + text,
      question: text,
      check: 'hook',
      classification: 'hook',
    };
  }
  if (lastPolicy?.data?.policy === 'never')
    return {
      category: 'policy',
      scope: 'global',
      message: '会话审批策略为禁止（never）',
      question: '审批策略为 never',
      check: '策略',
      classification: 'policy',
    };
  const toolError = scopeEvents.filter((e) => e.type === 'tool/result' && e.data?.error).at(-1);
  if (
    toolError &&
    /permission|access|policy|denied|forbidden/i.test(
      String(toolError.data.error.code || '') + ' ' + String(toolError.data.error.reason || ''),
    )
  )
    return {
      category: 'policy',
      scope: 'global',
      message: '工具被权限或策略拒绝：' + toolError.data.error.code,
      question: toolError.data.error.reason || '',
      check: '策略',
      classification: 'policy',
    };
  return {
    category: 'blocked',
    scope: 'unknown',
    message: '会话被阻塞，原因不明（未看到审批、hook 或策略事件）',
    question: '宿主返回 blocked，但未找到可归类的事件；请检查会话。',
    check: '会话',
    classification: 'blocked',
  };
}

function classifyEndedTurn(evalRes, allEvents = []) {
  const reason = evalRes.reason || {};
  const code = String(reason.error?.code || '');
  const msg = String(reason.error?.message || '');
  if (reason.kind === 'error') {
    const text = code + ' ' + msg;
    if (
      /model.*(unavailable|not.?found|unknown|disabled|not.?configured)|provider.*(not.?configured|unavailable|disabled|unauthor)|invalid.?api.?key|authentication|unauthorized|no such model|model_not_found|model_unavailable/i.test(
        text,
      ) &&
      !/econn|timeout|rate.?limit|429/i.test(code)
    )
      return {
        category: 'model_unavailable',
        message: '模型不可用：' + (code ? code + ' · ' : '') + msg,
        code,
        check: '模型',
      };
    if (
      /econnreset|etimedout|timeout|network|fetch failed|socket|econnrefused|rate.?limit|429|502|503|504|overloaded|temporar|provider_retry/i.test(
        text,
      )
    )
      return {
        category: 'transient',
        message: '临时模型错误：' + (code ? code + ' · ' : '') + msg,
        code,
        check: '模型调用',
        retryable: true,
      };
    if (/context|token.*(exceed|limit)|max.?tokens/i.test(text))
      return { category: 'max_tokens', message: '上下文超限：' + msg, code, check: '上下文' };
    return {
      category: 'llm_error',
      message: '模型调用失败：' + (code ? code + ' · ' : '') + msg,
      code,
      check: '模型调用',
    };
  }
  if (reason.kind === 'max-tokens')
    return { category: 'max_tokens', message: '上下文截断（max-tokens）', check: '上下文' };
  if (reason.kind === 'interrupted') return { category: 'interrupted', message: '会话被中断', check: '会话' };
  if (reason.kind === 'forked') return { category: 'interrupted', message: '会话被截断（forked）', check: '会话' };
  if (reason.kind === 'aborted') {
    const cause = reason.reason?.kind;
    if (cause === 'user')
      return {
        category: 'manual_abort',
        message: '会话被用户中止，请人工核实',
        check: '人工中止',
        code: 'aborted/user',
      };
    if (cause === 'hook') {
      const text = clip(reason.reason?.reason || 'hook', 300);
      return {
        category: 'hook',
        scope: 'item',
        message: '被 hook 中止：' + text,
        question: text,
        check: 'hook',
        classification: 'hook',
      };
    }
    if (cause === 'parent' || cause === 'disposed')
      return { category: 'interrupted', message: '会话被宿主中断（' + cause + '）', check: '会话' };
    return { category: 'interrupted', message: '会话中止（' + (cause || 'unknown') + '）', check: '会话' };
  }
  if (reason.kind === 'blocked') return classifyBlockedTurn(evalRes.scopeEvents || [], allEvents);
  return { category: 'blocked', scope: 'unknown', message: '会话异常结束：' + reason.kind, check: '会话' };
}

async function requestStop(q, task, api, save, action, now) {
  if (q.stopRequest) return true;
  const stop = {
    ...action,
    type: action.type || action.kind,
    at: now,
    taskId: task.id,
    generation: task.generation || 0,
    session: q.session || null,
  };
  q.stopRequest = stop;
  record(q, action.log || '请求停止当前会话（' + stop.type + '）', now, {
    kind: 'stop',
    reason: action.message || action.type,
  });
  save();
  if (typeof api.cancel !== 'function') {
    stop.cancelError = '宿主不支持停止当前会话';
    save();
    return false;
  }
  try {
    await api.cancel(q.session);
  } catch (error) {
    stop.cancelError = safeMessage(error);
    record(q, '停止请求失败：' + stop.cancelError, now, { kind: 'safe_pause', reason: stop.cancelError });
    save();
    return false;
  }
  return true;
}

function effectiveDeadlines(q, task, api, plan, s, now, evalRes) {
  const deadlines = [];
  const st = task.stageState || {};
  const { stage } = stageInfo(task);
  const add = (kind, at, extra = {}) => {
    if (Number.isFinite(at)) deadlines.push({ kind, at, ...extra });
  };
  const idle = s.retry.idleTimeoutMinutes * 60000;
  const progress = q.dispatch?.progress ?? q.dispatch?.sentAt ?? now;
  if (idle > 0)
    add('idle_timeout', progress + idle, {
      message: '会话空闲且长时间无进展（' + s.retry.idleTimeoutMinutes + ' 分钟）',
    });
  if (q.waiting) {
    const inputMinutes = plan.inputMinutes ?? s.unattended.inputMinutes;
    if (inputMinutes > 0)
      add('input_timeout', q.waiting.since + inputMinutes * 60000, {
        message: '等待用户输入超时（' + inputMinutes + ' 分钟）',
        question: q.waiting.question || '等待用户输入超时',
        suspendReason: q.waiting.kind === 'approval' ? 'approval_timeout' : 'waiting_input_timeout',
        classification: q.waiting.kind === 'approval' ? 'approval' : 'waiting_input',
      });
  }
  if (plan.mode === 'unattended') {
    if (task.firstStartedAt !== undefined && plan.taskMinutes > 0)
      add('task_timeout', task.firstStartedAt + plan.taskMinutes * 60000, {
        message: '任务总时限已到期（' + plan.taskMinutes + ' 分钟）',
      });
    if (stage && Number.isFinite(st.startedAt) && stage.minutes > 0)
      add('stage_timeout', st.startedAt + stage.minutes * 60000, {
        message: '阶段执行超时（' + stage.label + ' · ' + stage.minutes + ' 分钟）',
      });
    if (Number.isFinite(st.sessionStartedAt) && plan.sessionMinutes > 0)
      add('session_timeout', st.sessionStartedAt + plan.sessionMinutes * 60000, {
        message: '单会话执行超时（' + plan.sessionMinutes + ' 分钟）',
      });
  }
  deadlines.sort((a, b) => a.at - b.at || deadlinePriority(a.kind) - deadlinePriority(b.kind));
  return deadlines;
}

function deadlinePriority(kind) {
  return (
    { task_timeout: 0, input_timeout: 1, stage_timeout: 2, session_timeout: 3, idle_timeout: 4, confirm_timeout: 5 }[
      kind
    ] ?? 9
  );
}

function stoppedState(snapshot, host) {
  if (host) {
    if (host.running) return false;
    if (Array.isArray(host.queue) && host.queue.length) return false;
    return true;
  }
  if (snapshot) return snapshot.active === false;
  return null;
}

async function applyStopAction(q, task, api, save, stop, now, evalRes) {
  delete q.stopRequest;
  releaseMask(api, q.session);
  if (evalRes && evalRes.state === 'completed' && evalRes.parsed?.status === 'done') {
    record(q, '已判超时/停止，忽略停止确认期间收到的迟到结果', now, {
      kind: 'retry',
      reason: 'late_success',
    });
  }
  delete q.confirm;
  delete q.waiting;
  if (stop.type === 'tool_anomaly') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'tool_anomaly',
        message: stop.message || '补询期间观察到工具执行，需核实副作用，不直接放行',
        check: '补询',
      },
      now,
    );
    return;
  }
  if (stop.type === 'input_timeout') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'input_timeout',
        message: stop.message || '等待用户输入超时，已请求结束本轮并挂起',
        question: stop.question || stop.questionText || '等待用户输入超时',
        suspendReason: stop.suspendReason || 'waiting_input_timeout',
        classification: stop.classification || 'waiting_input',
        check: '等待输入',
      },
      now,
    );
    return;
  }
  if (stop.type === 'task_timeout') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'task_timeout', message: stop.message, finalPolicy: true, check: '任务时限' },
      now,
    );
    return;
  }
  if (stop.type === 'confirm_timeout') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'confirm_timeout', message: stop.message || '补询超时未确认', check: '补询' },
      now,
    );
    return;
  }
  if (stop.type === 'cloud_revoked') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'cloud_revoked',
        message: stop.message || '云端授权已撤销或预算禁用，已停止远程会话',
        endStageEarly: true,
        check: '云端授权',
      },
      now,
    );
    return;
  }
  await handleFailure(
    q,
    task,
    api,
    save,
    {
      category: stop.type || 'timeout',
      message: stop.message || '会话超时',
      check: stop.check || '超时',
      endStageEarly: stop.type === 'stage_timeout',
    },
    now,
  );
}

async function handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan) {
  const stop = q.stopRequest;
  const stopped = stoppedState(snapshot, host);
  const idleLimit = s.retry.idleTimeoutMinutes * 60000;
  if (stopped === null) {
    if (stop.cancelError || (idleLimit > 0 && now - stop.at >= idleLimit)) {
      await handleFailure(
        q,
        task,
        api,
        save,
        {
          category: 'unverified_stop',
          message:
            '无法确认旧会话已停止' +
            (stop.cancelError ? '：' + stop.cancelError : '（会话状态不可读）') +
            '；不会把本地超时当成模型已停止。',
          check: '停止确认',
        },
        now,
      );
      return true;
    }
    return false;
  }
  if (stopped) {
    await applyStopAction(q, task, api, save, stop, now, evalRes);
    return true;
  }
  if (stop.cancelError) {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'unverified_stop',
        message: '停止请求失败且旧会话仍在运行：' + stop.cancelError + '；已安全暂停。',
        check: '停止确认',
      },
      now,
    );
    return true;
  }
  if (idleLimit > 0 && now - stop.at >= idleLimit) {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'unverified_stop',
        message: '请求停止后仍无法确认旧会话静止，已安全暂停，请核实后继续。',
        check: '停止确认',
      },
      now,
    );
    return true;
  }
  return false;
}

// ------------------------------ confirmation ------------------------------

async function maybeSendConfirmation(q, task, api, save, snapshot, host, now, s, plan) {
  const confirm = q.confirm;
  if (!confirm || confirm.status !== 'pending') return false;
  if (!q.enabled || q.stopRequest) return false;
  const conf = plan.confirmation || s.confirmation;
  if (!conf.enabled || conf.maxAttempts <= 0 || (task.confirmUsed || 0) >= conf.maxAttempts) {
    delete q.confirm;
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'invalid', message: '未收到本项完成标记', check: '完成标记' },
      now,
    );
    return true;
  }
  const st = task.stageState || {};
  const { stage } = stageInfo(task);
  if (plan.mode === 'unattended') {
    if (
      task.firstStartedAt !== undefined &&
      plan.taskMinutes > 0 &&
      now >= task.firstStartedAt + plan.taskMinutes * 60000
    ) {
      delete q.confirm;
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'task_timeout', message: '任务总时限已到期，不再补询', finalPolicy: true, check: '任务时限' },
        now,
      );
      return true;
    }
    if (stage && Number.isFinite(st.startedAt) && stage.minutes > 0 && now >= st.startedAt + stage.minutes * 60000) {
      delete q.confirm;
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'stage_timeout', message: '阶段执行超时，不再补询', check: '超时', endStageEarly: true },
        now,
      );
      return true;
    }
    if (
      Number.isFinite(st.sessionStartedAt) &&
      plan.sessionMinutes > 0 &&
      now >= st.sessionStartedAt + plan.sessionMinutes * 60000
    ) {
      delete q.confirm;
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'session_timeout', message: '单会话执行超时，不再补询', check: '超时' },
        now,
      );
      return true;
    }
    if (stage?.remote && !liveRemoteAllowed(q, task, s)) {
      record(q, '云端授权已撤销，未发送补询', now, { kind: 'confirm', reason: 'cloud_revoked' });
      delete q.confirm;
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'cloud_revoked', message: '云端授权已撤销，未发送补询', endStageEarly: true, check: '云端授权' },
        now,
      );
      return true;
    }
  }
  if (await api.busy()) return false;
  const mode = acquireMask(api, q.session);
  task.confirmUsed = (task.confirmUsed || 0) + 1;
  q.confirm.used = task.confirmUsed;
  q.confirm.maxAttempts = conf.maxAttempts;
  q.confirm.toolsMode = mode;
  q.confirm.startedAt = now;
  if (conf.timeoutSeconds > 0) q.confirm.deadline = now + conf.timeoutSeconds * 1000;
  else delete q.confirm.deadline;
  q.confirm.status = 'sending';
  q.confirm.request = randomUUID();
  q.confirm.prompt = confirmationPrompt(task.id);
  q.confirm.requestKind = 'confirm';
  task.state = 'confirming';
  record(q, '发送补询（' + (mode === 'enforced' ? '已限制可禁用工具' : '仅提示约束') + '）', now, {
    kind: 'confirm',
    reason: 'missing_marker',
  });
  save(); // persisted original reply ref, baseline and used count before any network send

  let from = 0;
  try {
    from = api.offset ? await api.offset(q.session) : 0;
  } catch {
    from = 0;
  }
  q.dispatch = {
    from,
    pending: true,
    progress: now,
    request: q.confirm.request,
    prompt: q.confirm.prompt,
    kind: 'confirm',
    startedAt: now,
    seq: q.dispatch?.seq,
  };
  save();
  try {
    await api.resume(q.session, q.confirm.request, task, q.confirm.prompt);
  } catch (error) {
    if (error?.rejected) {
      q.dispatch.pending = false;
      q.dispatch.rejected = true;
      delete q.confirm;
      releaseMask(api, q.session);
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'confirm_invalid', message: '补询发送被拒绝：' + safeMessage(error), check: '补询' },
        now,
      );
      return true;
    }
    // Local request timeout / no receipt: keep pending and verify, never assume stopped.
    q.confirm.status = 'sending';
    q.dispatch.pending = true;
    save();
    record(q, '补询提交结果不明，等待核实：' + safeMessage(error), now, {
      kind: 'confirm',
      reason: safeMessage(error),
    });
    save();
    return true;
  }
  q.dispatch.pending = false;
  q.confirm.status = 'sent';
  save();
  return true;
}

async function handleConfirmResult(q, task, api, save, evalRes, snapshot, host, now, s, plan) {
  const confirm = q.confirm;
  if (!confirm) return false;
  const conf = plan.confirmation || s.confirmation;
  if (q.stopRequest) {
    const stop = q.stopRequest;
    const stopped = stoppedState(snapshot, host);
    if (stopped) {
      await applyStopAction(q, task, api, save, stop, now, evalRes);
      return true;
    }
    const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
    if (handled) return true;
    return false;
  }
  // Tool anomaly during confirmation: record, stop and verify side effects; never accept DONE directly.
  const confirmTools = evalRes?.scopeEvents?.filter((e) => e.type === 'tool/call') || [];
  if (confirmTools.length && !confirm.anomaly) {
    confirm.anomaly = { tools: confirmTools.map((t) => t.data?.name), at: now };
    record(q, '补询异常：观察到工具执行（' + confirm.anomaly.tools.join(', ') + '），不直接放行', now, {
      kind: 'confirm',
      reason: 'tool_execution',
    });
    save();
  }
  if (confirm.anomaly) {
    const stopped = stoppedState(snapshot, host);
    if (!stopped) {
      const ok = await requestStop(
        q,
        task,
        api,
        save,
        {
          type: 'tool_anomaly',
          message: '补询期间观察到工具执行（' + confirm.anomaly.tools.join(', ') + '），已重新核实副作用，不直接放行',
          log: '补询期间观察到工具执行，请求停止并核实副作用',
        },
        now,
      );
      if (!ok) {
        const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
        if (handled) return true;
        await applyStopAction(q, task, api, save, q.stopRequest, now, evalRes);
      }
      return true;
    }
    delete q.stopRequest;
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'tool_anomaly',
        message: '补询期间观察到工具执行（' + confirm.anomaly.tools.join(', ') + '），已重新核实副作用，不直接放行',
        check: '补询',
      },
      now,
    );
    return true;
  }
  if (evalRes.state === 'running') {
    if (!q.enabled && q.pausedBy === 'user') return true;
    const deadlines = [];
    if (confirm.startedAt !== undefined && conf.timeoutSeconds > 0)
      deadlines.push({
        kind: 'confirm_timeout',
        at: confirm.startedAt + conf.timeoutSeconds * 1000,
        message: '补询超时未确认（' + conf.timeoutSeconds + ' 秒）',
      });
    const extra = effectiveDeadlines(q, task, api, plan, s, now, evalRes);
    // Confirmation timeout takes precedence only when it is the earliest effective deadline.
    deadlines.push(...extra);
    deadlines.sort((a, b) => a.at - b.at || deadlinePriority(a.kind) - deadlinePriority(b.kind));
    const first = deadlines.find((d) => now >= d.at);
    if (first) {
      const ok = await requestStop(q, task, api, save, first, now);
      if (!ok) {
        if (plan.mode === 'legacy' && first.kind === 'confirm_timeout') {
          delete q.confirm;
          releaseMask(api, q.session);
          await handleFailure(
            q,
            task,
            api,
            save,
            { category: 'confirm_timeout', message: first.message, check: '补询' },
            now,
          );
        } else {
          const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
          if (!handled) {
            await handleFailure(
              q,
              task,
              api,
              save,
              { category: 'unverified_stop', message: '无法请求停止当前会话，已安全暂停', check: '停止确认' },
              now,
            );
          }
        }
      }
    }
    return true;
  }
  // Turn ended: parse only the new confirmation turn.
  releaseMask(api, q.session);
  delete q.confirm;
  if (evalRes.state === 'ended') {
    const failure = classifyEndedTurn(evalRes, snapshot?.events || []);
    await handleFailure(q, task, api, save, failure, now);
    return true;
  }
  if (evalRes.state === 'empty') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'confirm_invalid', message: '补询回复为空，未确认状态', check: '补询' },
      now,
    );
    return true;
  }
  const parsed = evalRes.parsed;
  if (parsed.status === 'done') {
    const check = await checkEvidence(task, api);
    if (!check.ok) {
      await handleFailure(q, task, api, save, check.failure, now);
      return true;
    }
    await completeTask(q, task, api, save, now, { action: '补询确认完成并通过验收' });
    return true;
  }
  if (parsed.status === 'incomplete') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'confirm_incomplete', message: '模型经补询确认未完成（FLOW_INCOMPLETE）', check: '补询' },
      now,
    );
    return true;
  }
  if (parsed.status === 'failed') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'confirm_failed',
        message: '模型经补询确认无法完成（FLOW_FAILED）',
        check: '补询',
        endStageEarly: true,
      },
      now,
    );
    return true;
  }
  if (parsed.status === 'needs_input') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'needs_input',
        message: '需要用户决定',
        question: questionFromText(confirm.originalText || evalRes.text, task.id) || task.prompt,
        check: '补询',
      },
      now,
    );
    return true;
  }
  await handleFailure(
    q,
    task,
    api,
    save,
    {
      category: 'confirm_invalid',
      message: '补询回复无效（' + (parsed.reason || 'missing_marker') + '）',
      check: '补询',
    },
    now,
  );
  return true;
}

// ------------------------------ observation ------------------------------

async function handlePendingDispatch(q, task, api, save, snapshot, host, now, s, plan) {
  const d = q.dispatch || {};
  const idleLimit = s.retry.idleTimeoutMinutes * 60000;
  if (!q.enabled) return false; // paused: stay observing, do not replay or timeout while paused
  if (await api.busy()) {
    if (idleLimit > 0 && now - (d.progress || d.sentAt || now) >= idleLimit) {
      await handleFailure(
        q,
        task,
        api,
        save,
        {
          category: 'unverified_dispatch',
          message: '等待工作区空闲以核对派发超时，无法确认提交结果，已安全暂停',
          check: '派发',
        },
        now,
      );
      return true;
    }
    return false;
  }
  const requestId = d.request || q.confirm?.request || q.request;
  const limit = policy(q.retry).maxSameSessionFailures;
  if ((d.replays || 0) >= limit) {
    d.pending = false;
    d.rejected = true;
    if (q.confirm) delete q.confirm;
    releaseMask(api, q.session);
    await releaseReservation(q, task, api, save, now);
    if (plan.mode === 'legacy') {
      if (q.recovery) {
        q.recovery.failures = limit;
        const error = Object.assign(Error('原会话持续无法接收消息：' + (q.recovery.lastError || d.prompt || '')), {
          ended: true,
        });
        await handleFailure(
          q,
          task,
          api,
          save,
          { category: 'transient', message: safeMessage(error), code: 'dispatch/replayed', check: '派发' },
          now,
        );
      } else
        await handleFailure(
          q,
          task,
          api,
          save,
          {
            category: 'dispatch_rejected',
            message: '原会话持续无法接收消息，未确认提交；已释放预占并等待重试',
            check: '派发',
          },
          now,
        );
    } else {
      await handleFailure(
        q,
        task,
        api,
        save,
        {
          category: 'transient',
          message: '原会话持续无法接收消息，未确认提交',
          code: 'dispatch/not-admitted',
          check: '派发',
        },
        now,
      );
    }
    return true;
  }
  d.replays = (d.replays || 0) + 1;
  save();
  const prompt =
    d.prompt ||
    (q.confirm ? confirmationPrompt(task.id) : message(q, task, { unattended: plan.mode === 'unattended' }));
  try {
    await api.resume(q.session, requestId, task, prompt);
  } catch (error) {
    if (error?.rejected) {
      d.pending = false;
      d.rejected = true;
      if (q.confirm) delete q.confirm;
      releaseMask(api, q.session);
      await releaseReservation(q, task, api, save, now);
      await handleFailure(
        q,
        task,
        api,
        save,
        {
          category: 'dispatch_rejected',
          message: '派发被明确拒绝：' + safeMessage(error),
          code: error.code,
          check: '派发',
        },
        now,
      );
      return true;
    }
    // Still unknown: keep pending, wait for idle timeout then safe pause.
    if (now - (d.progress || d.sentAt || now) >= idleLimit) {
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'unverified_dispatch', message: '派发回执丢失且无法核实：' + safeMessage(error), check: '派发' },
        now,
      );
      return true;
    }
    save();
    return false;
  }
  d.pending = false;
  q.sent = true;
  if (q.confirm && q.confirm.status === 'sending') q.confirm.status = 'sent';
  delete q.error;
  d.progress = now;
  save();
  if (d.kind === 'confirm') record(q, '补询核实派发成功', now, { kind: 'confirm' });
  else {
    await chargeReservation(q, task, api, save, now);
    record(q, '核实派发成功（沿用原请求编号）', now, { kind: 'retry' });
  }
  save();
  return false;
}

export async function observe(q, api, task, save) {
  const now = nowOf(api);
  const s = settingsOf(q);
  const plan = task.plan || (task.plan = buildPlan(q, task, api, s, now));
  const unattended = plan.mode === 'unattended';
  let snapshot = null;
  let readError = null;
  try {
    snapshot = api.read ? await api.read(q.session, q.dispatch?.from ?? 0) : null;
  } catch (error) {
    readError = error;
  }
  if (readError) {
    if (unattended) {
      task.readFailures = (task.readFailures || 0) + 1;
      record(q, '读取会话失败，稍后核实（' + task.readFailures + '/3）：' + safeMessage(readError), now, {
        kind: 'retry',
        reason: safeMessage(readError),
      });
      if (task.readFailures >= 3) {
        task.readFailures = 0;
        await handleFailure(
          q,
          task,
          api,
          save,
          {
            category: 'unverified_session',
            message: '无法读取会话事件核实状态：' + safeMessage(readError),
            code: readError?.code,
            check: '会话读取',
          },
          now,
        );
      } else save();
      return;
    }
    if (q.phase !== 'running' && q.phase !== 'recovering' && q.phase !== 'creating' && q.phase !== 'replacing')
      q.phase = 'running';
    handleLegacyThrown(q, task, api, save, readError, now);
    return;
  }

  let host = null;
  let stateError = null;
  try {
    host = api.state ? await api.state(q.session) : null;
  } catch (error) {
    stateError = error;
  }

  if (!snapshot) {
    // Fallback for simple hosts that only expose outcome(session, id).
    const result = api.outcome ? await api.outcome(q.session, task.id) : 'running';
    if (result === 'running') {
      if (
        s.retry.idleTimeoutMinutes > 0 &&
        q.dispatch?.progress &&
        now - q.dispatch.progress >= s.retry.idleTimeoutMinutes * 60000
      ) {
        const ok = await requestStop(
          q,
          task,
          api,
          save,
          { type: 'idle_timeout', message: '会话空闲且长时间无进展', check: '超时' },
          now,
        );
        if (!ok) {
          await handleFailure(
            q,
            task,
            api,
            save,
            {
              category: unattended ? 'unverified_stop' : 'idle_timeout',
              message: '会话空闲且长时间无进展',
              check: '超时',
            },
            now,
          );
        }
      }
      return;
    }
    if (result === 'done') {
      const check = await checkEvidence(task, api);
      if (!check.ok) {
        await handleFailure(q, task, api, save, check.failure, now);
        return;
      }
      await completeTask(q, task, api, save, now);
      return;
    }
    await handleFailure(q, task, api, save, { category: 'invalid', message: String(result), check: '完成标记' }, now);
    return;
  }

  // Progress / context / actual model extraction.
  {
    const { events, seq } = snapshot;
    const d = (q.dispatch ??= {});
    if (d.seq !== seq || !d.progress) {
      d.progress = now;
      d.seq = seq;
      const text = excerpt(events);
      if (text) q.context = text;
      const model = extractActualModel(events);
      if (model) {
        q.actualModel = model;
        task.actualModel = model;
      }
      save();
    }
    if (q.recovery && d.pending === false) delete q.recovery.unloaded;
    if (events.some((e) => ['turn/start', 'turn/end'].includes(e.type) || userInput(e))) {
      if (d.pending) {
        d.pending = false;
        q.sent = true;
        if (q.confirm && q.confirm.status === 'sending') q.confirm.status = 'sent';
        save();
      }
    }
  }

  // Pending submission without receipt: only inspect / verify, never concurrent redispatch.
  if (
    snapshot &&
    q.dispatch?.pending &&
    !snapshot.active &&
    !snapshot.events.some((e) => e.type === 'agent/inbox/spliced')
  ) {
    const handled = await handlePendingDispatch(q, task, api, save, snapshot, host, now, s, plan);
    if (handled) return;
    if (q.phase === 'retry_wait' && plan.mode === 'legacy') return;
    // fall through to observation if pending was resolved by replay
    if (q.dispatch?.pending) return;
  }

  const tolerance = (plan.confirmation || s.confirmation).formatTolerance !== false;
  const events = snapshot.events || [];
  const evalRes = evaluateTurn(events, task.id, {
    formatTolerance: tolerance,
    ...(q.confirm ? { minTurn: q.confirm.turn } : {}),
  });
  if (evalRes.state === 'completed' || evalRes.state === 'ended' || evalRes.state === 'empty') {
    if (evalRes.scopeEvents) for (const tool of evalRes.tools || []) pushCheck(task, tool);
  }

  // Confirmation branch (pending send or sent turn).
  if (q.confirm) {
    if (q.dispatch?.kind === 'confirm') {
      const calls = events.filter((e) => e.type === 'tool/call');
      if (calls.length && !q.confirm.anomaly) {
        q.confirm.anomaly = {
          tools: [...new Set(calls.map((c) => c.data?.name).filter(Boolean))],
          at: now,
        };
        record(q, '补询异常：观察到工具执行（' + q.confirm.anomaly.tools.join(', ') + '），不直接放行', now, {
          kind: 'confirm',
          reason: 'tool_execution',
        });
        save();
      }
    }
    if (q.confirm.status === 'pending') {
      await maybeSendConfirmation(q, task, api, save, snapshot, host, now, s, plan);
      return;
    }
    await handleConfirmResult(q, task, api, save, evalRes, snapshot, host, now, s, plan);
    return;
  }

  const running = evalRes.state === 'running';
  if (running) {
    // Waiting-for-input detection and timer cancellation.
    const waitInfo = detectWaiting(evalRes.scopeEvents || events, host);
    if (waitInfo) {
      if (!q.waiting) {
        const since = Number.isFinite(waitInfo.at) && waitInfo.at <= now ? waitInfo.at : now;
        q.waiting = {
          since,
          kind: waitInfo.kind,
          callId: waitInfo.callId,
          question: waitInfo.question,
          taskId: task.id,
        };
        record(q, '等待用户输入（开始计时）：' + (waitInfo.question || waitInfo.kind), now, {
          kind: 'waiting',
          reason: waitInfo.question || waitInfo.kind,
        });
        save();
      } else if (waitInfo.question && !q.waiting.question) {
        q.waiting.question = waitInfo.question;
        save();
      }
    } else if (q.waiting) {
      record(q, '用户已应答，取消等待计时', now, { kind: 'waiting' });
      delete q.waiting;
      save();
    }

    if (q.stopRequest) {
      const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
      if (handled) return;
      return;
    }

    // Immediate revocation of cloud authorization stops a remote session and prevents further sends.
    if (unattended) {
      const { stage } = stageInfo(task);
      if (stage?.remote && !liveRemoteAllowed(q, task, s)) {
        const ok = await requestStop(
          q,
          task,
          api,
          save,
          {
            type: 'cloud_revoked',
            message: '云端授权已撤销或预算被禁用，已请求停止远程会话',
            log: '云端授权撤销，立即停止远程会话',
          },
          now,
        );
        if (!ok) {
          const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
          if (!handled) {
            await handleFailure(
              q,
              task,
              api,
              save,
              {
                category: 'unverified_stop',
                message: '云端授权已撤销但无法停止远程会话，已安全暂停',
                check: '停止确认',
              },
              now,
            );
          }
        }
        return;
      }
    }

    if (!q.enabled && q.pausedBy === 'user') return;
    const deadlines = effectiveDeadlines(q, task, api, plan, s, now, evalRes);
    const due = deadlines.find((item) => now >= item.at);
    if (due) {
      const ok = await requestStop(q, task, api, save, due, now);
      if (!ok) {
        if (plan.mode === 'legacy') {
          // Old hosts without cancel fall back to the legacy failure path.
          await handleFailure(
            q,
            task,
            api,
            save,
            {
              category: due.kind === 'idle_timeout' ? 'idle_timeout' : due.kind,
              message: due.message,
              check: '超时',
              question: due.question,
              suspendReason: due.suspendReason,
              classification: due.classification,
            },
            now,
          );
        } else {
          const handled = await handleStoppedCheck(q, task, api, save, snapshot, host, evalRes, now, s, plan);
          if (!handled) {
            await handleFailure(
              q,
              task,
              api,
              save,
              {
                category: 'unverified_stop',
                message: '无法请求停止当前会话，已安全暂停：' + due.message,
                check: '停止确认',
              },
              now,
            );
          }
        }
      }
    }
    return;
  }

  // Turn ended normally in events.
  if (q.waiting) {
    delete q.waiting;
    save();
  }
  if (q.stopRequest) {
    // The deadline already fired; reconcile the now-stopped turn but ignore a late success.
    const stop = q.stopRequest;
    const stopped = stoppedState(snapshot, host);
    if (stopped === false && host?.running && evalRes.state !== 'ended') return; // still finishing
    await applyStopAction(q, task, api, save, stop, now, evalRes);
    return;
  }

  if (evalRes.state === 'ended') {
    const failure = classifyEndedTurn(evalRes, events);
    await handleFailure(q, task, api, save, failure, now);
    return;
  }
  if (evalRes.state === 'empty') {
    await handleFailure(q, task, api, save, { category: 'empty', message: '缺少本轮回复', check: '完成标记' }, now);
    return;
  }

  const parsed = evalRes.parsed;
  if (parsed.status === 'done') {
    const check = await checkEvidence(task, api);
    if (!check.ok) {
      await handleFailure(q, task, api, save, check.failure, now);
      return;
    }
    await completeTask(q, task, api, save, now);
    return;
  }
  if (parsed.status === 'incomplete') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'incomplete', message: '模型报告未完成（FLOW_INCOMPLETE）', check: '完成标记' },
      now,
    );
    return;
  }
  if (parsed.status === 'failed') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'failed', message: '模型报告无法完成（FLOW_FAILED）', check: '完成标记', endStageEarly: true },
      now,
    );
    return;
  }
  if (parsed.status === 'needs_input') {
    await handleFailure(
      q,
      task,
      api,
      save,
      {
        category: 'needs_input',
        message: '需要用户决定',
        question: questionFromText(evalRes.text, task.id) || task.prompt,
        check: '完成标记',
      },
      now,
    );
    return;
  }
  if (parsed.reason === 'conflict') {
    await handleFailure(
      q,
      task,
      api,
      save,
      { category: 'conflict', message: '状态标记冲突：' + [...(parsed.states || [])].join(' / '), check: '完成标记' },
      now,
    );
    return;
  }

  // Normal reply without a valid state: evidence file is checked FIRST. Missing/unchanged is a direct acceptance failure.
  if (task.evidence) {
    const check = await checkEvidence(task, api);
    if (!check.ok) {
      await handleFailure(q, task, api, save, check.failure, now);
      return;
    }
  }
  const conf = plan.confirmation || s.confirmation;
  const used = task.confirmUsed || 0;
  if (conf.enabled && conf.maxAttempts >= 1 && used < conf.maxAttempts) {
    const originalText = sanitize(evalRes.text).slice(0, 4000);
    q.confirm = {
      taskId: task.id,
      generation: task.generation || 0,
      session: q.session,
      turn: evalRes.turn,
      originalReply: {
        turn: evalRes.turn,
        length: evalRes.text.length,
        hash: createHash('sha256').update(evalRes.text).digest('hex'),
        tail: sanitize(evalRes.text).slice(-500),
      },
      originalText,
      baseline: task.evidenceBefore ?? null,
      baselinePresent: Object.hasOwn(task, 'evidenceBefore'),
      used,
      maxAttempts: conf.maxAttempts,
      status: 'pending',
      createdAt: now,
      mode: plan.mode,
      formatTolerance: conf.formatTolerance,
    };
    task.state = 'confirming';
    record(q, '未收到有效完成状态（' + (parsed.reason || 'missing_marker') + '），准备补询', now, {
      kind: 'confirm',
      reason: parsed.reason || 'missing_marker',
    });
    save();
    await maybeSendConfirmation(q, task, api, save, snapshot, host, now, s, plan);
    return;
  }
  const reasonText =
    parsed.reason === 'wrong_id'
      ? '完成标记编号错误（收到 ' + (parsed.foundId || '其他编号') + '）'
      : parsed.reason === 'quote'
        ? '完成标记位于引用中'
        : parsed.reason === 'example'
          ? '完成标记为示例'
          : parsed.reason === 'negation'
            ? '完成标记被否定'
            : parsed.reason === 'trailing' || parsed.reason === 'extra_text'
              ? '完成标记后存在多余内容'
              : '未收到本项完成标记';
  await handleFailure(q, task, api, save, { category: 'invalid', message: reasonText, check: '完成标记' }, now);
}

function handleLegacyThrown(q, task, api, save, error, now) {
  // The caller may have changed q.phase; preserve legacy recover() state semantics.
  const hadPhase = q.phase;
  recoverLegacy(q, error, now);
  if (q.phase === 'retry_wait') {
    task.state = 'recovering';
  } else {
    task.state = 'deferred';
    freezeElapsed(task, now);
    task.suspend = {
      reason: error?.code || 'legacy_error',
      message: q.error || safeMessage(error),
      error: q.error || safeMessage(error),
      at: now,
      session: q.session || null,
      generation: task.generation || 0,
      files: [],
    };
  }
  save();
}

// ------------------------------ step / dispatch ------------------------------

async function dispatchLegacy(q, task, api, save, now, s, plan) {
  const conflict = taskModelConflict(task, s.unattended, q.modelSelection);
  if (conflict) {
    task.state = 'deferred';
    task.suspend = {
      reason: 'model_conflict',
      message: conflict,
      error: conflict,
      at: now,
      session: null,
      generation: task.generation || 0,
      files: [],
    };
    record(q, '派发前发现模型与云端禁止配置冲突：' + conflict, now, { kind: 'safe_pause', reason: conflict });
    safePause(q, { kind: 'safety', code: 'model_conflict', message: conflict, taskId: task.id, entry: 'ack' }, now);
    save();
    return;
  }
  if (!task.baselineFiles && typeof api.snapshot === 'function') {
    try {
      const snap = await api.snapshot();
      if (snap) {
        task.baselineFiles = snap;
        task.baselineAt = now;
      }
    } catch {}
  }
  if (!Object.hasOwn(task, 'evidenceBefore') || task.evidenceBefore === undefined) {
    task.evidenceBefore = Object.hasOwn(q, 'before') ? q.before : api.evidence(task.evidence);
  }
  q.before = task.evidenceBefore;
  if (task.firstStartedAt === undefined) task.firstStartedAt = now;
  q.settings = {
    model: task.modelSelection || q.modelSelection || normalizeModel(api.defaultModel?.()) || null,
    permission: task.permission || api.defaultPermission?.() || 'danger-full-access',
  };
  task.generation = (task.generation || 0) + 1;
  task.dispatchedCount = (task.dispatchedCount || 0) + 1;
  task.confirmUsed = 0;
  task.state = 'running';
  if (q.recovery?.strategy === 'replace' && q.session) {
    const r = record(q, '切换会话', now);
    q.previousSession = q.session;
    r.replacements++;
    r.failures = 0;
    r.strategy = 'create';
    delete q.session;
    delete q.sent;
    delete q.dispatch;
    delete q.request;
    save();
  }
  const first = !q.session || q.sent === false;
  q.phase = first ? (q.previousSession ? 'replacing' : 'creating') : 'recovering';
  if (!q.request || q.session) q.request = randomUUID();
  q.dispatch = {};
  save();
  if (!q.session) {
    try {
      q.session = await api.create(q.request);
    } catch (error) {
      return dispatchLegacyError(q, task, api, save, error, now, false);
    }
    q.sent = false;
    if (q.recovery) record(q, '创建会话', now, { kind: 'dispatch' });
    save();
  }
  const original = message(q, task, { unattended: false });
  const prompt = first && !q.previousSession ? original : recoveryPrompt(q, task, original);
  let offset = 0;
  const checkpoint = async () => {
    offset = api.offset ? await api.offset(q.session) : 0;
    q.dispatch = { from: offset, pending: true, progress: now, request: q.request, prompt, kind: 'send' };
    save();
  };
  try {
    if (!api.offset) await checkpoint();
    await (first ? api.send : api.resume)(q.session, q.request, task, prompt, checkpoint);
  } catch (error) {
    return dispatchLegacyError(q, task, api, save, error, now, true);
  }
  q.sent = true;
  q.dispatch.pending = false;
  q.dispatch.progress = now;
  q.phase = 'running';
  const actual = await readActualModel(api, q.session);
  if (actual) {
    q.actualModel = actual;
    task.actualModel = actual;
  }
  if (q.recovery) record(q, first ? '已派发' : '继续原会话', now, { kind: first ? 'dispatch' : 'retry' });
  else record(q, first ? '已派发' : '继续原会话', now, { kind: first ? 'dispatch' : 'retry' });
  delete q.error;
  save();
}

async function dispatchLegacyError(q, task, api, save, error, now, afterCheckpoint) {
  const d = q.dispatch || {};
  if (error?.rejected) {
    d.pending = false;
    d.rejected = true;
  }
  if (afterCheckpoint && !error?.rejected && !d.pending) {
    // Failed before checkpoint was reached: nothing was submitted.
    d.pending = false;
  }
  // Keep the exact legacy error routing/throwing semantics via recover().
  handleLegacyThrown(q, task, api, save, error, now);
}

async function dispatchUnattended(q, task, api, save, now, s, plan) {
  const conflict = taskModelConflict(task, s.unattended, q.modelSelection);
  if (conflict) {
    task.state = 'deferred';
    task.suspend = {
      reason: 'model_conflict',
      message: conflict,
      error: conflict,
      at: now,
      session: null,
      generation: task.generation || 0,
      files: [],
    };
    record(q, '派发前发现模型与云端禁止配置冲突：' + conflict, now, { kind: 'safe_pause', reason: conflict });
    safePause(q, { kind: 'safety', code: 'model_conflict', message: conflict, taskId: task.id, entry: 'ack' }, now);
    save();
    return;
  }
  const { stage, index } = stageInfo(task);
  if (!stage) {
    await finalizeFailure(
      q,
      task,
      api,
      save,
      plan,
      { category: 'model_unavailable', message: '没有可用的执行阶段', check: '模型' },
      now,
      s,
    );
    return;
  }
  task.stageIndex ??= index;
  const st = stageState(task);
  if (
    task.firstStartedAt !== undefined &&
    plan.taskMinutes > 0 &&
    now >= task.firstStartedAt + plan.taskMinutes * 60000
  ) {
    await finalizeFailure(
      q,
      task,
      api,
      save,
      plan,
      {
        category: 'task_timeout',
        message: '任务总时限已到期（' + plan.taskMinutes + ' 分钟）',
        finalPolicy: true,
        check: '任务时限',
      },
      now,
      s,
      { reason: 'task_timeout' },
    );
    return;
  }
  if (st.attemptsUsed >= stage.attempts) {
    await advanceStage(q, task, api, save, plan, { category: 'attempts', message: '当前阶段尝试次数已用尽' }, now, s, {
      skipCurrentLog: true,
    });
    return;
  }
  if (Number.isFinite(st.startedAt) && stage.minutes > 0 && now >= st.startedAt + stage.minutes * 60000) {
    await advanceStage(
      q,
      task,
      api,
      save,
      plan,
      { category: 'stage_timeout', message: '当前阶段执行时长已到期（' + stage.minutes + ' 分钟）', check: '超时' },
      now,
      s,
      { skipCurrentLog: true },
    );
    return;
  }
  if (!(await modelAvailable(stage, api, task))) {
    record(q, '模型不可用，跳过' + stage.label + '（' + modelLabel(stage.modelSelection) + '）', now, {
      kind: 'switch',
      model: modelLabel(stage.modelSelection),
      reason: 'model_unavailable',
    });
    await advanceStage(
      q,
      task,
      api,
      save,
      plan,
      { category: 'model_unavailable', message: '模型不可用：' + modelLabel(stage.modelSelection), check: '模型' },
      now,
      s,
      { skipCurrentLog: true },
    );
    return;
  }
  const nextGen = (task.generation || 0) + 1;
  if (stage.remote) {
    if (!liveRemoteAllowed(q, task, s)) {
      record(q, '云端授权未开启，跳过' + stage.label, now, {
        kind: 'switch',
        model: modelLabel(stage.modelSelection),
        reason: 'cloud_unauthorized',
      });
      await advanceStage(
        q,
        task,
        api,
        save,
        plan,
        { category: 'cloud_unauthorized', message: '未授权云端，跳过远程阶段', check: '云端授权' },
        now,
        s,
        { skipCurrentLog: true },
      );
      return;
    }
    const resId = task.id + ':g' + nextGen + ':s' + index;
    let res = task.reservation?.id === resId ? task.reservation : null;
    if (!res) {
      task.reservation = { id: resId, state: 'pending', at: now };
      save();
      res = task.reservation;
    }
    if (res.state === 'pending' || res.state === 'reserved') {
      let result;
      if (res.state === 'pending') {
        try {
          result = api.cloud?.reserve
            ? api.cloud.reserve({
                id: resId,
                limit: s.unattended.dailyCloudLimit,
                taskId: task.id,
                generation: nextGen,
                stageIndex: index,
                model: stage.modelSelection,
              })
            : { ok: true, day: null, reservation: { id: resId, state: 'reserved' } };
        } catch (error) {
          result = { ok: false, reason: safeMessage(error) };
        }
        if (!result.ok) {
          task.reservation = { id: resId, state: 'skipped', at: now, reason: result.reason || 'limit' };
          delete q.remoteReservation;
          record(q, '云端预占失败，跳过' + stage.label + '（' + (result.reason || 'limit') + '）', now, {
            kind: 'switch',
            model: modelLabel(stage.modelSelection),
            reason: 'cloud_daily_limit',
          });
          await advanceStage(
            q,
            task,
            api,
            save,
            plan,
            { category: 'cloud_budget', message: '云端日限额已用尽，跳过远程阶段', check: '云端预算' },
            now,
            s,
            { skipCurrentLog: true },
          );
          return;
        }
        res.state = 'reserved';
        res.day = result.day || result.reservation?.day || null;
        res.reservedAt = now;
        res.state = 'reserved';
        delete res.reason;
        q.remoteReservation = { ...res };
        save();
      }
    } else if (res.state === 'released' || res.state === 'skipped') {
      await advanceStage(
        q,
        task,
        api,
        save,
        plan,
        { category: 'cloud_budget', message: '云端预占已释放或跳过', check: '云端预算' },
        now,
        s,
        { skipCurrentLog: true },
      );
      return;
    }
  }

  if (!Object.hasOwn(task, 'evidenceBefore') || task.evidenceBefore === undefined)
    task.evidenceBefore = api.evidence(task.evidence);
  q.before = task.evidenceBefore;
  if (!task.baselineFiles && typeof api.snapshot === 'function') {
    try {
      const snap = await api.snapshot();
      if (snap) {
        task.baselineFiles = snap;
        task.baselineAt = now;
      }
    } catch {}
  }
  if (task.firstStartedAt === undefined) task.firstStartedAt = now;
  if (!Number.isFinite(st.startedAt)) st.startedAt = now;
  st.attemptsUsed += 1;
  st.sessionStartedAt = now;
  if (stage.kind === 'fallback') task.takeovers = (task.takeovers || 0) + 1;
  const generation = nextGen;
  task.generation = generation;
  task.state = 'running';
  task.confirmUsed = 0;
  const initialAttempt = (task.dispatchedCount || 0) === 0;
  task.dispatchedCount = (task.dispatchedCount || 0) + 1;
  const permission = task.permission || api.defaultPermission?.() || 'danger-full-access';
  q.settings = { model: stage.modelSelection || null, permission };
  const original = message(q, task, { unattended: true });
  let prompt = original;
  if (!initialAttempt) {
    const prevSession = q.previousSession || task.suspend?.session || null;
    prompt = takeoverPrompt(q, task, original, {
      previousSession: prevSession,
      stageSummary:
        stage.label +
        ' · 第 ' +
        st.attemptsUsed +
        '/' +
        stage.attempts +
        ' 次尝试 · ' +
        modelLabel(stage.modelSelection),
      acceptance:
        (task.evidence
          ? '验收文件 ' + task.evidence + ' 必须在本次开发期间新建或更新，且相对开发前基线发生变化；'
          : '') +
        '本轮正常完成后最后一行单独输出 FLOW_DONE ' +
        task.id +
        '（或对应的四态标记）。',
      changes: task.scene?.changes || [],
      failures: (task.failureRecord || []).map(
        (item) => '[' + (item.stage + 1) + '] ' + item.category + '：' + item.message,
      ),
      checks: extractChecks(task),
      unverified: [
        task.evidence ? '验收文件 ' + task.evidence + ' 尚未确认通过' : '本轮尚未确认完成',
        '无法从历史确认已执行测试的通过结论，请自行核对',
      ],
      sideEffects: [
        '工作区变化：' + ((task.scene?.changes || []).map((c) => c.path).join(', ') || '未检测到'),
        task.scene?.sideEffects?.external || '外部系统副作用无法自动核验',
      ],
      context: q.context || null,
    });
  }
  q.phase = 'creating';
  q.request = randomUUID();
  q.dispatch = { prepared: true };
  q.sent = false;
  delete q.confirm;
  delete q.stopRequest;
  delete q.waiting;
  delete q.error;
  save();
  let sid;
  try {
    sid = await api.create(q.request);
  } catch (error) {
    return dispatchUnattendedError(q, task, api, save, error, now, true);
  }
  q.session = sid;
  q.sent = false;
  record(q, '创建会话', now, { kind: 'dispatch', model: modelLabel(stage.modelSelection), stage: stage.label });
  save();
  let checkpointed = false;
  const checkpoint = async () => {
    const from = api.offset ? await api.offset(q.session) : 0;
    q.dispatch = {
      from,
      pending: true,
      progress: now,
      request: q.request,
      prompt,
      kind: 'send',
      startedAt: now,
      prepared: false,
    };
    checkpointed = true;
    save();
  };
  q.dispatch = {
    from: 0,
    pending: false,
    progress: now,
    request: q.request,
    prompt,
    kind: 'send',
    startedAt: now,
    prepared: true,
  };
  save();
  try {
    if (!api.offset) await checkpoint();
    await api.send(q.session, q.request, task, prompt, checkpoint);
  } catch (error) {
    return dispatchUnattendedError(q, task, api, save, error, now, false, checkpointed);
  }
  q.sent = true;
  q.dispatch.pending = false;
  q.dispatch.progress = now;
  q.phase = 'running';
  await chargeReservation(q, task, api, save, now);
  const actual = await readActualModel(api, q.session);
  if (actual) {
    q.actualModel = actual;
    task.actualModel = actual;
  }
  record(
    q,
    initialAttempt ? '已派发' : stage.kind === 'fallback' ? '正式接管派发（' + stage.label + '）' : '新会话重试派发',
    now,
    {
      kind: initialAttempt ? 'dispatch' : stage.kind === 'fallback' ? 'switch' : 'retry',
      model: modelLabel(actual || stage.modelSelection),
      stage: stage.label,
      attempt: st.attemptsUsed + '/' + stage.attempts,
    },
  );
  save();
}

async function dispatchUnattendedError(q, task, api, save, error, now, createFailed, checkpointed = false) {
  const d = q.dispatch || {};
  const message = safeMessage(error);
  const definitelyNotSubmitted =
    Boolean(error?.rejected) ||
    createFailed ||
    (q.phase === 'creating' && !checkpointed && !d.pending && !q.sent) ||
    !q.session;
  if (definitelyNotSubmitted) {
    q.dispatch = { ...d, pending: false, rejected: true };
    await releaseReservation(q, task, api, save, now);
    if (!q.session && createFailed) {
      // No session was created; nothing reached the model.
    }
    const code = String(error?.code || '');
    let category = 'llm_error';
    if (/model|provider|auth/i.test(code) || /模型|model/i.test(message)) category = 'model_unavailable';
    else if (/timeout|econn|network|rate/i.test(code + ' ' + message)) category = 'transient';
    await handleFailure(
      q,
      task,
      api,
      save,
      { category, message: '派发失败：' + message, code: error?.code, check: '派发' },
      now,
    );
    return;
  }
  // Local request timeout or ambiguous transport failure: admission is unknown.
  // Keep the persisted intent/pending flag and observe/reconcile with the same request ID.
  q.phase = 'running';
  q.dispatch = {
    ...(q.dispatch || {}),
    pending: true,
    progress: q.dispatch?.progress || now,
    request: q.dispatch?.request || q.request,
    prompt: q.dispatch?.prompt,
    kind: q.dispatch?.kind || 'send',
  };
  q.sent = false;
  record(q, '派发提交结果不明，保持观察并用原请求编号核实：' + message, now, { kind: 'retry', reason: message });
  save();
}

export async function step(q, api, save) {
  const now = nowOf(api);
  q.formatVersion ??= FORMAT_VERSION;
  if (!Array.isArray(q.history)) q.history = [];
  const s = settingsOf(q);

  // System pause probe: only health checks, never real tasks or paid requests.
  if (q.phase === 'blocked' && q.pause?.kind === 'system' && q.pause.nextProbeAt && now >= q.pause.nextProbeAt) {
    const result = await checkHealth(api);
    if (result.ok) {
      const userPaused = q.pausedBy === 'user';
      delete q.pause;
      delete q.error;
      if (userPaused) {
        q.enabled = false;
        q.phase = 'ready';
      } else {
        delete q.pausedBy;
        q.enabled = true;
        q.phase = 'ready';
        record(q, '健康探测通过，自动解除系统暂停（不影响人工暂停）', now, { kind: 'health' });
      }
      save();
    } else {
      const idx = (q.pause.probeIndex || 0) + 1;
      q.pause.probeIndex = idx;
      q.pause.nextProbeAt = now + probeDelaySeconds(api, q, idx) * 1000;
      q.pause.lastError = healthMessage(result);
      save();
    }
    return;
  }

  if (q.phase === 'creating' || q.phase === 'recovering' || q.phase === 'replacing') {
    const task0 = q.tasks[q.cursor];
    if (q.dispatch?.pending) {
      q.phase = 'running';
      save();
      return observe(q, api, task0, save);
    }
    if (planMode(q, task0, api, s) === 'legacy') {
      // A legacy dispatch without a checkpoint may already have been admitted.
      if (!q.dispatch) {
        await handleFailure(
          q,
          task0,
          api,
          save,
          { category: 'unverified_dispatch', message: '上次派发未完成，请检查侧边栏后重试', check: '派发' },
          now,
        );
        return;
      }
    } else if (q.phase === 'creating') {
      // Restart during the unattended dispatch intent. Never double-charge or blindly resend.
      if (!q.session) {
        if (task0?.reservation?.state === 'reserved') await releaseReservation(q, task0, api, save, now);
        await handleFailure(
          q,
          task0,
          api,
          save,
          {
            category: 'transient',
            message: '上次派发未完成（服务重启），未确认提交，已释放云端预占',
            code: 'dispatch/interrupted',
            check: '派发',
          },
          now,
        );
        return;
      }
      await handleFailure(
        q,
        task0,
        api,
        save,
        {
          category: 'unverified_dispatch',
          message: '会话已创建但上次派发未确认提交，需核实后再重试',
          check: '派发',
        },
        now,
      );
      return;
    }
    q.phase = 'ready';
  }

  if (q.phase === 'running') {
    const task = q.tasks[q.cursor];
    if (!task) return;
    return observe(q, api, task, save);
  }

  if (q.phase === 'retry_wait') {
    const task = q.tasks[q.cursor];
    if (!task || !q.enabled) return;
    if (task.waitUntil !== undefined) {
      if (now < task.waitUntil) return;
      task.waitUntil = undefined;
      task.state = 'recovering';
      q.phase = 'ready';
      save();
    } else {
      if (dueAutoRecovery(q, now)) save();
      else return;
    }
  }

  if (q.phase === 'blocked' || q.phase === 'halted' || q.phase === 'done') return;
  if (!q.enabled || q.phase !== 'ready') return;

  // Always resolve dependencies from the head of the list before dispatching; forward references
  // and newly unlocked tasks must never pre-empt a dependency.
  const picked = selectNext(q);
  if (picked < 0 || q.phase !== 'ready' || !q.enabled) {
    save();
    return;
  }
  let task = q.tasks[q.cursor];
  if (!task) return;
  const completed = completedIds(q);
  if (completed.has(task.id) || task.state === 'done' || task.state === 'deferred') {
    save();
    return;
  }
  const waitingFuture = q.tasks.find(
    (item) => item.id !== task.id && item.state === 'recovering' && item.waitUntil > now,
  );
  if (task.waitUntil !== undefined && now < task.waitUntil) {
    // Another task may be runnable while this one backs off.
    const runnable = q.tasks.findIndex(
      (item) =>
        item.id !== task.id && item.state === 'pending' && (item.dependsOn || []).every((dep) => completed.has(dep)),
    );
    if (runnable < 0) return;
    q.cursor = runnable;
    task = q.tasks[runnable];
  } else if (task.waitUntil !== undefined) {
    task.waitUntil = undefined;
  }

  const plan = (task.plan ||= buildPlan(q, task, api, s, now));
  if (plan.mode === 'legacy' && task.state === 'recovering' && q.recovery?.at !== undefined && now < q.recovery.at)
    return;

  if (await api.busy()) {
    q.busySince ??= now;
    if (q.recovery && (q.recovery.waitSince ?? 0) === 0) q.recovery.waitSince = q.busySince;
    save();
    if (s.retry.idleTimeoutMinutes > 0 && now - q.busySince >= s.retry.idleTimeoutMinutes * 60000) {
      delete q.busySince;
      await handleFailure(
        q,
        task,
        api,
        save,
        { category: 'workspace_busy', message: '工作区仍有活跃会话，无法确认旧会话已停止', check: '工作区' },
        now,
      );
    }
    return;
  }
  delete q.busySince;
  if (q.recovery) delete q.recovery.waitSince;

  if (plan.mode === 'legacy') await dispatchLegacy(q, task, api, save, now, s, plan);
  else await dispatchUnattended(q, task, api, save, now, s, plan);
}

function planMode(q, task, api, s) {
  if (task?.plan?.mode) return task.plan.mode;
  return s.unattended.enabled ? 'unattended' : 'legacy';
}

export async function handleHostError(q, error, api, save, now = nowOf(api)) {
  const task = q.tasks?.[q.cursor];
  if (!task || task.state === 'done') return;
  await handleFailure(
    q,
    task,
    api,
    save,
    { category: 'llm_error', message: '宿主操作失败：' + safeMessage(error), code: error?.code, check: '宿主' },
    now,
  );
}

export { FORMAT_VERSION };
