import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

function bridgeExecutable() {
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

function switchTarget(prompt) {
  const compact = String(prompt ?? '')
    .toLowerCase()
    .replace(/\s+/gu, '');
  if (compact === '切到dsh' || compact === '切换到dsh') return 'dsh';
  if (compact === '切回codex' || compact === '切到codex' || compact === '切换到codex') return 'codex';
  return '';
}

function runBridge(executable, args) {
  return new Promise((resolve, reject) => {
    execFile(executable, args, { windowsHide: true, timeout: 15_000 }, (error, stdout, stderr) => {
      if (error) {
        const detail = String(stderr || error.message).trim();
        reject(new Error(detail || error.message));
        return;
      }
      resolve(stdout);
    });
  });
}

async function readInput() {
  let text = '';
  for await (const chunk of process.stdin) text += chunk.toString();
  if (!text.trim()) return {};
  return JSON.parse(text);
}

const input = await readInput().catch(() => ({}));
const target = switchTarget(input.prompt);
if (!target) {
  process.stdout.write('{}\n');
  process.exit(0);
}
const sessionId = input.session_id || process.env.CODEBUDDY_SESSION_ID || process.env.CLAUDE_SESSION_ID || '';
const cwd = input.cwd || process.env.CODEBUDDY_PROJECT_DIR || process.cwd();
if (!sessionId) {
  process.stdout.write(
    `${JSON.stringify({ decision: 'block', reason: '找不到当前 WorkBuddy 会话 ID，无法切换。' })}\n`,
  );
  process.exit(0);
}
const action = target === 'dsh' ? 'switch-dsh' : 'switch-codex';
try {
  await runBridge(bridgeExecutable(), [action, '--client', 'workbuddy', '--project', cwd, '--session', sessionId]);
  const label = target === 'dsh' ? 'DSH' : 'Codex';
  process.stdout.write(
    `${JSON.stringify({ decision: 'block', reason: `已把当前 WorkBuddy 聊天切换到 ${label}。` })}\n`,
  );
} catch (error) {
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: `切换失败：${error.message}` })}\n`);
}
