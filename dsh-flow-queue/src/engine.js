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
  return { tasks, rules: String(input.rules || '').slice(0, 8000) };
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

export function resumeMessage(task) {
  return [
    '继续当前编号 ' + task.id + '。上次执行被中断，请基于当前会话已有上下文和工作区里已有的修改继续，不要从头重做。',
    '不要创建后续会话、目标、定时任务或其他代理，默认不要提交或推送。',
    task.evidence ? '验收文件仍需保持存在、非空，并相对首次派发时发生变化：' + task.evidence + '。' : '',
    '完成后简述实际结果、检查与未验证项。仅在完全通过时，最后单独一行原样写 FLOW_DONE ' +
      task.id +
      '。若阻塞或未通过，说明原因，不写完成标记。',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function repairMessage(task, failure) {
  return [
    '自动验收没有通过，当前编号 ' + task.id + ' 还不能记为完成。',
    '请按下面的失败输出修复当前任务（只修必要之处，不要从头重做，也不要放宽或绕过验收标准）：',
    String(failure).slice(0, 5000),
    '修好后重新运行相关检查，并在这轮最后单独一行原样写 FLOW_DONE ' +
      task.id +
      '。若仍无法通过，说明原因，不写完成标记。',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function outcome(events, id) {
  const end = events.findLast((e) => e.type === 'turn/end');
  if (!end || events.findLastIndex((e) => e.type === 'turn/start') > events.lastIndexOf(end)) return 'running';
  if (end.data.reason?.kind !== 'completed') return '会话中止或截断';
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
export function control(q, verb, arg = '') {
  if (verb === 'pause') q.enabled = false;
  else if (verb === 'start') {
    if (!['ready', 'running'].includes(q.phase)) throw Error('请先核对当前状态');
    q.enabled = true;
  } else if (verb === 'retry') {
    if (q.phase !== 'blocked' || arg !== q.tasks[q.cursor]?.id) throw Error('仅可重试被阻塞的当前编号');
    q.phase = 'ready';
    q.enabled = true;
    delete q.error;
    delete q.autoRetry;
  } else throw Error('未知控制命令');
}
export function block(q, reason) {
  q.phase = 'blocked';
  q.enabled = false;
  const text = String(reason);
  q.error = text.length <= 2000 ? text : text.slice(0, 600) + '\n…\n' + text.slice(-1200);
}

export const AUTO_RETRY_LIMIT = 5;
const AUTO_RETRY_DELAYS_MS = [10_000, 60_000, 180_000, 300_000, 600_000];

export function scheduleAutoRecovery(q, wasEnabled, now = Date.now()) {
  if (!wasEnabled || q.workflow !== 't25a' || !q.submit) return false;
  if (!['review', 'verify', 'commit', 'push'].includes(q.submit.stage)) return false;
  const task = q.tasks[q.cursor]?.id;
  if (!task) return false;
  const attempts = (q.autoRetry?.task === task ? q.autoRetry.attempts : 0) + 1;
  if (attempts > AUTO_RETRY_LIMIT) {
    q.autoRetry = { task, attempts: AUTO_RETRY_LIMIT, exhausted: true };
    q.error =
      (q.error || '') + '\n\n自动恢复已连续尝试 ' + AUTO_RETRY_LIMIT + ' 次仍失败，已停止；请排查后再手动重试。';
    return false;
  }
  q.autoRetry = { task, attempts, at: now + AUTO_RETRY_DELAYS_MS[attempts - 1] };
  return true;
}

export function dueAutoRecovery(q, now = Date.now()) {
  if (q.phase !== 'blocked' || !q.autoRetry || q.autoRetry.exhausted) return false;
  if (q.autoRetry.task !== q.tasks[q.cursor]?.id || q.autoRetry.at > now) return false;
  q.phase = 'ready';
  q.enabled = true;
  delete q.error;
  delete q.autoRetry.at;
  return true;
}

export async function step(q, api, save) {
  if (q.phase === 'done' || q.phase === 'blocked') return;
  const task = q.tasks[q.cursor];
  if (q.phase === 'creating') throw Error('上次派发未完成，请检查侧边栏后重试');
  if (q.phase === 'running') {
    const result = await api.outcome(q.session, task.id);
    if (result === 'running') return;
    if (result !== 'done') throw Error(result);
    if (task.evidence && api.evidence(task.evidence) === q.before) throw Error('验收文件没有变化');
    if (task.evidence && !api.evidence(task.evidence)) throw Error('验收文件缺失');
    if (api.after) await api.after(task);
    q.history.push({ id: task.id, session: q.session, finished: Date.now() });
    q.cursor++;
    delete q.autoRetry;
    delete q.session;
    q.phase = q.cursor === q.tasks.length ? 'done' : 'ready';
    if (q.phase === 'done') q.enabled = false;
    save();
    return;
  }
  if (!q.enabled || q.phase !== 'ready' || (await api.busy())) return;
  if (q.session) {
    q.phase = 'creating';
    q.request = randomUUID();
    save();
    const failure = q.submit?.failure;
    await api.resume(q.session, q.request, task, failure ? repairMessage(task, failure) : resumeMessage(task));
    if (failure && q.submit) delete q.submit.failure;
    q.phase = 'running';
    save();
    return;
  }
  q.phase = 'creating';
  q.request = randomUUID();
  q.before = api.evidence(task.evidence);
  save();
  q.session = await api.create(q.request);
  save();
  await api.send(q.session, q.request, task, message(q, task));
  q.phase = 'running';
  save();
}
