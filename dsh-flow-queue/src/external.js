// Optional local producer. Its own process owns validation, commits and retries.
import fs from 'node:fs';
import path from 'node:path';
import { create, send } from './desktop.js';
export async function deliver(ctx, cfg, signal, write) {
  const { directory, workspaceId, root, modelSelection } = cfg;
  const file = (n) => path.join(directory, n);
  const ws = ctx.workspaceRegistry.get(workspaceId);
  if (!ws || ws.path !== root) throw Error('外部队列工作区不匹配');
  write(file('host.json'), { pid: process.pid, time: Date.now(), workspace: workspaceId });
  if (!fs.existsSync(file('dispatch.json')) || fs.existsSync(file('PAUSE'))) return;
  fs.renameSync(file('dispatch.json'), file('inflight.json'));
  let id, sessionId;
  try {
    const req = JSON.parse(fs.readFileSync(file('inflight.json'), 'utf8'));
    const state = JSON.parse(fs.readFileSync(file('state.json'), 'utf8'));
    id = req.id;
    if (
      !/^[a-f0-9]{32}$/.test(id) ||
      state.phase !== 'dispatch' ||
      state.request !== id ||
      state.item !== req.item ||
      !Number.isFinite(req.time) ||
      Math.abs(Date.now() - req.time) > 120000 ||
      !req.prompt.startsWith(cfg.prefix + req.item + '。')
    )
      throw Error('请求失效或任务编号不一致');
    sessionId = await create(ctx, ws, id, signal);
    write(file('delivery.json'), { id, sessionId, status: 'created' });
    if (fs.existsSync(file('PAUSE'))) throw Error('已暂停');
    await send(ctx, sessionId, id, req.title, req.prompt, signal, modelSelection);
    write(file('delivery.json'), { id, sessionId, status: 'sent' });
  } catch (e) {
    write(file('delivery.json'), { id, sessionId, status: 'error', error: String(e).slice(0, 250) });
  }
}
