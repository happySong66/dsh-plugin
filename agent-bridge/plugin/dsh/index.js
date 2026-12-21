import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { appendImportedTitle, buildHistory, exportMessages } from './history.js';
import { registerSwitchRoutes } from './switch-routes.js';

export const inject = ['agents', 'sessionPersistence', 'workspaceRegistry', 'webServer', 'connection'];

// 安装程序会把命令行程序放到固定目录。优先用绝对路径，避免 DSH 进程 PATH
// 里没有 codex-dsh-bridge 时插件完全收不到消息。
function bridgeExecutable(config) {
  // 显式配置保持原样，可以是要靠 PATH 解析的命令名；只有自动探测的路径才检查存在性。
  if (config.bridgeCommand) return config.bridgeCommand;
  if (process.env.CODEX_DSH_BRIDGE_COMMAND) return process.env.CODEX_DSH_BRIDGE_COMMAND;
  const candidates = [];
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local');
    candidates.push(join(local, 'Programs', 'AgentBridge', 'codex-dsh-bridge.exe'));
    candidates.push(join(local, 'Programs', 'CodexDSHBridge', 'codex-dsh-bridge.exe')); // 兼容旧版安装目录
  } else {
    candidates.push(join(homedir(), '.local', 'bin', 'codex-dsh-bridge'));
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return 'codex-dsh-bridge';
}

function callBridge(executable, args, input, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      args,
      { signal, windowsHide: true, timeout: 10_000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return reject(error);
        try {
          resolve(stdout ? JSON.parse(stdout) : undefined);
        } catch (error) {
          reject(error);
        }
      },
    );
    if (child.stdin) {
      child.stdin.on('error', reject);
      child.stdin.end(input);
    }
  });
}

async function projectPath(cwd) {
  if (!cwd) throw new Error('DSH 会话缺少项目路径');
  const path = await realpath(cwd);
  return process.platform === 'win32' ? path.toLowerCase() : path;
}

// 只在会话关闭后用 DSH 自己的写句柄持久化，避免活 Agent 的回合计数落后。
export async function receive(ctx, target, call) {
  if (ctx.agents.get(target.sessionId)) return;
  const snapshot = await prepareTarget(ctx, target);
  if (!snapshot || (await projectPath(snapshot.header.cwd)) !== target.project) {
    throw new Error('DSH 会话与项目配对不符');
  }
  const endpoint = ['--project', target.project, '--client', 'dsh', '--session', target.sessionId];
  const deliveries = await call(['pending', ...endpoint]);
  if (!deliveries.length && !target.title) return;
  if (ctx.agents.get(target.sessionId)) return;
  const writer = await ctx.sessionPersistence.open(target.sessionId, 'write');
  try {
    const { events } = await writer.read();
    const batch = buildHistory(events, deliveries);
    appendImportedTitle(events, batch, target.title);
    if (batch.length) await writer.append(batch);
    await writer.flush();
    if (batch.length) refreshImportedProjection(ctx, snapshot.header, [...events, ...batch]);
  } finally {
    await writer.close();
  }
  if (deliveries.length) await call(['ack', ...endpoint], JSON.stringify(deliveries.map(({ id }) => id)));
  if (target.title) await call(['ack-dsh-title', '--token', target.token]);
}

function refreshImportedProjection(ctx, header, events) {
  if (header.isSeeded) return;
  try {
    ctx.get?.('sessionProjectionCache')?.coldSnapshot(header, 0, events);
  } catch (error) {
    ctx.logger('codex-dsh-bridge').warn('无法预热交接会话的侧栏信息：%s', error.message);
  }
}

function mergeTitleTarget(targets, navigation) {
  if (!navigation?.title) return targets;
  const otherTargets = targets.filter(
    (target) => target.sessionId !== navigation.sessionId || target.project !== navigation.project,
  );
  return [...otherTargets, navigation];
}

