// Native port of the retired personal-flow-rust T25A scheduler.
// The queue state, dispatch and session lifecycle stay in the plugin; this
// module owns the project-specific task order and post-session review.
import fs from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const GROUPS = JSON.parse(fs.readFileSync(new URL('./t25a-plan.json', import.meta.url), 'utf8'));

export const taskTitles = {};
for (const [parent, sub] of Object.entries(GROUPS)) {
  for (const [key, title] of Object.entries(sub)) taskTitles[parent + '-' + key] = title;
  taskTitles[parent + '-accept'] = '父任务验收与交接';
}
export const stageOrder = Object.keys(taskTitles);

function fail(message) {
  throw Error(message);
}

export function board(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const match = /^- \[([ x])\] \[(A\d\d)\]/.exec(line);
    if (match) out.push({ done: match[1] === 'x', id: match[2] });
  }
  return out;
}

function pending(boardValue) {
  return boardValue.filter((item) => !item.done).map((item) => item.id);
}

export function choose(boardValue, done) {
  if (boardValue.length !== 34 || new Set(boardValue.map((item) => item.id)).size !== 34) fail('审计索引异常');
  if (done.join('\0') !== stageOrder.slice(0, done.length).join('\0')) fail('进度与计划不一致');
  const rest = pending(boardValue);
  if (rest.length && done.length) fail('已验收审计被重新打开');
  if (rest.length) return rest[0];
  return done.length < stageOrder.length ? stageOrder[done.length] : '';
}

export function record(k) {
  return 'tasks/status-history/' + (k.startsWith('A') ? 'T25A-' : '') + k + '.md';
}

export function valid(oldText, newText, k) {
  const old = board(oldText);
  return (
    old.length === 34 &&
    pending(old)[0] === k &&
    newText === oldText.replace('- [ ] [' + k + ']', '- [x] [' + k + ']', 1)
  );
}

export function prompt(k, currentBoard) {
  const audit = k.startsWith('A');
  let parent, next, scope;
  if (audit) {
    parent = 'T25A';
    next = choose(
      currentBoard.map((item) => ({ ...item, done: item.id === k ? true : item.done })),
      [],
    );
    scope = `只读本项卡 tasks/T25A/${k}.md 及必要源码与对应测试。通过后只将 tasks/T25A.md 的 ${k} 复选框改为 [x]，其余字符不改。`;
  } else {
    parent = k.split('-')[0];
    const index = stageOrder.indexOf(k);
    next = index + 1 < stageOrder.length ? stageOrder[index + 1] : 'STOP（T39 完成，不进入 T40）';
    const ids = Object.keys(taskTitles).filter((id) => id.startsWith(parent + '-'));
    scope = `本阶段顺序 ${ids.join(' → ')}。本会话仅做 ${k} ${taskTitles[k]}。不得修改任务卡、计划或审计索引。`;
    if (k.endsWith('-accept')) {
      scope +=
        '单独验收。按父卡每条验收要求核对代码、测试及已提交记录，按需定位，不要全量读取历史。记录逐项证据、平台限制和剩余风险，不修改实现。若存在缺口或硬性验收未通过，标 BLOCKED 停止。';
      if (parent === 'T25A') scope += '复核34项勾选和回归结果，包含拆分前 status-history/README.md 中的历史项。';
    } else {
      scope += '覆盖本子项对应的后端、适配、契约及卡片要求的界面。仅在本项范围修改，父项保持进行中。';
    }
  }
  return `个人工作流迁移 ${k}。仅在 personal-flow-rust 工作。每次只完成这一项就退出，调度器另开新会话，不自行创建目标、子会话或调度。下一步 ${next} 仅作指针，本次不执行。
先读 AGENTS.md、tasks/STATUS.md、docs/rust.md、tasks/${parent}.md 和 PLAN 中本项依赖。${scope}
先核对旧 Go 基线及当前 HEAD。旧仓库只读，沿实际调用链复核。遵守卡片修改范围和安全限制，跳过 T36 及全部助手功能。只用临时目录、合成数据和本地假服务，不访问真实工作空间、凭据或远程业务服务，不发送消息，不改变系统设置，不启动真实自启或迁移。不要削弱测试、安全校验和平台限制。
实施前先列对应 Go 用例和验收点，先红后绿，按仓库规范完成相关测试和工作区检查。有必要时仅按卡片允许修改依赖及锁文件。只记录日志摘要、失败片段，避免反复全量读取。不要 git add、提交或推送，由调度器统一验收后处理。
验收通过后更新 tasks/STATUS.md 短指针到 ${next}，追加一行含相对链接 ${record(k).slice(6)}。新建 ${record(k)}，首行严格写 # ${k} DONE，其后按模板记录范围、基线、行为差异、实际命令和结果、未运行平台、风险和交接。未通过则禁止写 DONE，记录 BLOCKED 与阻塞原因后退出。接近12万输入或80步时及时交接，不能以占位、未验证或缩小范围冒充完成。`;
}

