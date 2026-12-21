<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">⇄</div>
        <div>
          <div class="brand-title">AgentBridge</div>
          <div class="brand-sub">Codex · DSH · WorkBuddy</div>
        </div>
      </div>

      <div class="source-tabs">
        <button class="source-tab" :class="{ active: source === 'codex' }" @click="switchSource('codex')">Codex</button>
        <button class="source-tab" :class="{ active: source === 'workbuddy' }" @click="switchSource('workbuddy')">
          WorkBuddy
        </button>
      </div>

      <div class="search-row">
        <input
          v-if="source === 'codex'"
          v-model="keyword"
          class="search"
          placeholder="搜索会话标题或消息…"
          @keyup.enter="runSearch"
        />
        <div v-else class="search-hint">本机 WorkBuddy 会话</div>
        <button v-if="source === 'codex'" class="icon-btn" title="搜索" @click="runSearch">⌕</button>
        <button class="icon-btn" title="刷新" @click="loadTree">↻</button>
      </div>

      <div class="tree-head">
        <span>项目 / 会话</span>
        <span class="count">{{ projectCount }} 个项目</span>
      </div>

      <div v-if="loading" class="empty">正在读取 {{ source === 'codex' ? 'Codex' : 'WorkBuddy' }} 会话…</div>
      <div v-else-if="treeError" class="empty error">{{ treeError }}</div>
      <div v-else-if="isSearching" class="tree">
        <div class="search-head">
          <span>搜索结果 · {{ hits.length }}</span>
          <button class="link" @click="clearSearch">返回会话树</button>
        </div>
        <button v-for="(hit, i) in hits" :key="i" class="hit" @click="openHit(hit)">
          <div class="hit-title">{{ hit.title }}</div>
          <div class="hit-text">{{ hit.text }}</div>
          <div class="hit-meta">{{ shortPath(hit.project) }} · {{ hit.role }}</div>
        </button>
        <div v-if="hits.length === 0" class="empty">没有匹配的会话</div>
      </div>
      <div v-else class="tree">
        <div v-for="project in tree" :key="project.path" class="project">
          <button class="project-row" @click="toggleProject(project.path)">
            <span class="arrow">{{ expanded.has(project.path) ? '▾' : '▸' }}</span>
            <span class="folder">▣</span>
            <span class="project-name">{{ project.name }}</span>
            <span class="badge">{{ project.chats?.length ?? 0 }}</span>
          </button>
          <div v-if="expanded.has(project.path)" class="chats">
            <button
              v-for="chat in project.chats ?? []"
              :key="chat.id"
              class="chat-row"
              :class="{ active: selected?.id === chat.id }"
              @click="selectChat(chat)"
            >
              <span class="dot" :class="{ paired: chat.paired }"></span>
              <span class="chat-title">{{ chat.title }}</span>
              <span v-if="chat.paired" class="tag">已配对</span>
            </button>
          </div>
        </div>
        <div v-if="tree.length === 0" class="empty">还没有 {{ source === 'codex' ? 'Codex' : 'WorkBuddy' }} 会话</div>
      </div>

      <div v-if="launch.supported" class="launch-box">
        <div class="launch-state">
          <span class="dot" :class="{ paired: launch.installed }"></span>
          <span>{{ launch.installed ? '快速唤起已安装' : '快速唤起未安装' }}</span>
        </div>
        <div class="launch-hint">{{ launch.hint }}</div>
        <div class="launch-actions">
          <button class="small primary" @click="installLaunch">安装 / 重装</button>
          <button class="small" @click="uninstallLaunch">卸载</button>
        </div>
      </div>
    </aside>

    <main class="content">
      <header class="topbar">
        <div class="crumbs">
          <span v-if="selected">{{ shortPath(selected.project) }}</span>
          <span v-if="selected" class="sep">/</span>
          <strong>{{ selected?.title || '选择一个会话' }}</strong>
        </div>
        <div v-if="selected" class="actions switch-menu">
          <button
            class="primary"
            :disabled="Boolean(switching)"
            aria-haspopup="menu"
            :aria-expanded="menuOpen && !switching"
            @click="toggleMenu"
          >
            {{ switching ? '切换中…' : '切换 ▾' }}
          </button>
          <div v-if="menuOpen && !switching" class="menu" role="menu">
            <button
              v-for="target in targets"
              :key="target"
              class="menu-item"
              role="menuitem"
              @click="pickTarget(target)"
            >
              切到 {{ labels[target] }}
            </button>
          </div>
        </div>
      </header>

      <div v-if="!selected" class="welcome">
        <div class="welcome-icon">⇄</div>
        <h1>把对话接着在另一个 Agent 里聊</h1>
        <p>左边选一个会话，点右上角“切换”选择目标客户端。切到 WorkBuddy 时会把历史写成原生消息，打开后可以直接继续。</p>
      </div>

      <section v-else class="messages">
        <div class="list-head">
          <span>{{ messages.length }} 条文字消息</span>
          <span v-if="messages.length && messages[0]?.role === 'user'" class="muted">已按时间正序</span>
        </div>
        <div v-if="loadingMessages" class="empty">正在读取会话历史…</div>
        <div v-else-if="messageError" class="empty error">{{ messageError }}</div>
        <div v-else-if="messages.length === 0" class="empty">这个会话还没有文字消息</div>
        <div v-for="message in messages" :key="message.id" class="bubble" :class="message.role">
          <div class="role">{{ message.role === 'user' ? '我' : source === 'codex' ? 'Codex' : 'WorkBuddy' }}</div>
          <pre class="text">{{ message.text }}</pre>
        </div>
      </section>

      <div v-if="toast" class="toast" :class="{ bad: toastBad }">{{ toast }}</div>
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount } from 'vue';
import {
  Tree,
  Messages,
  Search,
  SwitchToDSH,
  SwitchToWorkbuddy,
  WorkbuddyTree,
  WorkbuddyMessages,
  SwitchWorkbuddyToDSH,
  SwitchWorkbuddyToCodex,
  InstallLaunch,
  UninstallLaunch,
  LaunchInfo,
} from '../bindings/github.com/happySong66/dsh-plugin/codex-dsh-bridge/bridgeservice';
import type {
  ProjectNode,
  ChatNode,
  MessageNode,
  SearchHit,
  LaunchStatus,
} from '../bindings/github.com/happySong66/dsh-plugin/codex-dsh-bridge/internal/bridgeui/models';

