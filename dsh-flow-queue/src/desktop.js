export async function create(ctx, ws, id, signal) {
  const { sessionId } = await ctx.sessionController.create(
    { workspaceId: ws.id, agentPreset: 'standard', requestId: id + '-create' },
    signal,
  );
  if (!sessionId) throw Error('DSH 未返回会话 ID');
  return sessionId;
}
export async function send(
  ctx,
  sessionId,
  id,
  title,
  prompt,
  signal,
  modelSelection,
  permission = 'danger-full-access',
  checkpoint,
) {
  ctx.permissionPresets.setPreset({ sessionId, preset: permission });
  await ctx.sessionController.rename({ sessionId, title, requestId: id + '-title' }, signal);
  signal.throwIfAborted();
  if (modelSelection) {
    const agent = ctx.agents.get(sessionId);
    if (!agent || !agent.model) throw Error('新会话尚未载入，无法设置模型');
    const llm = ctx.get('llm');
    if (llm?.resolveCallConfig) await llm.resolveCallConfig(modelSelection);
    signal.throwIfAborted();
    await agent.model.select(modelSelection);
  }
  return resume(ctx, sessionId, id, prompt, signal, checkpoint);
}

export async function resume(ctx, sessionId, id, prompt, signal, checkpoint) {
  signal.throwIfAborted();
  await checkpoint?.(signal);
  signal.throwIfAborted();
  const reply = await ctx.sessionController.prompt(
    {
      sessionId,
      requestId: id + '-prompt',
      mode: 'queue',
      content: [{ type: 'text', text: prompt }],
    },
    signal,
  );
  if (!reply?.accepted) throw Object.assign(Error('DSH 未确认接收'), { rejected: reply?.accepted === false });
}

export function occupied(agent) {
  return agent.status === 'running' || Boolean(agent.inbox?.nextTurn?.length || agent.inbox?.nextStep?.length);
}

export async function readSession(ctx, sessionId, from = 0, signal) {
  const agent = ctx.agents.get(sessionId);
  if (agent) {
    const s = agent.session;
    const seq = s.seq;
    const events = await s.readEvents(Math.max(from, seq - 200), seq);
    return { events, seq, active: occupied(agent) };
  }
  const controller = ctx.sessionController;
  const read = controller.events || controller.page;
  if (!read) throw Object.assign(Error('原会话未载入，暂时无法核实状态'), { unloaded: true });
  const page = await read.call(controller, { address: { kind: 'session', sessionId }, maxMessages: 24 }, signal);
  const events = page.records.map((x) => x.event).filter(Boolean);
  return { events: events.filter((e) => e.seq >= from), seq: (events.at(-1)?.seq ?? -1) + 1, active: false };
}

// Host state exposes pendingInput ('approval' | 'question' | 'other') without starting a turn.
export async function readState(ctx, sessionId, signal) {
  const controller = ctx.sessionController;
  if (typeof controller?.state !== 'function') return null;
  const state = await controller.state({ sessionId }, signal);
  if (!state || typeof state !== 'object') return null;
  return {
    active: Boolean(state.active),
    running: Boolean(state.running),
    queue: Array.isArray(state.queue) ? state.queue : [],
    pendingInput: Array.isArray(state.pendingInput) ? state.pendingInput : [],
    cursor: state.cursor,
  };
}

// Request the host to cancel the active turn. Local request timeouts never imply the model stopped:
// callers must keep observing until the host reports the turn idle.
export async function cancel(ctx, sessionId, signal) {
  const controller = ctx.sessionController;
  if (typeof controller?.cancel !== 'function')
    throw Object.assign(Error('宿主不支持停止当前会话'), { code: 'cancel/unavailable' });
  const reply = await controller.cancel({ sessionId }, signal);
  if (reply && reply.accepted === false) throw Error('宿主未接受停止请求');
  return true;
}

export function currentModel(ctx, sessionId) {
  const agent = ctx.agents.get(sessionId);
  const current = agent?.model?.current?.();
  if (!current || !current.provider || !current.model) return null;
  return {
    provider: current.provider,
    model: current.model,
    ...(current.reasoningEffort ? { reasoningEffort: current.reasoningEffort } : {}),
  };
}

// Per-turn tool removal via the agent-scoped tool registry. Returns { mode, release }.
// When the host cannot restrict tools (cold agent, missing tools service or rejected filter),
// callers fall back to prompt-only wording and surface that degradation.
export function restrictTools(ctx, sessionId) {
  const agent = ctx.agents.get(sessionId);
  const tools = agent?.ctx?.tools;
  if (!agent || !tools || typeof tools.restrict !== 'function') return { mode: 'prompt-only', release() {} };
  let names = [];
  try {
    if (typeof tools.names === 'function') {
      const info = tools.names(agent);
      names = [...(info?.restrictable ?? [])];
    } else if (typeof tools.getAll === 'function') {
      names = (tools.getAll(agent) || []).map((tool) => tool.name);
    }
  } catch {
    return { mode: 'prompt-only', release() {} };
  }
  // The host reserves run_code/cua_run_code and may keep them outside `restrictable`.
  // Never deny them here. `enforced` means these deniable tools were restricted, not that no tool remains.
  names = [
    ...new Set(
      names.filter((name) => typeof name === 'string' && name && name !== 'run_code' && name !== 'cua_run_code'),
    ),
  ];
  if (!names.length) return { mode: 'enforced', release() {} };
  try {
    const release = tools.restrict({ deny: names });
    return { mode: 'enforced', release };
  } catch {
    return { mode: 'prompt-only', release() {} };
  }
}

export async function bounded(parent, operation, ms = 60000) {
  const local = new AbortController();
  const signal = AbortSignal.any([parent, local.signal]);
  signal.throwIfAborted();
  const timer = setTimeout(() => local.abort(Error('DSH 操作超时')), ms);
  let abort;
  try {
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
    });
    return await Promise.race([operation(signal), cancelled]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}
