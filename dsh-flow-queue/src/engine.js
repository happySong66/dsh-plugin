import { policy, record } from './recovery.js';
import { recoveryPrompt, excerpt, userInput } from './handover.js';
export { block, control } from './recovery.js';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function validate(input) {
  if (!Array.isArray(input.tasks) || !input.tasks.length || input.tasks.length > 500)
    throw Error('任务数应为 1 到 500');
  const ids = new Set();
  const tasks = input.tasks.map((task) => {
    const { id, title, prompt, evidence, modelSelection, permission } = task;
    if (!/^[A-Za-z0-9_-]{1,48}$/.test(id || '') || typeof id !== 'string' || ids.has(id)) throw Error('编号无效或重复');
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
    if (modelSelection !== undefined) {
      if (
        !modelSelection ||
        typeof modelSelection.provider !== 'string' ||
        !modelSelection.provider ||
        typeof modelSelection.model !== 'string' ||
        !modelSelection.model ||
        (modelSelection.reasoningEffort !== undefined && typeof modelSelection.reasoningEffort !== 'string')
      )
        throw Error('模型选择无效');
      out.modelSelection = {
        provider: modelSelection.provider,
        model: modelSelection.model,
        ...(modelSelection.reasoningEffort ? { reasoningEffort: modelSelection.reasoningEffort } : {}),
      };
    }
    if (permission !== undefined) {
      if (typeof permission !== 'string' || !permission || permission.length > 80) throw Error('访问权限无效');
      out.permission = permission;
    }
    return out;
  });
  if (input.retry !== undefined) throw Error('请移除计划中的 retry 字段，导入后在「队列设置」中调整自动重试');
  if (input.workflow || input.submit) throw Error('仅支持通用任务计划，请移除旧版专用工作流字段');
  return {
    tasks,
    rules: String(input.rules || '').slice(0, 8000),
  };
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

export function message(plan, task) {
  return [
    '只处理当前编号 ' + task.id + '。遵守项目规则，不创建后续会话、目标、定时任务或其他代理。默认不要提交或推送。',
    plan.rules,
    task.prompt,
    task.evidence ? '本次必须新建或更新验收文件 ' + task.evidence + '。' : '',
    '完成后简述实际结果、检查与未验证项。仅在完全通过时，最后单独一行原样写 FLOW_DONE ' +
      task.id +
      '。若阻塞或未通过，说明原因，不写完成标记。',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function outcome(events, id) {
  const end = events.findLast((e) => e.type === 'turn/end');
  if (!end || events.findLastIndex((e) => e.type === 'turn/start') > events.lastIndexOf(end)) return 'running';
  const reason = end.data.reason;
  if (reason?.kind === 'blocked' || (reason?.kind === 'aborted' && ['user', 'hook'].includes(reason.reason?.kind)))
    throw Object.assign(Error('会话被用户或策略中止，请人工核实'), { ended: true, terminal: true });
  if (reason?.kind !== 'completed')
    return ['会话中止或截断', reason?.kind, reason?.error?.code, reason?.error?.message].filter(Boolean).join(' · ');
  const last = events.slice(0, events.lastIndexOf(end)).findLast((e) => e.type === 'assistant/message');
  if (!last || last.data.turn !== end.data.turn) return '缺少本轮回复';
  const text = last.data.message.content
    .filter((x) => x.type === 'text')
    .map((x) => x.text)
    .join('');
  return text.trim().split('\n').at(-1).trim() === 'FLOW_DONE ' + id ? 'done' : '未收到本项完成标记';
}

export function initial(plan) {
  return { ...validate(plan), cursor: 0, enabled: false, phase: 'ready', history: [] };
}
// Insertions can put unfinished tasks before the active session. Completion belongs to the task ID.
export function completedIds(q) {
  return new Set(q.history?.length ? q.history.map((h) => h.id) : q.tasks.slice(0, q.cursor).map((t) => t.id));
}
export function selectNext(q, completed = completedIds(q)) {
  const next = q.tasks.findIndex((t) => !completed.has(t.id));
  q.cursor = next < 0 ? q.tasks.length : next;
  q.phase = next < 0 ? 'done' : 'ready';
  if (next < 0) q.enabled = false;
}

export function clearTask(q) {
  for (const key of [
    'session',
    'request',
    'before',
    'error',
    'recovery',
    'dispatch',
    'previousSession',
    'context',
    'sent',
    'settings',
    'submit',
    'autoRetry',
  ])
    delete q[key];
}

function ended(message) {
  return Object.assign(Error(message), { ended: true });
}

async function observe(q, api, task, save) {
  const snapshot = api.read ? await api.read(q.session, q.dispatch?.from) : null;
  let result;
  if (snapshot) {
    if (q.recovery) delete q.recovery.unloaded;
    const { events, seq, active } = snapshot;
    const d = (q.dispatch ??= {});
    if (d.seq !== seq || !d.progress) {
      d.progress = Date.now();
      d.seq = seq;
      const text = excerpt(events);
      if (text) q.context = text;
      save();
    }
    if (events.some((e) => ['turn/start', 'turn/end'].includes(e.type) || userInput(e))) {
      if (d.pending) {
        d.pending = false;
        q.sent = true;
        save();
      }
    }
    if (d.pending && !active && !events.some((e) => e.type === 'agent/inbox/spliced')) {
      // DSH deduplicates prompt receipts by requestId. Preserve the old event boundary too.
      const original = message(q, task);
      const prompt = q.sent === false && !q.previousSession ? original : recoveryPrompt(q, task, original);
      if (!q.enabled || (await api.busy())) {
        if (Date.now() - d.progress >= policy(q.retry).idleTimeoutMinutes * 60000)
          throw Error('等待工作区空闲以核对派发');
        return;
      }
      // No receipt, inbox item or turn after repeated failed submissions.
      if ((d.replays || 0) >= policy(q.retry).maxSameSessionFailures && q.recovery) {
        d.pending = false;
        q.recovery.failures = policy(q.retry).maxSameSessionFailures;
        throw ended('原会话持续无法接收消息：' + q.recovery.lastError);
      }
      d.replays = (d.replays || 0) + 1;
      try {
        await api.resume(q.session, q.request, task, prompt);
      } catch (error) {
        if (error?.rejected) {
          d.pending = false;
          d.rejected = true;
          error.ended = true;
        }
        throw error;
      }
      d.pending = false;
      delete q.error;
      d.progress = Date.now();
      q.sent = true;
      save();
      return;
    }
    result = active ? 'running' : outcome(events, task.id);
    if (result === 'running' && Date.now() - d.progress >= policy(q.retry).idleTimeoutMinutes * 60000) {
      if (active || d.pending) throw Error('会话长时间无进展，等待确认原会话已停止');
      throw ended('会话空闲且长时间无进展');
    }
  } else result = await api.outcome(q.session, task.id);
  if (result === 'running') return;
  if (result !== 'done') throw ended(result);
  if (task.evidence) {
    const current = api.evidence(task.evidence);
    if (!current) throw ended('验收文件缺失：' + task.evidence);
    if (current === q.before) throw ended('验收文件没有变化：' + task.evidence);
  }
  if (q.recovery) record(q, '验收通过');
  q.history.push({ id: task.id, session: q.session, finished: Date.now(), log: q.recovery?.log });
  clearTask(q);
  selectNext(q);
  save();
}

export async function step(q, api, save) {
  const task = q.tasks[q.cursor];
  if (q.phase === 'running') return observe(q, api, task, save);
  if (['creating', 'recovering', 'replacing'].includes(q.phase)) {
    if (q.dispatch?.pending) {
      q.phase = 'running';
      save();
      return observe(q, api, task, save);
    }
    // A legacy dispatch without a checkpoint may already have been admitted.
    if (!q.dispatch) throw Object.assign(Error('上次派发未完成，请检查侧边栏后重试'), { terminal: true });
    q.phase = 'ready';
  }
  if (!q.enabled || q.phase !== 'ready') return;
  if (await api.busy()) {
    if (q.recovery && (q.recovery.waitSince ?? 0) === 0) {
      q.recovery.waitSince = Date.now();
      save();
    }
    if (q.recovery && Date.now() - q.recovery.waitSince >= policy(q.retry).idleTimeoutMinutes * 60000)
      throw Object.assign(Error('工作区仍有活跃会话，无法安全恢复'), { terminal: true });
    return;
  }
  if (q.recovery) delete q.recovery.waitSince;
  if (q.session && q.recovery?.strategy === 'replace' && api.read) {
    let snapshot;
    try {
      snapshot = await api.read(q.session, 0);
    } catch {
      // An unavailable session may have disappeared. Use the last durable excerpt.
    }
    if (snapshot?.active || (await api.busy())) return;
    if (snapshot) q.context = excerpt(snapshot.events) || q.context;
  }
  if (!Object.hasOwn(q, 'before')) q.before = api.evidence(task.evidence);
  if (q.recovery?.strategy === 'replace' && q.session) {
    const r = record(q, '切换会话');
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
    q.session = await api.create(q.request);
    q.sent = false;
    if (q.recovery) record(q, '创建会话');
    save();
  }
  const original = message(q, task);
  const prompt = first && !q.previousSession ? original : recoveryPrompt(q, task, original);
  const checkpoint = async (signal) => {
    const from = api.offset ? await api.offset(q.session) : 0;
    signal?.throwIfAborted();
    q.dispatch = { from, pending: true, progress: Date.now() };
    save();
  };
  try {
    if (!api.offset) await checkpoint();
    await (first ? api.send : api.resume)(q.session, q.request, task, prompt, checkpoint);
  } catch (error) {
    if (error?.rejected) {
      q.dispatch.pending = false;
      q.dispatch.rejected = true;
    }
    throw error;
  }
  q.sent = true;
  q.dispatch.pending = false;
  q.phase = 'running';
  if (q.recovery) record(q, first ? '已派发' : '继续原会话');
  delete q.error;
  save();
}