/** 会话树数据。ref 裹数组，模板里直接用 tree，脚本里要写 tree.value */
const tree = ref<ProjectNode[]>([]);
/** 当前左侧会话来源：codex 或 workbuddy */
const source = ref<'codex' | 'workbuddy'>('codex');
/** 当前搜索结果 */
const hits = ref<SearchHit[]>([]);
/** 当前选中的会话 */
const selected = ref<ChatNode | null>(null);
/** 当前会话的消息 */
const messages = ref<MessageNode[]>([]);
/** 搜索框输入 */
const keyword = ref('');
/** 是否在搜索视图 */
const isSearching = ref(false);
/** 树/搜索的加载标志 */
const loading = ref(false);
/** 消息加载标志 */
const loadingMessages = ref(false);
/** 当前选择的切换目标（会把选中的会话转到该客户端） */
type Target = 'dsh' | 'workbuddy' | 'codex';
const labels: Record<Target, string> = { dsh: 'DSH', workbuddy: 'WorkBuddy', codex: 'Codex' };

/** 切换中目标：空字符串表示空闲 */
const switching = ref<'' | Target>('');
/** 切换下拉菜单是否展开 */
const menuOpen = ref(false);
/** 当前来源下可切换的目标客户端 */
const targets = computed<Target[]>(() =>
  source.value === 'codex' ? ['dsh', 'workbuddy'] : ['dsh', 'codex'],
);
/** 树加载错误 */
const treeError = ref('');
/** 消息加载错误 */
const messageError = ref('');
/** 底部提示文本 */
const toast = ref('');
/** 提示是否为错误样式 */
const toastBad = ref(false);
/** 展开的项目路径集合 */
const expanded = ref<Set<string>>(new Set());
/** 快速唤起的安装状态 */
const launch = ref<LaunchStatus>({ supported: false, installed: false, command: '', exePath: '', hint: '' });

/** 项目数量，由树计算得到 */
const projectCount = computed(() => tree.value.length);

