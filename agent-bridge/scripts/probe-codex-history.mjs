import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createInterface } from 'node:readline';

const home = await mkdtemp(join(tmpdir(), 'codex-bridge-poc-'));
const child = spawn('codex', ['app-server', '--listen', 'stdio://'], {
  env: { ...process.env, CODEX_HOME: home },
  stdio: ['pipe', 'pipe', 'inherit'],
});
const closed = once(child, 'close');
const lines = createInterface({ input: child.stdout });
const output = lines[Symbol.asyncIterator]();
const timeout = setTimeout(() => child.kill(), 20_000);
let nextId = 0;

async function call(method, params = {}) {
  const id = ++nextId;
  child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
  for (;;) {
    const line = await output.next();
    if (line.done) throw new Error(`Codex app-server 在 ${method} 响应前退出`);
    const response = JSON.parse(line.value);
    if (response.id !== id) continue;
    if (response.error) throw new Error(`${method}: ${response.error.message}`);
    return response.result;
  }
}

try {
  await Promise.race([once(child, 'spawn'), closed]);
  await call('initialize', {
    clientInfo: { name: 'codex-dsh-bridge-poc', version: '0.1.0' },
    capabilities: { experimentalApi: true },
  });
  child.stdin.write('{"method":"initialized","params":{}}\n');
  const { thread } = await call('thread/start', { cwd: process.cwd() });
  const marker = 'codex-dsh-bridge-history-probe';
  const target = { threadId: thread.id };
  await call('thread/inject_items', {
    ...target,
    items: [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: marker + '-user' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: marker + '-assistant' }] },
    ],
  });

  const history = {};
  for (const method of ['thread/turns/list', 'thread/items/list', 'thread/timeline/list']) {
    try {
      const result = await call(method, target);
      history[method] = { records: result.data.length, containsProbe: JSON.stringify(result.data).includes(marker) };
    } catch (error) {
      history[method] = { error: error.message };
    }
  }
  const rollout = await readFile(thread.path, 'utf8');
  const persisted = rollout.includes(marker + '-user') && rollout.includes(marker + '-assistant');
  console.log(JSON.stringify({ injectAccepted: true, rawHistoryContainsBothMessages: persisted, history }, null, 2));
} finally {
  clearTimeout(timeout);
  lines.close();
  child.stdin.end();
  child.kill();
  await closed.catch(() => {});
  await rm(home, { recursive: true, force: true, maxRetries: 5 });
}