function auditTitle(text, k) {
  const line = text.split(/\r?\n/).find((row) => new RegExp('^- \\[[ x]\\] \\[' + k + '\\]').test(row));
  if (!line) fail('缺少审计项 ' + k);
  const cut = line.split(' · ');
  return cut.length > 1 ? cut.slice(1).join(' · ').trim() : k;
}

/** Build the remaining queue from T25A.md plus the T26–T39 stage order. */
export function buildTasks(root) {
  const text = fs.readFileSync(path.join(root, 'tasks/T25A.md'), 'utf8');
  let current = board(text);
  if (current.length !== 34 || new Set(current.map((item) => item.id)).size !== 34) fail('T25A 审计索引异常');
  const tasks = [];
  for (const k of pending(current)) {
    tasks.push({ id: k, title: auditTitle(text, k), prompt: prompt(k, current), evidence: record(k) });
    current = current.map((item) => (item.id === k ? { ...item, done: true } : item));
  }
  for (const k of stageOrder) {
    tasks.push({ id: k, title: taskTitles[k], prompt: prompt(k, current), evidence: record(k) });
  }
  return { tasks, rules: '' };
}

export function allowed(p, k) {
  if (p.includes('..') || !/^[\w./-]+$/.test(p)) return false;
  if (p === 'tasks/STATUS.md' || p === record(k)) return true;
  if (
    k.startsWith('A') &&
    (/^tasks\/status-history\/\d{3}-T25A-A\d\d\.md$/.test(p) || p === 'tasks/status-history/README.md')
  )
    return true;
  if (k.endsWith('-accept')) return false;
  if (p === 'tasks/T25A.md') return k.startsWith('A');
  if (/(^|\/)(assistant|assistant_ai|ai_assistant)([./_-]|$)/i.test(p)) return false;
  if (p === 'Cargo.toml' || p === 'Cargo.lock' || /^crates\/pf-[a-z0-9-]+\/Cargo\.toml$/.test(p)) return true;
  if (/^crates\/pf-[a-z0-9-]+\/(src|tests)\/[\w./-]+\.(rs|sql|json|csv|tsv|txt)$/.test(p)) return true;
  if (
    k.startsWith('T28-') &&
    (p === 'docs/js-engine.md' || /^apps\/js-worker\/(Cargo\.toml|(?:src|tests)\/[\w./-]+\.(?:rs|js|json))$/.test(p))
  )
    return true;
  if (k.startsWith('T33-') && /^tests\/fixtures\/[\w./-]+\.(json|tsv|csv)$/.test(p)) return true;
  if (k.startsWith('A') || ['T33', 'T34', 'T35', 'T37', 'T38', 'T39'].includes(k.slice(0, 3))) {
    return /^apps\/desktop\/(?:src-tauri\/(?:Cargo\.toml|(?:src|tests)\/[\w./-]+\.rs)|ui\/(?:package(?:-lock)?\.json|(?:src|tests)\/[\w./-]+\.(?:ts|tsx|vue|css|json)))$/.test(
      p,
    );
  }
  return false;
}