/** 读取会话树并默认展开第一个项目 */
async function loadTree(): Promise<void> {
  loading.value = true;
  treeError.value = '';
  try {
    tree.value = ((source.value === 'codex' ? await Tree() : await WorkbuddyTree()) ?? []) as ProjectNode[];
    expanded.value = new Set(tree.value.length > 0 ? [tree.value[0].path] : []);
  } catch (error) {
    treeError.value = String(error);
  } finally {
    loading.value = false;
  }
}

/** 切换左侧来源（Codex / WorkBuddy） */
async function switchSource(next: 'codex' | 'workbuddy'): Promise<void> {
  if (source.value === next) {
    return;
  }
  source.value = next;
  selected.value = null;
  messages.value = [];
  clearSearch();
  await loadTree();
}

/** 展开或收起一个项目 */
function toggleProject(path: string): void {
  const next = new Set(expanded.value);
  if (next.has(path)) {
    next.delete(path);
  } else {
    next.add(path);
  }
  expanded.value = next;
}

/** 选中会话并读取它的消息 */
async function selectChat(chat: ChatNode): Promise<void> {
  selected.value = chat;
  messages.value = [];
  messageError.value = '';
  loadingMessages.value = true;
  try {
    messages.value =
      ((source.value === 'codex'
        ? await Messages(chat.project, chat.id)
        : await WorkbuddyMessages(chat.project, chat.id)) ?? []) as MessageNode[];
  } catch (error) {
    messageError.value = String(error);
  } finally {
    loadingMessages.value = false;
  }
}

/** 执行搜索 */
async function runSearch(): Promise<void> {
  if (!keyword.value.trim()) {
    clearSearch();
    return;
  }
  loading.value = true;
  isSearching.value = true;
  treeError.value = '';
  try {
    hits.value = (await Search(keyword.value)) ?? [];
  } catch (error) {
    treeError.value = String(error);
  } finally {
    loading.value = false;
  }
}

/** 返回会话树视图 */
function clearSearch(): void {
  isSearching.value = false;
  hits.value = [];
  keyword.value = '';
}

/** 从搜索结果打开对应会话 */
function openHit(hit: SearchHit): void {
  isSearching.value = false;
  const chat: ChatNode = { id: hit.chatId, project: hit.project, title: hit.title, paired: false, updatedAt: 0 };
  void selectChat(chat);
}

/** 展开或收起切换目标菜单 */
function toggleMenu(): void {
  if (switching.value) {
    return;
  }
  menuOpen.value = !menuOpen.value;
}

/** 选中一个目标：关闭菜单并开始切换 */
function pickTarget(target: Target): void {
  menuOpen.value = false;
  void switchChat(target);
}

/** 点击页面其他位置时收起切换菜单 */
function onDocumentClick(event: MouseEvent): void {
  if (!(event.target as Element | null)?.closest?.('.switch-menu')) {
    menuOpen.value = false;
  }
}

/** 把选中的会话切到目标客户端 */
async function switchChat(target: Target): Promise<void> {
  if (!selected.value || switching.value) {
    return;
  }
  const chat = selected.value;
  switching.value = target;
  try {
    let result;
    if (source.value === 'codex') {
      result =
        target === 'dsh'
          ? await SwitchToDSH(chat.project, chat.id, chat.title)
          : await SwitchToWorkbuddy(chat.project, chat.id, chat.title);
    } else {
      result =
        target === 'codex'
          ? await SwitchWorkbuddyToCodex(chat.project, chat.id, chat.title)
          : await SwitchWorkbuddyToDSH(chat.project, chat.id, chat.title);
    }
    showToast(
      result.ok ? `已转送 ${result.queued} 条消息，${labels[target]} 已打开` : `切换失败：${result.error}`,
      !result.ok,
    );
    if (result.ok) {
      await loadTree();
    }
  } catch (error) {
    showToast(`切换失败：${String(error)}`, true);
  } finally {
    switching.value = '';
  }
}

/** 安装 Win+R 快速唤起 */
async function installLaunch(): Promise<void> {
  try {
    launch.value = await InstallLaunch();
    showToast(launch.value.hint, false);
  } catch (error) {
    showToast(`安装失败：${String(error)}`, true);
  }
}

