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
) {
  ctx.permissionPresets.setPreset({ sessionId, preset: permission });
  await ctx.sessionController.rename({ sessionId, title, requestId: id + '-title' }, signal);
  signal.throwIfAborted();
  if (modelSelection) {
    const agent = ctx.agents.get(sessionId);
    if (!agent || !agent.model) throw Error('新会话尚未载入，无法设置模型');
    const llm = ctx.get('llm');
    if (llm?.resolveCallConfig) await llm.resolveCallConfig(modelSelection);
    agent.model.select(modelSelection);
  }
  const reply = await ctx.sessionController.prompt(
    {
      sessionId,
      requestId: id + '-prompt',
      content: [{ type: 'text', text: prompt }],
    },
    signal,
  );
  if (!reply?.accepted) throw Error('DSH 未确认接收');
}

export async function resume(ctx, sessionId, id, prompt, signal) {
  const reply = await ctx.sessionController.prompt(
    {
      sessionId,
      requestId: id + '-prompt',
      content: [{ type: 'text', text: prompt }],
    },
    signal,
  );
  if (!reply?.accepted) throw Error('DSH 未确认接收');
}
