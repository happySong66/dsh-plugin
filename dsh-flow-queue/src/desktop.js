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