/** 卸载 Win+R 快速唤起 */
async function uninstallLaunch(): Promise<void> {
  try {
    launch.value = await UninstallLaunch();
    showToast(launch.value.hint, false);
  } catch (error) {
    showToast(`卸载失败：${String(error)}`, true);
  }
}

/** 显示底部提示，3 秒后自动消失 */
function showToast(text: string, bad: boolean): void {
  toast.value = text;
  toastBad.value = bad;
  setTimeout(() => {
    toast.value = '';
  }, 4000);
}

/** 缩短项目路径，只保留最后两级 */
function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join(' / ');
}

/** 页面挂载后读取会话树和快速唤起状态 */
async function initialize(): Promise<void> {
  document.addEventListener('click', onDocumentClick);
  await loadTree();
  launch.value = await LaunchInfo();
}

onMounted(initialize);
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));
</script>

<style scoped>
.shell {
  display: flex;
  height: 100vh;
  color: #e8ecf6;
  font-family: inherit;
}
.sidebar {
  width: 360px;
  min-width: 360px;
  background: #141722;
  border-right: 1px solid #2a2f40;
  display: flex;
  flex-direction: column;
}
.brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px;
}
.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: linear-gradient(135deg, #5b7cfa, #8b5cf6);
  display: grid;
  place-items: center;
  font-size: 22px;
}
.brand-title {
  font-size: 16px;
  font-weight: 700;
}
.brand-sub {
  font-size: 12px;
  color: #8b93a8;
}
.source-tabs {
  display: flex;
  gap: 6px;
  padding: 0 16px 10px;
}
.source-tab {
  flex: 1;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid #2f3548;
  background: #1a1e2c;
  color: #9aa6c0;
  cursor: pointer;
  font-size: 12px;
}
.source-tab.active {
  background: #243052;
  border-color: #5b7cfa;
  color: #fff;
}
.search-hint {
  flex: 1;
  display: flex;
  align-items: center;
  padding: 0 4px;
  color: #7b849b;
  font-size: 12px;
}
.actions {
  display: flex;
  gap: 8px;
}
.switch-menu {
  position: relative;
}
.menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  min-width: 148px;
  padding: 4px;
  background: #1a1e2c;
  border: 1px solid #343b52;
  border-radius: 10px;
  box-shadow: 0 12px 30px #0008;
  z-index: 20;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.menu-item {
  width: 100%;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 7px;
  color: #e8ecf6;
  padding: 8px 10px;
  cursor: pointer;
  font-size: 13px;
  white-space: nowrap;
}
.menu-item:hover {
  background: #2a3350;
}
.search-row {
  display: flex;
  gap: 6px;
  padding: 0 16px 14px;
}
.search {
  flex: 1;
  min-width: 0;
  background: #1d2130;
  border: 1px solid #2f3548;
  border-radius: 8px;
  padding: 9px 10px;
  color: #e8ecf6;
  outline: none;
}
.search:focus {
  border-color: #5b7cfa;
}
.icon-btn {
  width: 36px;
  background: #1d2130;
  border: 1px solid #2f3548;
  color: #c8d0e4;
  border-radius: 8px;
  cursor: pointer;
  font-size: 16px;
}
.icon-btn:hover {
  background: #262c3e;
}
.tree-head {
  display: flex;
  justify-content: space-between;
  padding: 6px 20px;
  font-size: 12px;
  color: #8b93a8;
}
.count {
  color: #667085;
}
.tree {
  flex: 1;
  overflow: auto;
  padding: 4px 10px 14px;
}
.project-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  border: 0;
  color: #e8ecf6;
  padding: 9px 10px;
  cursor: pointer;
  text-align: left;
  border-radius: 8px;
}
.project-row:hover {
  background: #1d2130;
}
.arrow {
  color: #7b849b;
  width: 12px;
}
.folder {
  color: #f0b457;
}
.project-name {
  flex: 1;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.badge {
  font-size: 11px;
  background: #242a3a;
  color: #9aa6c0;
  padding: 2px 7px;
  border-radius: 10px;
}
.chats {
  padding-left: 26px;
}
.chat-row {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  background: transparent;
  border: 0;
  color: #c8d0e4;
  padding: 8px 10px;
  cursor: pointer;
  text-align: left;
  border-radius: 8px;
}
.chat-row:hover {
  background: #1d2130;
}
.chat-row.active {
  background: #243052;
  color: #fff;
}
.chat-title {
  flex: 1;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #4b5368;
  flex: none;
}
.dot.paired {
  background: #34d399;
}
.tag {
  font-size: 10px;
  background: #17362d;
  color: #6ee7b7;
  padding: 2px 6px;
  border-radius: 8px;
}
.search-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 10px;
  font-size: 12px;
  color: #8b93a8;
}
.link {
  background: none;
  border: 0;
  color: #7ea2ff;
  cursor: pointer;
  font-size: 12px;
}
.hit {
  width: 100%;
  text-align: left;
  background: #1a1e2c;
  border: 1px solid #2a3042;
  border-radius: 8px;
  padding: 10px;
  margin-bottom: 6px;
  cursor: pointer;
  color: #e8ecf6;
}
.hit:hover {
  border-color: #5b7cfa;
}
.hit-title {
  font-size: 13px;
  font-weight: 600;
}
.hit-text {
  font-size: 12px;
  color: #aab3c8;
  margin: 4px 0;
  max-height: 40px;
  overflow: hidden;
}
.hit-meta {
  font-size: 11px;
  color: #6b748c;
}
.empty {
  padding: 24px 16px;
  text-align: center;
  color: #7b849b;
  font-size: 13px;
}
.error {
  color: #f87171;
}
.launch-box {
  border-top: 1px solid #2a2f40;
  padding: 14px 18px;
}
.launch-state {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.launch-hint {
  font-size: 11px;
  color: #8b93a8;
  margin: 6px 0 10px;
  line-height: 1.5;
}
.launch-actions {
  display: flex;
  gap: 8px;
}
.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: #0f1119;
}
.topbar {
  height: 64px;
  border-bottom: 1px solid #232838;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
}
.crumbs {
  display: flex;
  gap: 8px;
  align-items: center;
  font-size: 14px;
  color: #9aa6c0;
  min-width: 0;
}
.crumbs strong {
  color: #e8ecf6;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sep {
  color: #4b5368;
}
.primary,
.small {
  background: #5b7cfa;
  border: 0;
  color: #fff;
  border-radius: 8px;
  padding: 9px 16px;
  cursor: pointer;
  font-size: 13px;
}
.primary:disabled {
  background: #3a4460;
  cursor: default;
}
.small {
  padding: 6px 10px;
  font-size: 12px;
}
.launch-actions .small:not(.primary) {
  background: #262c3e;
}
.welcome {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #8b93a8;
}
.welcome-icon {
  font-size: 56px;
  color: #5b7cfa;
}
.welcome h1 {
  font-size: 22px;
  color: #e8ecf6;
  margin: 0;
}
.welcome p {
  max-width: 460px;
  text-align: center;
  line-height: 1.7;
}
.messages {
  flex: 1;
  overflow: auto;
  padding: 20px 24px 40px;
}
.list-head {
  display: flex;
  justify-content: space-between;
  color: #8b93a8;
  font-size: 12px;
  margin-bottom: 16px;
}
.muted {
  color: #667085;
}
.bubble {
  background: #171b27;
  border: 1px solid #262c3e;
  border-radius: 12px;
  padding: 12px 16px;
  margin-bottom: 12px;
  max-width: 88%;
}
.bubble.user {
  margin-left: auto;
  background: #1d2742;
  border-color: #2d3d63;
}
.role {
  font-size: 11px;
  color: #7ea2ff;
  margin-bottom: 6px;
}
.bubble.assistant .role {
  color: #6ee7b7;
}
.text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  color: #dfe5f2;
  max-height: 320px;
  overflow: auto;
}
.toast {
  position: absolute;
  right: 24px;
  bottom: 24px;
  background: #17362d;
  border: 1px solid #2f6b56;
  color: #a7f3d0;
  padding: 12px 18px;
  border-radius: 10px;
  font-size: 13px;
  box-shadow: 0 10px 30px #0008;
}
.toast.bad {
  background: #3a1d24;
  border-color: #7f3545;
  color: #fecaca;
}
</style>