function childEnv() {
  const extra = [
    path.join(homedir(), '.cargo', 'bin'),
    path.join(homedir(), '.nvm/versions/node/v26.15.0/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ];
  return {
    ...process.env,
    PATH: [process.env.PATH, ...extra].filter(Boolean).join(':'),
    GIT_TERMINAL_PROMPT: '0',
    GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o ConnectTimeout=12',
    SPLASH_LOCAL_API_KEY: process.env.SPLASH_LOCAL_API_KEY || 'local',
    CARGO_BUILD_JOBS: process.env.CARGO_BUILD_JOBS || '2',
  };
}

async function run(command, args, { cwd, signal, timeout = 30 * 60 * 1000, env = {} } = {}) {
  try {
    const result = await execFileAsync(command, args, {
      cwd,
      signal,
      timeout,
      env: { ...childEnv(), ...env },
      maxBuffer: 32 * 1024 * 1024,
      encoding: 'utf8',
    });
    return result.stdout;
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    const tail = [error.stdout, error.stderr].filter(Boolean).join('\n').slice(-1800);
    throw Error(
      `命令失败：${command} ${args.join(' ')}` +
        (error.code !== undefined ? `（退出码 ${error.code}）` : '') +
        (tail ? '\n' + tail : ''),
    );
  }
}

function git(root, args, signal) {
  return run('git', ['--no-optional-locks', ...args], { cwd: root, signal });
}
async function gitOut(root, args, signal) {
  return (await git(root, args, signal)).trim();
}
const gitLines = (value) => value.split(/\r?\n/).filter(Boolean);

async function changes(root, signal) {
  const tracked = await git(root, ['diff', '--name-only', '-z', 'HEAD'], signal);
  const others = await git(root, ['ls-files', '-z', '--others', '--exclude-standard'], signal);
  return (tracked + '\0' + others).split('\0').filter(Boolean).sort();
}

function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export async function review(root, k, nextId, signal) {
  const files = await changes(root, signal);
  const old = await gitOut(root, ['show', 'HEAD:tasks/T25A.md'], signal);
  let rec = record(k);
  if (k.startsWith('A')) {
    const matches = files.filter((x) => x.startsWith('tasks/status-history/') && x.endsWith('T25A-' + k + '.md'));
    if (matches.length !== 1) fail('审计记录必须唯一且新增');
    rec = matches[0];
    const tracked = await git(root, ['ls-files', '--', rec], signal);
    if (tracked.trim()) fail('审计记录必须唯一且新增');
    const index = 'tasks/status-history/README.md';
    if (files.includes(index)) {
      const before = gitLines(await gitOut(root, ['show', 'HEAD:' + index], signal));
      const after = gitLines(fs.readFileSync(path.join(root, index), 'utf8').trim());
      const appended =
        after.length === before.length + 1 &&
        after.some(
          (row, i) =>
            row.includes(rec.split('/').at(-1)) && sameList([...after.slice(0, i), ...after.slice(i + 1)], before),
        );
      if (!appended) fail('历史索引仅允许追加本项链接');
    }
  }
  if (
    !files.includes(rec) ||
    !files.includes('tasks/STATUS.md') ||
    !fs.readFileSync(path.join(root, 'tasks/STATUS.md'), 'utf8').includes(rec.slice(6))
  )
    fail('缺少交接记录或链接');
  if (k.startsWith('A')) {
    if (
      !files.includes('tasks/T25A.md') ||
      !valid(old, fs.readFileSync(path.join(root, 'tasks/T25A.md'), 'utf8').trim(), k)
    )
      fail('审计勾选不符');
  } else {
    const note = fs.readFileSync(path.join(root, rec), 'utf8').trim();
    if (note.split(/\r?\n/)[0] !== '# ' + k + ' DONE' || note.length <= 100 || note.includes('BLOCKED'))
      fail('缺少验收记录或存在阻塞');
    if ((await git(root, ['ls-files', '--', rec], signal)).trim()) fail('禁止覆盖历史');
    const pointer = fs.readFileSync(path.join(root, 'tasks/STATUS.md'), 'utf8').split(/\r?\n/)[2] || '';
    if (!pointer.includes(nextId || 'STOP')) fail('指针未对准下一子项');
    if (k.endsWith('-accept')) {
      const prefix = k.slice(0, k.indexOf('-') + 1);
      for (const sub of stageOrder) {
        if (sub.startsWith(prefix) && sub !== k) {
          const content = await git(root, ['show', 'HEAD:' + record(sub)], signal);
          if (!content.startsWith('# ' + sub + ' DONE')) fail('缺少子项记录 ' + sub);
        }
      }
      return files;
    }
  }
  if (!files.every((p) => allowed(p, k))) fail('含范围外文件、删除或链接，请复核');
  for (const p of files) {
    const stat = fs.lstatSync(path.join(root, p));
    if (!stat.isFile() || stat.isSymbolicLink()) fail('含范围外文件、删除或链接，请复核');
  }
  if ((await gitOut(root, ['diff', '--cached', '--name-only'], signal)).trim()) fail('暂存区已有内容');
  let hasTest = false;
  for (const p of files) {
    if (p.startsWith('tasks/')) continue;
    if (p.includes('/tests/') || p.includes('.test.') || p.includes('.spec.')) {
      hasTest = true;
      break;
    }
    const diff = await git(root, ['diff', 'HEAD', '--', p], signal);
    if (/^\+.*(?:#\[(?:tokio::)?test|\b(?:it|test|describe)\()/m.test(diff)) {
      hasTest = true;
      break;
    }
  }
  if (!hasTest) fail('缺少回归测试');
  return files;
}

export async function verify(root, k, files, signal, runCommand = run) {
  const commands = [
    ['cargo', ['fmt', '--all', '--', '--check']],
    ['cargo', ['check', '--workspace', '--locked', '--offline']],
    ['cargo', ['clippy', '--workspace', '--all-targets', '--locked', '--offline', '--', '-D', 'warnings']],
    ['cargo', ['test', '--workspace', '--locked', '--offline']],
  ];
  const uiDir = path.join(root, 'apps/desktop/ui');
  const needsNpm =
    (k.endsWith('-accept') && ['T33', 'T34', 'T35', 'T37', 'T38', 'T39'].includes(k.slice(0, 3))) ||
    files.some((x) => x.startsWith('apps/desktop/ui/'));
  if (needsNpm) {
    commands.push(
      ['npm', ['run', 'typecheck']],
      ['npm', ['test', '--', '--maxWorkers=1', '--minWorkers=1']],
      ['npm', ['run', 'build']],
    );
  }
  let retriedTest = false;
  for (const [cmd, args] of commands) {
    const options = { cwd: cmd === 'npm' ? uiDir : root, signal };
    try {
      await runCommand(cmd, args, options);
    } catch (error) {
      // 项目测试里可能存在依赖并发时序的偶发失败：首次失败时用单线程复验一次，
      // 仍失败才交回给队列。只重试 cargo test，不改项目源码或测试断言。
      if (error?.name === 'AbortError' || cmd !== 'cargo' || args[0] !== 'test') throw error;
      await runCommand(cmd, args, { ...options, env: { RUST_TEST_THREADS: '1' } });
      retriedTest = true;
    }
  }
  return retriedTest;
}

export async function afterTask(q, task, { save, signal }) {
  const root = q.root;
  const k = task.id;
  if (!q.submit || q.submit.index !== q.cursor) {
    q.submit = {
      index: q.cursor,
      task: k,
      stage: 'review',
      headBefore: await gitOut(root, ['rev-parse', 'HEAD'], signal),
    };
    save();
  }
  const state = q.submit;
  if (state.stage === 'review') {
    state.files = await review(root, k, q.tasks[q.cursor + 1]?.id || 'STOP', signal);
    state.stage = 'verify';
    save();
  }
  if (state.stage === 'verify') {
    if (await verify(root, k, state.files, signal)) {
      state.flakyTestRetry = true;
      save();
    }
    if (!sameList(await changes(root, signal), state.files)) fail('检查期间工作区发生变化');
    state.stage = 'commit';
    save();
  }
  if (state.stage === 'commit') {
    const head = await gitOut(root, ['rev-parse', 'HEAD'], signal);
    if (head === state.headBefore) {
      await git(root, ['add', '--', ...state.files], signal);
      await git(root, ['diff', '--cached', '--check'], signal);
      const staged = (await git(root, ['diff', '--cached', '--name-only', '-z'], signal))
        .split('\0')
        .filter(Boolean)
        .sort();
      if (!sameList(staged, state.files)) fail('暂存内容变化');
      const message = (k.startsWith('A') ? 'T25A-' : '') + k + ': ' + task.title;
      await git(root, ['commit', '-m', message, '--', ...state.files], signal);
    }
    state.stage = 'push';
    save();
  }
  if (state.stage === 'push') {
    const head = await gitOut(root, ['rev-parse', 'HEAD'], signal);
    const remoteLine = await gitOut(root, ['ls-remote', 'origin', 'refs/heads/main'], signal);
    if (remoteLine.split(/\s+/)[0] !== head) await git(root, ['push', 'origin', 'HEAD:refs/heads/main'], signal);
    const after = await gitOut(root, ['ls-remote', 'origin', 'refs/heads/main'], signal);
    if (after.split(/\s+/)[0] !== head) fail('推送未确认');
    state.stage = 'done';
    save();
  }
}