async function prepareTarget(ctx, target) {
  const stored = await ctx.sessionPersistence.stat(target.sessionId);
  if (stored || !/^session-bridge-[a-f0-9]{32}$/.test(target.sessionId)) return stored;

  const cwd = await realpath(target.project);
  const header = { version: 4, id: target.sessionId, cwd, createdAt: Date.now(), isSeeded: false };
  const workspace = await ctx.workspaceRegistry.create(cwd);
  const handle = await ctx.sessionPersistence.create(header);
  try {
    await handle.flush();
  } finally {
    await handle.close();
  }
  await workspace.attachSession(target.sessionId);
  return { header };
}

// 反向只导出 DSH 原有消息，桥接导入的消息 ID 不会被回传。
export async function send(ctx, target, call) {
  const snapshot = await ctx.sessionPersistence.stat(target.sessionId);
  if (!snapshot || (await projectPath(snapshot.header.cwd)) !== target.project) {
    throw new Error('DSH 导出会话与项目配对不符');
  }
  await stageDSH(ctx, target, call);
  await call(['finish-dsh-export', '--project', target.project, '--id', String(target.id)]);
}

async function stageDSH(ctx, target, call, to) {
  const live = ctx.agents.get(target.sessionId);
  if (live && live.status !== 'idle') throw new Error('请等这轮 DSH 回复完成后再切换');
  if (live) await ctx.sessionPersistence.flush();
  const reader = await ctx.sessionPersistence.open(target.sessionId, 'read');
  let events;
  try {
    ({ events } = await reader.read());
  } finally {
    await reader.close();
  }
  const endpoint = ['--project', target.project, '--client', 'dsh', '--session', target.sessionId];
  const args = to ? ['stage', ...endpoint, '--to', to] : ['stage', ...endpoint];
  await call(args, JSON.stringify(exportMessages(events)));
}

export function apply(ctx, config = {}) {
  const executable = bridgeExecutable(config);
  const logger = ctx.logger('codex-dsh-bridge');
  ctx.effect(() => {
    const abort = new AbortController();
    const call = (args, input) => callBridge(executable, args, input, abort.signal);
    let timer;
    let lastError = '';
    const tick = async () => {
      try {
        const targets = mergeTitleTarget(await call(['inbox', '--client', 'dsh']), await call(['dsh-target']));
        let failure = '';
        for (const target of targets) {
          if (abort.signal.aborted) return;
          try {
            await receive(ctx, target, call);
          } catch (error) {
            failure = error.message;
          }
        }
        const requests = await call(['dsh-exports']);
        for (const target of requests) {
          if (abort.signal.aborted) return;
          try {
            await send(ctx, target, call);
          } catch (error) {
            failure = error.message;
          }
        }
        if (failure && failure !== lastError) logger.warn('Codex 交接仍在等待接收：%s', failure);
        lastError = failure;
      } catch (error) {
        if (!abort.signal.aborted && error.message !== lastError)
          logger.warn('无法读取 Codex 交接账本：%s', error.message);
        lastError = error.message;
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(tick, 2500);
      }
    };
    timer = setTimeout(tick, 0);
    const switchToWorkbuddy = async (sessionId) => {
      const snapshot = await ctx.sessionPersistence.stat(sessionId);
      const project = await projectPath(snapshot?.header.cwd);
      await call(['match-workbuddy', '--project', project, '--client', 'dsh', '--session', sessionId]);
      await stageDSH(ctx, { project, sessionId }, call, 'workbuddy');
      await call(['switch-workbuddy', '--project', project, '--client', 'dsh', '--session', sessionId]);
    };
    const removeRoutes = registerSwitchRoutes(
      ctx,
      call,
      async (sessionId) => {
        const snapshot = await ctx.sessionPersistence.stat(sessionId);
        const project = await projectPath(snapshot?.header.cwd);
        await call(['match-codex', '--project', project, '--session', sessionId]);
        await stageDSH(ctx, { project, sessionId }, call);
        await call(['open-codex', '--project', project, '--session', sessionId]);
      },
      switchToWorkbuddy,
    );
    return () => {
      removeRoutes();
      abort.abort();
      clearTimeout(timer);
    };
  });
}
