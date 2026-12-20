window.__ModuleLoader__.load({
  id: 'dsh-flow-queue',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useState } = React;
    const NS = 'dsh-flow-queue';
    const STORAGE_KEY = 'dsh-flow-queue.selected-workspace';
    const API_ROOT = 'dsh-flow-queue/api/';
    const SAMPLE_PLAN = JSON.stringify(
      {
        rules: '只回复，不调用工具，不读写文件。',
        tasks: [
          { id: 'QTEST1', title: '队列验证一', prompt: '计算 2+3。' },
          { id: 'QTEST2', title: '队列验证二', prompt: '计算 6+7。' },
        ],
      },
      null,
      2,
    );
    const COMMANDS = [
      '/flow add 编号 任务说明',
      '/flow load <JSON>',
      '/flow start',
      '/flow status',
      '/flow pause',
      '/flow retry 编号',
      '/flow reset CONFIRM',
      '/flow help',
    ].join('\n');

    const zh = {
      panelLabel: '任务队列',
      pageTitle: '任务队列',
      pageLead: '把一份计划按顺序交给多个全新会话：一项完成后，才派发下一项。在这里查看状态，并完成全部队列操作。',
      refresh: '刷新',
      refreshing: '刷新中…',
      refreshedAt: '刷新于',
      stateUpdatedAt: '最后状态变化',
      modelLabel: '模型',
      permissionLabel: '访问权限',
      modelDefaultOption: '默认（队列级或 DSH 默认模型）',
      queueDefaultModel: '本队列默认模型',
      queueModelDefaultOption: '不指定（使用 DSH 默认模型）',
      queueModelHint: '未单独指定模型的任务会使用这个模型。',
      queueModelSaved: '队列默认模型已保存。',
      permissionDefaultOption: '默认（完全访问）',
      permReadOnly: '仅可查看',
      permWorkspace: '工作区内修改',
      permFull: '完全权限',
      loadFailed: '无法读取队列状态：',
      retryLoad: '重试',
      workspaces: '工作区',
      workspaceNote: '每个工作区有独立的队列，互不影响。',
      noWorkspaces: '还没有可用的工作区。请先在 DSH 中打开一个本地项目，再回到这里。',
      noQueue: '无队列',
      phaseReady: '待开始',
      phaseQueued: '调度中',
      phaseWaiting: '等待其他会话结束',
      phaseRunning: '执行中',
      phaseCreating: '正在派发',
      phaseBlocked: '已阻塞',
      phasePaused: '已暂停',
      phasePausedRunning: '已暂停 · 当前项继续',
      phaseDone: '全部完成',
      headlineEmpty: '这个工作区还没有队列',
      headlineReady: '队列已就绪',
      headlineQueued: '正在等待派发',
      headlineRunning: '正在执行当前任务',
      headlineCreating: '正在创建新会话',
      headlinePaused: '队列已暂停',
      headlinePausedRunning: '已暂停，当前会话仍会执行完成',
      headlineBlocked: '队列已在当前任务处停下',
      headlineDone: '全部任务已完成',
      emptyHint: '导入一个完整计划，或先添加一项任务。每项任务都会在全新会话中执行。',
      tabPlan: '导入计划 JSON',
      tabAdd: '添加一项任务',
      filterAll: '全部',
      filterOpen: '未完成',
      filterDone: '已完成',
      noFilteredTasks: '没有符合条件的任务。',
      planLabel: '计划 JSON',
      planHint: '包含 rules 和 tasks 的 JSON；每项包含 id、title、prompt、evidence。已有队列时不能加载新计划。',
      useSample: '填入示例',
      loadPlan: '加载计划',
      addIdLabel: '任务编号',
      addIdHint: '1–48 位字母、数字、下划线或短横线',
      addPromptLabel: '任务说明',
      addPromptHint: '写清范围、交付物和检查方法。标题默认取说明第一行。',
      addTask: '添加任务',
      addFormHint: '可选指定模型和访问权限；需要标题、验收文件或公共规则时请用 JSON 计划。',
      needing: '处理中…',
      planRequired: '请先填写计划 JSON。',
      addRequired: '请填写任务编号和任务说明。',
      jsonInvalid: 'JSON 格式有误：',
      loadSuccess: '计划已加载。点击“开始调度”启动第一项。',
      addSuccess: '任务已追加。',
      actionDone: '操作已完成。',
      commandReply: '命令回执',
      tasksTitle: '任务计划',
      currentTask: '当前任务',
      currentSession: '当前会话',
      noCurrentTask: '无',
      noSession: '尚未创建会话',
      openSession: '打开会话',
      openSessionFailed: '无法打开会话：当前界面没有提供会话导航服务。',
      progressLabel: '队列进度',
      completedSuffix: '已完成',
      waitingHint: '工作区里还有活跃会话，本轮先等待，检查会自动继续。',
      blockedTitle: '这一项没有通过自动检查，队列已停止。',
      blockedHelp: '检查原会话、文件差异和已有副作用后，再决定是否重试。重试会继续使用原会话；已有文件修改不会回滚。',
      retryTask: '重试当前任务',
      confirmRetryTitle: '确认重试当前任务？',
      confirmRetryBody: '将恢复原会话并继续当前任务；已有文件修改不会回滚。',
      confirmRetry: '确认重试',
      cancel: '取消',
      start: '开始调度',
      resume: '继续调度',
      pause: '暂停调度',
      startSuccess: '已开始调度。',
      resumeSuccess: '已继续调度。',
      pauseSuccess: '已暂停：当前会话不会被中止，完成本项后不再派发下一项。',
      retrySuccess: '已继续当前任务，仍使用原会话。',
      archive: '归档队列',
      confirmResetTitle: '归档这个队列？',
      confirmResetBody: '队列状态将从列表移除，已完成的会话与项目文件都会保留。归档后可重新加载新计划。',
      confirmReset: '确认归档',
      resetSuccess: '队列已归档，会话和项目文件保留。',
      addBlockedHint: '当前无法追加任务；请刷新状态或稍后重试。',
      addBlockedStopped: '已阻塞或已完成的队列不能追加任务；请先归档，再加载包含剩余任务的新计划。',
      addSection: '追加任务',
      rulesTitle: '公共规则',
      evidence: '验收文件',
      evidenceNote: '需在派发前新增或发生变化',
      promptTitle: '任务说明',
      editTask: '编辑',
      deleteTask: '删除任务',
      confirmDelete: '确认删除',
      deleteConfirm: '确认删除这个任务？',
      deleteConfirmBody: '删除后不能恢复，后面的任务会前移。',
      deleteSuccess: '任务已删除。',
      saveEdit: '保存修改',
      editHint: '未开始的任务，以及已中止或暂停队列的当前任务可编辑；编号不变。',
      editSaved: '已保存修改。',
      editTitleLabel: '标题',
      editEvidenceHint: '留空表示不需要验收文件',
      promptRequired: '任务说明不能为空。',
      taskDone: '已完成',
      taskCurrent: '当前',
      taskUpcoming: '等待中',
      finishedAt: '完成于',
      doneHint: '全部完成。可以归档队列，然后加载新的计划。',
      helpTitle: '使用说明',
      helpHow:
        '选择工作区 → 导入计划或添加任务 → 开始调度。当前项完成并确认后，自动派发下一项；每项都会创建一个新的标准会话。',
      helpFields:
        '计划字段：tasks（1–500 项）；每项 id（1–48 位字母、数字、下划线或短横线）、prompt（最多 12000 字符），可选 title（最多 70 字符）、evidence（工作区内相对路径）、modelSelection（配置的 provider/model）和 permission（访问权限预设）。rules 最多 8000 字符。追加任务不要求队列停止。',
      helpComplete:
        '推进条件：本轮正常完成，最后一条回复的最后一行单独写 FLOW_DONE 编号，并且（若填写 evidence）验收文件存在、非空、相对派发前发生变化。元数据变化不代表内容正确。',
      helpBoundary:
        '新会话不继承上项回答，需要交接时请用 evidence 文件。默认使用完全访问权限；提示词里“不提交、不推送”等约定不是权限隔离。',
      helpCommands: '命令行仍可使用：',
      helpState:
        '状态和任务原文保存在本机 ~/.dsh/flow-queue 下。归档只移除队列状态，不会删除会话或项目文件。加载计划不会覆盖已有队列；blocked 和 done 时不能追加，其余阶段（包括运行中）可以追加任务。',
      helpExternal: '配置了 external 的工作区由外部调度器管理，这里只读显示状态。',
      footer: 'DSH Flow Queue · 状态保存在本机 · 每 2 秒自动刷新',
      externalBadge: '外部调度器',
      externalTitle: '这个工作区由外部调度器管理',
      externalBody: '任务派发和暂停由外部调度器负责；这里只显示它发布的状态。',
      externalItem: '当前项',
      externalPhase: '阶段',
      externalSession: '会话',
      externalReadFailed: '无法读取外部调度器状态：',
      readErrorTitle: '读取队列文件失败',
      dismiss: '关闭提示',
      noTasks: '计划里没有任务。',
    };

    const en = {
      panelLabel: 'Flow queue',
      pageTitle: 'Flow queue',
      pageLead:
        'Hand a plan to fresh sessions, one at a time. The next task is dispatched only after the current one checks out. View progress and run every queue action here.',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      refreshedAt: 'Refreshed',
      stateUpdatedAt: 'Last queue change',
      modelLabel: 'Model',
      permissionLabel: 'Access',
      modelDefaultOption: 'Default (queue or DSH default)',
      queueDefaultModel: 'Queue default model',
      queueModelDefaultOption: 'Unspecified (use DSH default model)',
      queueModelHint: 'Tasks without their own model use this selection.',
      queueModelSaved: 'Queue default model saved.',
      permissionDefaultOption: 'Default (full access)',
      permReadOnly: 'Read only',
      permWorkspace: 'Workspace write',
      permFull: 'Full access',
      loadFailed: 'Couldn’t load queue state: ',
      retryLoad: 'Retry',
      workspaces: 'Workspaces',
      workspaceNote: 'Each workspace has its own queue and state.',
      noWorkspaces: 'No workspace is available yet. Open a local project in DSH, then come back here.',
      noQueue: 'No queue',
      phaseReady: 'Ready',
      phaseQueued: 'Scheduled',
      phaseWaiting: 'Waiting for other sessions',
      phaseRunning: 'Running',
      phaseCreating: 'Dispatching',
      phaseBlocked: 'Blocked',
      phasePaused: 'Paused',
      phasePausedRunning: 'Paused · current task continues',
      phaseDone: 'All done',
      headlineEmpty: 'No queue in this workspace yet',
      headlineReady: 'Queue is ready',
      headlineQueued: 'Waiting to dispatch',
      headlineRunning: 'Running the current task',
      headlineCreating: 'Creating a new session',
      headlinePaused: 'Queue paused',
      headlinePausedRunning: 'Paused; the current session will finish',
      headlineBlocked: 'Queue stopped at the current task',
      headlineDone: 'All tasks are done',
      emptyHint: 'Import a complete plan or add a single task. Every task runs in a fresh session.',
      tabPlan: 'Import plan JSON',
      tabAdd: 'Add one task',
      filterAll: 'All',
      filterOpen: 'Open',
      filterDone: 'Done',
      noFilteredTasks: 'No tasks match this filter.',
      planLabel: 'Plan JSON',
      planHint:
        'JSON with rules and tasks; each task has id, title, prompt and evidence. A new plan cannot replace an existing queue.',
      useSample: 'Use example',
      loadPlan: 'Load plan',
      addIdLabel: 'Task ID',
      addIdHint: '1–48 letters, digits, underscores or hyphens',
      addPromptLabel: 'Task prompt',
      addPromptHint: 'Describe the scope, deliverable and checks. The title defaults to the first line of the prompt.',
      addTask: 'Add task',
      addFormHint: 'You can pick a model and access level. Use plan JSON for a title, evidence file or shared rules.',
      needing: 'Working…',
      planRequired: 'Enter a plan JSON first.',
      addRequired: 'Enter a task ID and prompt.',
      jsonInvalid: 'Invalid JSON: ',
      loadSuccess: 'Plan loaded. Choose “Start queue” to dispatch the first task.',
      addSuccess: 'Task added.',
      actionDone: 'Done.',
      commandReply: 'Command reply',
      tasksTitle: 'Task plan',
      currentTask: 'Current task',
      currentSession: 'Current session',
      noCurrentTask: 'None',
      noSession: 'No session yet',
      openSession: 'Open session',
      openSessionFailed: 'Couldn’t open the session: this UI has no session navigation service.',
      progressLabel: 'Queue progress',
      completedSuffix: 'done',
      waitingHint:
        'Another session is active in this workspace, so dispatch waits for it. This check repeats automatically.',
      blockedTitle: 'This task did not pass the automatic check; the queue has stopped.',
      blockedHelp:
        'Review the original session, file changes and side effects before retrying. A retry resumes the original session; existing file changes are kept.',
      retryTask: 'Retry current task',
      confirmRetryTitle: 'Retry the current task?',
      confirmRetryBody:
        'The original session will be resumed to continue this task. Existing file changes will not be rolled back.',
      confirmRetry: 'Retry task',
      cancel: 'Cancel',
      start: 'Start queue',
      resume: 'Resume queue',
      pause: 'Pause queue',
      startSuccess: 'Queue started.',
      resumeSuccess: 'Queue resumed.',
      pauseSuccess: 'Paused. The current session is not stopped; no further task will be dispatched after it finishes.',
      retrySuccess: 'The current task was resumed in its original session.',
      archive: 'Archive queue',
      confirmResetTitle: 'Archive this queue?',
      confirmResetBody:
        'The queue state will be removed from the list; its sessions and project files stay. You can load a new plan afterwards.',
      confirmReset: 'Confirm archive',
      resetSuccess: 'Queue archived. Sessions and project files were kept.',
      addBlockedHint: 'Tasks cannot be added right now. Refresh the status or try again later.',
      addBlockedStopped:
        'A blocked or completed queue cannot accept more tasks. Archive it, then load a new plan with the remaining tasks.',
      addSection: 'Add a task',
      rulesTitle: 'Shared rules',
      evidence: 'Evidence file',
      evidenceNote: 'must be created or changed before dispatch',
      promptTitle: 'Task prompt',
      editTask: 'Edit',
      deleteTask: 'Delete task',
      confirmDelete: 'Delete',
      deleteConfirm: 'Delete this task?',
      deleteConfirmBody: 'This cannot be undone; later tasks move up.',
      deleteSuccess: 'Task deleted.',
      saveEdit: 'Save changes',
      editHint:
        'Not-yet-started tasks and the current task of a stopped or paused queue are editable. The task ID stays unchanged.',
      editSaved: 'Changes saved.',
      editTitleLabel: 'Title',
      editEvidenceHint: 'Leave blank for no evidence file',
      promptRequired: 'The task prompt is required.',
      taskDone: 'Done',
      taskCurrent: 'Current',
      taskUpcoming: 'Upcoming',
      finishedAt: 'Finished',
      doneHint: 'All done. Archive this queue to load a new plan.',
      helpTitle: 'How it works',
      helpHow:
        'Choose a workspace → import a plan or add a task → start the queue. After a task checks out, the next one is dispatched to a fresh standard session.',
      helpFields:
        'Plan fields: tasks (1–500). Each task needs id (1–48 letters, digits, underscores or hyphens) and prompt (up to 12,000 characters), plus optional title (up to 70), evidence (a workspace-relative path), modelSelection (configured provider/model) and permission (access preset). rules is capped at 8,000 characters. Tasks can be added while the queue is running.',
      helpComplete:
        'A task advances only when its turn completed normally, the last line of its final reply is FLOW_DONE <id> on its own line, and — when evidence is set — that file exists, is non-empty and changed since dispatch. A metadata change is not proof the content is correct.',
      helpBoundary:
        'A new session does not inherit the previous answer; use an evidence file for handoff. Tasks run with full access by default. Prompt instructions such as “do not commit or push” are not permission isolation.',
      helpCommands: 'The commands are still available:',
      helpState:
        'State and the original task text live under ~/.dsh/flow-queue on this machine. Archiving removes only queue state, not sessions or project files. Loading never overwrites an existing queue. Blocked and completed queues cannot accept tasks; all other phases, including a running queue, can.',
      helpExternal:
        'Workspaces configured for an external scheduler are managed there; this page only displays the state it publishes.',
      footer: 'DSH Flow Queue · state stays on this machine · refreshes every 2 seconds',
      externalBadge: 'External scheduler',
      externalTitle: 'This workspace is managed by an external scheduler',
      externalBody:
        'Task dispatch and pause are controlled by the external scheduler. This page only shows the state it publishes.',
      externalItem: 'Current item',
      externalPhase: 'Phase',
      externalSession: 'Session',
      externalReadFailed: 'Couldn’t read the external scheduler state: ',
      readErrorTitle: 'Couldn’t read the queue file',
      dismiss: 'Dismiss',
      noTasks: 'The plan has no tasks.',
    };

    const CSS = `
.fq-page{height:100%;overflow-y:auto;box-sizing:border-box;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55;text-align:left}
.fq-page *{box-sizing:border-box}
.fq-shell{width:100%;max-width:1120px;margin:0 auto;padding:28px clamp(18px,4vw,40px) 56px}
.fq-top{display:flex;align-items:flex-start;justify-content:space-between;gap:20px;flex-wrap:wrap;padding-top:var(--dsh-frame-top-clearance,0px)}
.fq-kicker{font-size:11px;line-height:16px;letter-spacing:.08em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}
.fq-title{margin:4px 0 6px;font-size:22px;line-height:28px;font-weight:600;letter-spacing:-.01em}
.fq-lead{margin:0;max-width:64ch;color:var(--dsw-alias-label-secondary);line-height:1.65}
.fq-topRight{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end}
.fq-statusText{font-size:12px;color:var(--dsw-alias-label-secondary);white-space:nowrap}
.fq-grid{display:grid;grid-template-columns:250px minmax(0,1fr);gap:24px;align-items:start;margin-top:24px}
.fq-side{min-width:0}
.fq-sideHead{display:flex;align-items:center;justify-content:space-between;padding:0 4px 8px}
.fq-sideTitle{font-size:12px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary)}
.fq-sideCount{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-workspaceList{display:flex;flex-direction:column;gap:4px}
.fq-ws{display:flex;align-items:flex-start;gap:10px;width:100%;text-align:left;padding:10px;border-radius:10px;border:1px solid transparent;background:transparent;color:inherit;font:inherit;cursor:pointer}
.fq-ws:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.fq-ws[aria-current="page"]{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-1));border-color:var(--dsw-alias-border-l2);box-shadow:inset 3px 0 0 var(--dsw-alias-brand-primary)}
.fq-ws:disabled{opacity:.6;cursor:default}
.fq-wsDot{flex:none;width:8px;height:8px;margin-top:5px;border-radius:50%;background:var(--dsw-alias-state-idle-primary)}
.fq-wsDot[data-tone="brand"]{background:var(--dsw-alias-brand-primary)}
.fq-wsDot[data-tone="success"]{background:var(--dsw-alias-state-success-primary)}
.fq-wsDot[data-tone="error"]{background:var(--dsw-alias-state-error-primary)}
.fq-wsDot[data-tone="warn"]{background:var(--dsw-alias-state-warn-primary)}
.fq-wsCopy{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px}
.fq-wsTitle{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-wsPath{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fq-wsMeta{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);padding-top:1px;font-variant-numeric:tabular-nums;max-width:86px;text-align:right}
.fq-sideNote{margin:12px 4px 0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary)}
.fq-main{min-width:0;display:flex;flex-direction:column;gap:16px}
.fq-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;padding:18px 20px;min-width:0}
.fq-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:30px;padding:4px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:500;line-height:20px;white-space:nowrap;cursor:pointer;transition:background .12s ease,border-color .12s ease,opacity .12s ease}
.fq-btn:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)}
.fq-btn:disabled{opacity:.45;cursor:not-allowed}
.fq-btn--primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}
.fq-btn--primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);opacity:.88}
.fq-btn--quiet{border-color:transparent;color:var(--dsw-alias-label-secondary)}
.fq-btn--quiet:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);color:var(--dsw-alias-label-primary)}
.fq-btn--icon{padding:4px 6px;min-height:28px}
.fq-link{appearance:none;border:0;background:transparent;padding:0;font:inherit;color:var(--dsw-alias-brand-primary);cursor:pointer;text-align:left;text-decoration:underline;text-decoration-color:color-mix(in srgb,var(--dsw-alias-label-primary) 40%,transparent);text-underline-offset:2px}
.fq-link:hover{text-decoration:underline}
.fq-dangerLink{color:var(--dsw-alias-state-error-primary)}
.fq-btn:focus-visible,.fq-link:focus-visible,.fq-ws:focus-visible,.fq-tab:focus-visible,.fq-taskToggle:focus-visible,.fq-summary:focus-visible,.fq-input:focus-visible,.fq-textarea:focus-visible,.fq-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.fq-spin{animation:fq-spin 1s linear infinite}
@keyframes fq-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.fq-spin{animation:none}}
.fq-badge{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:500;line-height:18px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2)}
.fq-badge--brand{color:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}
.fq-badge--success{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-success-primary);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 10%,transparent)}
.fq-badge--error{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}
.fq-badge--warn{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-warn-primary);background:color-mix(in srgb,var(--dsw-alias-state-warn-primary) 12%,transparent)}
.fq-notice{display:flex;align-items:flex-start;gap:10px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1);min-width:0}
.fq-notice--error{border-color:var(--dsw-alias-state-error-primary)}
.fq-notice--success{border-color:var(--dsw-alias-state-success-primary)}
.fq-noticeIcon{flex:none;margin-top:2px}
.fq-notice--error .fq-noticeIcon{color:var(--dsw-alias-state-error-primary)}
.fq-notice--success .fq-noticeIcon{color:var(--dsw-alias-state-success-primary)}
.fq-notice--info .fq-noticeIcon{color:var(--dsw-alias-brand-primary)}
.fq-noticeBody{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.fq-noticeText{overflow-wrap:anywhere}
.fq-noticeDetail{font-size:12px;color:var(--dsw-alias-label-secondary)}
.fq-noticeDetail summary{cursor:pointer}
.fq-summaryHead{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
.fq-badges{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.fq-headline{margin:8px 0 2px;font-size:18px;line-height:24px;font-weight:600}
.fq-sub{margin:0;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:flex-end}
.fq-progress{height:8px;background:var(--dsw-alias-bg-layer-2);border-radius:999px;overflow:hidden;margin-top:18px}
.fq-progressFill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .25s ease}
.fq-progressMeta{display:flex;justify-content:space-between;gap:12px;margin-top:6px;font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-modelSetting{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin-top:14px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1)}
.fq-modelSetting .fq-select{width:auto;flex:1 1 260px;max-width:360px;min-height:30px;padding:4px 8px;font-size:12px}
.fq-modelSetting .fq-fieldHint{flex:1 1 100%}
.fq-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0 0;padding-top:14px;border-top:1px solid var(--dsw-alias-border-l1)}
.fq-fact{min-width:0}
.fq-fact dt{font-size:11px;color:var(--dsw-alias-label-secondary);margin-bottom:2px}
.fq-fact dd{margin:0;font-size:12px;overflow-wrap:anywhere}
.fq-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
.fq-sessionRow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.fq-statusLine{display:flex;align-items:center;gap:6px;color:var(--dsw-alias-state-error-primary);font-weight:500}
.fq-blocked{margin-top:14px;display:flex;gap:10px;align-items:flex-start;border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;padding:10px 12px;background:var(--dsw-alias-bg-layer-1)}
.fq-blocked .fq-noticeIcon{color:var(--dsw-alias-state-error-primary)}
.fq-blockedBody{min-width:0;display:flex;flex-direction:column;gap:4px}
.fq-blockedBody strong{font-size:13px}
.fq-errorText{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-state-error-primary);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.fq-blockedBody p{margin:0;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-confirm{margin-top:14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:12px 14px;background:var(--dsw-alias-bg-layer-2)}
.fq-confirm h4{margin:0 0 4px;font-size:13px;font-weight:600}
.fq-confirm p{margin:0 0 10px;color:var(--dsw-alias-label-secondary);line-height:1.6}
.fq-formRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fq-cardHeader{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:8px}
.fq-filterRow{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.fq-filter{appearance:none;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:18px;padding:2px 9px;cursor:pointer}
.fq-filter:hover{border-color:var(--dsw-alias-border-l2)}
.fq-filter[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);font-weight:600}
.fq-filter:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.fq-h3{margin:0;font-size:14px;font-weight:600}
.fq-count{font-size:12px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-taskList{list-style:none;margin:0 2px 0 0;padding:0;display:flex;flex-direction:column;max-height:min(46vh,420px);overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}
.fq-task{border-top:1px solid var(--dsw-alias-border-l1);padding:0}
.fq-task:first-child{border-top:0}
.fq-taskRow{display:flex;align-items:center;gap:10px;min-width:0}
.fq-taskToggle{flex:1;min-width:0;display:flex;align-items:center;gap:10px;border:0;background:transparent;color:inherit;font:inherit;text-align:left;padding:9px 0;cursor:pointer}
.fq-taskToggle:hover .fq-taskTitle{color:var(--dsw-alias-brand-primary)}
.fq-taskIndex{flex:none;width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:11px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.fq-task--done .fq-taskIndex{background:var(--dsw-alias-state-success-primary);border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-bg-base)}
.fq-task--active .fq-taskIndex{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);font-weight:600}
.fq-taskText{flex:1;min-width:0;display:flex;flex-direction:column}
.fq-taskTitle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.fq-task--upcoming .fq-taskTitle{font-weight:400}
.fq-taskSub{font-size:11px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.fq-taskState{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary)}
.fq-task--active .fq-taskState{color:var(--dsw-alias-label-primary);font-weight:600}
.fq-task--done .fq-taskState{color:var(--dsw-alias-label-primary)}
.fq-chev{flex:none;color:var(--dsw-alias-label-secondary);transition:transform .15s ease}
.fq-taskToggle[aria-expanded="true"] .fq-chev{transform:rotate(180deg)}
.fq-taskDetail{margin:0 0 12px 34px;padding:10px 12px;border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.fq-detailLabel{font-size:11px;color:var(--dsw-alias-label-secondary)}
.fq-pre{margin:4px 0 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:12px;line-height:1.65}
.fq-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
.fq-evidence{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;margin:2px 0 8px}
.fq-taskFoot{display:flex;flex-wrap:wrap;align-items:center;gap:10px;color:var(--dsw-alias-label-secondary);font-size:12px;margin-top:4px}
.fq-muted{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6;margin:8px 0 0}
.fq-tabRow{display:flex;gap:4px;border-bottom:1px solid var(--dsw-alias-border-l1);margin:14px 0 14px}
.fq-tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-weight:500;padding:6px 10px 8px;margin-bottom:-1px;cursor:pointer}
.fq-tab[aria-selected="true"]{color:var(--dsw-alias-label-primary);border-bottom-color:var(--dsw-alias-brand-primary)}
.fq-form{display:flex;flex-direction:column;gap:10px}
.fq-field{display:flex;flex-direction:column;gap:4px}
.fq-editForm{display:flex;flex-direction:column;gap:10px}
.fq-editHead{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}
.fq-editForm .fq-textarea{min-height:120px}
.fq-fieldLabel{font-size:12px;font-weight:500}
.fq-fieldHint{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.5}
.fq-input,.fq-textarea,.fq-select{width:100%;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;padding:7px 9px;line-height:1.55}
.fq-select{min-height:34px}
.fq-input::placeholder,.fq-textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75}
.fq-textarea{resize:vertical;min-height:100px}
.fq-textarea--code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;min-height:180px;tab-size:2}
.fq-summary{cursor:pointer;list-style:none;display:flex;align-items:center;justify-content:space-between;gap:12px;font-weight:600}
.fq-summary::-webkit-details-marker{display:none}
.fq-fold{padding:0}
.fq-foldBody{padding:0 20px 18px}
.fq-foldHead{padding:16px 20px}
.fq-fold[open] .fq-chev{transform:rotate(180deg)}
.fq-addFold{margin-top:0}
.fq-help{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);margin-top:18px}
.fq-helpSummary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;font-weight:600;border-radius:14px}
.fq-helpSummary::-webkit-details-marker{display:none}
.fq-helpSummary span{display:inline-flex;align-items:center;gap:8px}
.fq-helpBody{padding:0 20px 18px;color:var(--dsw-alias-label-secondary);line-height:1.65}
.fq-helpBody p{margin:0 0 8px}
.fq-helpBody ul{margin:0 0 8px;padding-left:18px}
.fq-helpBody li{margin:3px 0}
.fq-help[open] .fq-chev{transform:rotate(180deg)}
.fq-help pre{border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:10px 12px;background:var(--dsw-alias-bg-base)}
.fq-footer{margin-top:18px;color:var(--dsw-alias-label-secondary);font-size:11px}
.fq-emptyIcon{display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:12px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-brand-primary);margin-bottom:10px}
.fq-workspaceEmpty{display:flex;align-items:center;justify-content:center;min-height:240px;color:var(--dsw-alias-label-secondary);text-align:center}
.fq-help .fq-code{margin:0 0 8px}
@media (max-width:820px){
  .fq-grid{grid-template-columns:minmax(0,1fr);gap:16px}
  .fq-workspaceList{flex-direction:row;overflow-x:auto;padding-bottom:2px}
  .fq-ws{flex:0 0 210px}
  .fq-sideNote{margin-top:6px}
  .fq-facts{grid-template-columns:1fr 1fr}
}
@media (max-width:520px){
  .fq-shell{padding:20px 14px 40px}
  .fq-card{padding:14px}
  .fq-facts{grid-template-columns:1fr}
  .fq-taskDetail{margin-left:0}
  .fq-actions{justify-content:flex-start}
  .fq-foldHead{padding:14px 14px}
  .fq-foldBody{padding:0 14px 14px}
  .fq-helpSummary,.fq-helpBody{padding-left:14px;padding-right:14px}
}
`;

    function Icon({ name, size = 16, className }) {
      const base = {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        focusable: 'false',
        className,
      };
      switch (name) {
        case 'refresh':
          return h('svg', base, h('path', { d: 'M20 11a8 8 0 1 0-2.35 5.65' }), h('path', { d: 'M20 4v7h-7' }));
        case 'play':
          return h('svg', base, h('path', { d: 'M8 5.5v13l10.5-6.5z', fill: 'currentColor', stroke: 'none' }));
        case 'pause':
          return h(
            'svg',
            base,
            h('rect', { x: 7, y: 5, width: 3.5, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }),
            h('rect', { x: 13.5, y: 5, width: 3.5, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }),
          );
        case 'retry':
          return h('svg', base, h('path', { d: 'M20 11a8 8 0 0 0-14.5-2' }), h('path', { d: 'M4 4v5h5' }));
        case 'archive':
          return h(
            'svg',
            base,
            h('path', { d: 'M4 7h16v3H4z' }),
            h('path', { d: 'M6 10v9h12v-9' }),
            h('path', { d: 'M10 13h4' }),
          );
        case 'plus':
          return h('svg', base, h('path', { d: 'M12 5v14M5 12h14' }));
        case 'check':
          return h('svg', base, h('path', { d: 'M5 12.5l4.2 4.2L19 7' }));
        case 'chevron':
          return h('svg', base, h('path', { d: 'M6 9l6 6 6-6' }));
        case 'alert':
          return h('svg', base, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 7.5v5.5M12 16.3v.2' }));
        case 'info':
          return h('svg', base, h('circle', { cx: 12, cy: 12, r: 9 }), h('path', { d: 'M12 11v5M12 7.7v.2' }));
        case 'x':
          return h('svg', base, h('path', { d: 'M6 6l12 12M18 6L6 18' }));
        case 'queue':
          return h('svg', base, h('path', { d: 'M5 7h14M5 12h10M5 17h6' }), h('path', { d: 'M16 17h3M17.5 15.5V19' }));
        default:
          return null;
      }
    }

    function apiPath(name) {
      const relative = API_ROOT + name;
      if (typeof document === 'undefined') return '/' + relative;
      return new URL(relative, document.baseURI).pathname;
    }

    async function requestJson(url, options) {
      let response;
      try {
        response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
      } catch (error) {
        throw new Error(error && error.message ? error.message : String(error));
      }
      let body = null;
      try {
        body = await response.json();
      } catch {}
      if (!response.ok || !body || body.ok !== true) {
        throw new Error(body && body.error ? body.error : 'HTTP ' + response.status);
      }
      return body;
    }

    function useFlowSnapshot(refreshTick) {
      const [snapshot, setSnapshot] = useState(null);
      const [failure, setFailure] = useState(null);
      const [loading, setLoading] = useState(true);
      useEffect(() => {
        let stopped = false;
        const controller = new AbortController();
        let timer = null;
        async function load() {
          try {
            const next = await requestJson(apiPath('state'), { signal: controller.signal });
            if (stopped) return;
            setSnapshot(next);
            setFailure(null);
          } catch (error) {
            if (stopped || (error && error.name === 'AbortError')) return;
            setFailure(String(error && error.message ? error.message : error));
          } finally {
            if (!stopped) {
              setLoading(false);
              timer = setTimeout(load, 2000);
            }
          }
        }
        setLoading(true);
        load();
        return () => {
          stopped = true;
          controller.abort();
          if (timer) clearTimeout(timer);
        };
      }, [refreshTick]);
      return { snapshot, failure, loading };
    }

    function formatClock(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch {
        return '';
      }
    }

    function formatDate(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      } catch {
        return '';
      }
    }

    function badgeTone(phase, enabled, waiting) {
      if (phase === 'done') return 'success';
      if (phase === 'blocked') return 'error';
      if (phase === 'running' || phase === 'creating') return enabled ? 'brand' : 'warn';
      if (phase === 'ready') return enabled ? (waiting ? 'warn' : 'brand') : 'idle';
      return 'idle';
    }

    function phaseLabel(workspace, t) {
      if (workspace.isExternal) return t('externalBadge');
      const q = workspace.queue;
      if (!q) return t('noQueue');
      if (q.phase === 'done') return t('phaseDone');
      if (q.phase === 'blocked') return t('phaseBlocked');
      if (q.phase === 'creating') return t('phaseCreating');
      if (q.phase === 'running') return q.enabled ? t('phaseRunning') : t('phasePausedRunning');
      if (q.phase === 'ready') {
        if (q.enabled) return workspace.waiting ? t('phaseWaiting') : t('phaseQueued');
        return q.cursor === 0 ? t('phaseReady') : t('phasePaused');
      }
      return String(q.phase);
    }

    function phaseTone(workspace) {
      if (workspace.isExternal) return 'brand';
      const q = workspace.queue;
      if (!q) return 'idle';
      return badgeTone(q.phase, q.enabled, workspace.waiting);
    }

    function permissionName(value, t) {
      if (value === 'read-only') return t('permReadOnly');
      if (value === 'workspace-write') return t('permWorkspace');
      if (value === 'danger-full-access') return t('permFull');
      return value;
    }

    function headlineFor(workspace, t) {
      const q = workspace.queue;
      if (q.phase === 'done') return t('headlineDone');
      if (q.phase === 'blocked') return t('headlineBlocked');
      if (q.phase === 'creating') return t('headlineCreating');
      if (q.phase === 'running') return q.enabled ? t('headlineRunning') : t('headlinePausedRunning');
      if (q.phase === 'ready') {
        if (q.enabled) return workspace.waiting ? t('phaseWaiting') : t('headlineQueued');
        return q.cursor === 0 ? t('headlineReady') : t('headlinePaused');
      }
      return '';
    }

    function Button(props) {
      const { variant, icon, children, ...rest } = props;
      const tone = variant === 'primary' ? ' fq-btn--primary' : variant === 'quiet' ? ' fq-btn--quiet' : '';
      return h(
        'button',
        { type: 'button', className: 'fq-btn' + tone, ...rest },
        icon ? h(Icon, { name: icon, size: 14 }) : null,
        children,
      );
    }

    function Notice({ kind, text, detail, t, onDismiss, children }) {
      const icon = kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info';
      return h(
        'div',
        {
          className: 'fq-notice fq-notice--' + kind,
          role: kind === 'error' ? 'alert' : 'status',
          'aria-live': kind === 'error' ? 'assertive' : 'polite',
        },
        h(Icon, { name: icon, size: 16, className: 'fq-noticeIcon' }),
        h(
          'div',
          { className: 'fq-noticeBody' },
          h('div', { className: 'fq-noticeText' }, text),
          children || null,
          detail
            ? h(
                'details',
                { className: 'fq-noticeDetail' },
                h('summary', null, t('commandReply')),
                h('pre', { className: 'fq-pre fq-code' }, detail),
              )
            : null,
        ),
        onDismiss
          ? h(
              'button',
              {
                type: 'button',
                className: 'fq-btn fq-btn--quiet fq-btn--icon',
                onClick: onDismiss,
                'aria-label': t('dismiss'),
                title: t('dismiss'),
              },
              h(Icon, { name: 'x', size: 14 }),
            )
          : null,
      );
    }

    function TaskDetail({
      workspaceId,
      index,
      task,
      t,
      history,
      session,
      onOpenSession,
      editable,
      modelChoices,
      permissionOptions,
      onChanged,
    }) {
      const [detail, setDetail] = useState(null);
      const [failure, setFailure] = useState(null);
      const [attempt, setAttempt] = useState(0);
      const [editing, setEditing] = useState(false);
      const [draft, setDraft] = useState(null);
      const [saving, setSaving] = useState(false);
      const [saveError, setSaveError] = useState(null);
      const [saved, setSaved] = useState(false);
      const [confirmDelete, setConfirmDelete] = useState(false);
      const [deleting, setDeleting] = useState(false);
      const [deleteError, setDeleteError] = useState(null);
      useEffect(() => {
        let stopped = false;
        const controller = new AbortController();
        setDetail(null);
        setFailure(null);
        const query = new URLSearchParams({ workspaceId, id: task.id }).toString();
        requestJson(apiPath('task') + '?' + query, { signal: controller.signal })
          .then((body) => {
            if (!stopped) setDetail(body.task);
          })
          .catch((error) => {
            if (!stopped) setFailure(String(error && error.message ? error.message : error));
          });
        return () => {
          stopped = true;
          controller.abort();
        };
      }, [workspaceId, task.id, attempt]);

      const currentModel = detail && detail.modelSelection ? detail.modelSelection : null;
      const currentModelKey = currentModel ? currentModel.provider + '\u0000' + currentModel.model : '';
      const currentPermission = detail && detail.permission ? detail.permission : '';
      const editModelChoices = (Array.isArray(modelChoices) ? modelChoices : []).map((choice) =>
        currentModelKey && choice.key === currentModelKey ? { ...choice, selection: currentModel } : choice,
      );
      if (currentModel && !editModelChoices.some((choice) => choice.key === currentModelKey)) {
        editModelChoices.push({
          key: currentModelKey,
          label: currentModel.provider + ' · ' + currentModel.model,
          selection: currentModel,
        });
      }
      const editPermissionOptions = Array.isArray(permissionOptions) ? permissionOptions : [];
      if (currentPermission && !editPermissionOptions.some((option) => option.value === currentPermission)) {
        editPermissionOptions.push({ value: currentPermission, name: currentPermission });
      }

      function beginEdit() {
        if (!detail || !editable) return;
        setDraft({
          title: detail.title || '',
          prompt: detail.prompt || '',
          evidence: detail.evidence || '',
          model: currentModelKey,
          permission: detail.permission || '',
        });
        setSaveError(null);
        setSaved(false);
        setConfirmDelete(false);
        setEditing(true);
      }

      async function saveEdit() {
        if (!draft || saving) return;
        if (!draft.prompt.trim()) {
          setSaveError(t('promptRequired'));
          return;
        }
        setSaving(true);
        setSaveError(null);
        try {
          const modelChoice = editModelChoices.find((choice) => choice.key === draft.model);
          const patch = {
            title: draft.title.trim() || null,
            prompt: draft.prompt,
            evidence: draft.evidence.trim() || null,
            modelSelection: modelChoice ? modelChoice.selection : null,
            permission: draft.permission || null,
          };
          await requestJson(apiPath('edit'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, index, task: patch }),
          });
          setEditing(false);
          setDraft(null);
          setSaved(true);
          setAttempt((value) => value + 1);
          if (onChanged) onChanged();
        } catch (error) {
          setSaveError(String(error && error.message ? error.message : error));
        } finally {
          setSaving(false);
        }
      }

      async function removeThisTask() {
        if (deleting) return;
        setDeleting(true);
        setDeleteError(null);
        try {
          await requestJson(apiPath('remove-task'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId, index }),
          });
          setConfirmDelete(false);
          setDeleting(false);
          if (onChanged) onChanged(t('deleteSuccess'));
        } catch (error) {
          setDeleteError(String(error && error.message ? error.message : error));
          setDeleting(false);
        }
      }

      if (editing && draft) {
        return h(
          'div',
          { className: 'fq-taskDetail' },
          h(
            'div',
            { className: 'fq-editForm' },
            h(
              'div',
              { className: 'fq-editHead' },
              h('strong', null, t('editTask')),
              h('span', { className: 'fq-muted' }, t('editHint')),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('editTitleLabel')),
              h('input', {
                className: 'fq-input',
                value: draft.title,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, title: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('addPromptLabel')),
              h('textarea', {
                className: 'fq-textarea',
                value: draft.prompt,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, prompt: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('evidence')),
              h('span', { className: 'fq-fieldHint' }, t('editEvidenceHint')),
              h('input', {
                className: 'fq-input',
                value: draft.evidence,
                disabled: saving,
                onChange: (event) => setDraft({ ...draft, evidence: event.target.value }),
              }),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('modelLabel')),
              h(
                'select',
                {
                  className: 'fq-select',
                  value: draft.model,
                  disabled: saving,
                  onChange: (event) => setDraft({ ...draft, model: event.target.value }),
                },
                h('option', { value: '' }, t('modelDefaultOption')),
                ...editModelChoices.map((choice) => h('option', { key: choice.key, value: choice.key }, choice.label)),
              ),
            ),
            h(
              'label',
              { className: 'fq-field' },
              h('span', { className: 'fq-fieldLabel' }, t('permissionLabel')),
              h(
                'select',
                {
                  className: 'fq-select',
                  value: draft.permission,
                  disabled: saving,
                  onChange: (event) => setDraft({ ...draft, permission: event.target.value }),
                },
                h('option', { value: '' }, t('permissionDefaultOption')),
                ...editPermissionOptions.map((option) =>
                  h(
                    'option',
                    {
                      key: option.value,
                      value: option.value,
                      title: option.description || option.name,
                    },
                    ['read-only', 'workspace-write', 'danger-full-access'].includes(option.value)
                      ? permissionName(option.value, t)
                      : option.name || option.value,
                  ),
                ),
              ),
            ),
            saveError ? h('p', { className: 'fq-errorText' }, saveError) : null,
            h(
              'div',
              { className: 'fq-formRow' },
              h(
                Button,
                { variant: 'primary', disabled: saving, onClick: saveEdit },
                saving ? t('needing') : t('saveEdit'),
              ),
              h(
                Button,
                {
                  disabled: saving,
                  onClick: () => {
                    setEditing(false);
                    setDraft(null);
                    setSaveError(null);
                  },
                },
                t('cancel'),
              ),
            ),
          ),
        );
      }

      return h(
        'div',
        { className: 'fq-taskDetail' },
        h('div', { className: 'fq-detailLabel' }, t('promptTitle')),
        failure
          ? h(
              'div',
              null,
              h('p', { className: 'fq-errorText' }, t('loadFailed') + failure),
              h(
                'button',
                { type: 'button', className: 'fq-btn', onClick: () => setAttempt((value) => value + 1) },
                t('retryLoad'),
              ),
            )
          : detail
            ? h('pre', { className: 'fq-pre' }, detail.prompt)
            : h('p', { className: 'fq-muted' }, t('needing')),
        task.modelSelection
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('modelLabel')),
              h(
                'code',
                { className: 'fq-mono' },
                task.modelSelection.provider +
                  ' / ' +
                  task.modelSelection.model +
                  (task.modelSelection.reasoningEffort ? ' · ' + task.modelSelection.reasoningEffort : ''),
              ),
            )
          : null,
        task.permission
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('permissionLabel')),
              h('span', null, permissionName(task.permission, t)),
            )
          : null,
        task.evidence
          ? h(
              'div',
              { className: 'fq-evidence' },
              h('span', { className: 'fq-detailLabel' }, t('evidence')),
              h('code', { className: 'fq-mono' }, task.evidence),
              h('span', { className: 'fq-detailLabel' }, t('evidenceNote')),
            )
          : null,
        saved ? h('p', { className: 'fq-muted' }, t('editSaved')) : null,
        confirmDelete
          ? h(
              'div',
              { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('deleteConfirm') },
              h('h4', null, t('deleteConfirm')),
              h('p', null, t('deleteConfirmBody')),
              deleteError ? h('p', { className: 'fq-errorText' }, deleteError) : null,
              h(
                'div',
                { className: 'fq-formRow' },
                h(
                  Button,
                  { variant: 'primary', disabled: deleting, onClick: removeThisTask },
                  deleting ? t('needing') : t('confirmDelete'),
                ),
                h(
                  Button,
                  {
                    disabled: deleting,
                    onClick: () => {
                      setConfirmDelete(false);
                      setDeleteError(null);
                    },
                  },
                  t('cancel'),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'fq-taskFoot' },
          history && history.finished ? h('span', null, t('finishedAt') + ' ' + formatDate(history.finished)) : null,
          editable && detail
            ? h('button', { type: 'button', className: 'fq-link', onClick: beginEdit }, t('editTask'))
            : null,
          editable && detail
            ? h(
                'button',
                {
                  type: 'button',
                  className: 'fq-link fq-dangerLink',
                  onClick: () => {
                    setConfirmDelete(true);
                    setDeleteError(null);
                  },
                },
                t('deleteTask'),
              )
            : null,
          session
            ? h(
                'button',
                { type: 'button', className: 'fq-link', onClick: () => onOpenSession(session) },
                t('openSession'),
              )
            : null,
        ),
      );
    }

    function TaskRow({
      task,
      index,
      state,
      history,
      q,
      workspaceId,
      t,
      expanded,
      onToggle,
      onOpenSession,
      modelChoices,
      permissionOptions,
      onChanged,
    }) {
      const label = state === 'done' ? t('taskDone') : state === 'active' ? t('taskCurrent') : t('taskUpcoming');
      const editable =
        state === 'upcoming' || (state === 'active' && (q.phase === 'blocked' || (q.phase === 'ready' && !q.enabled)));
      let session = null;
      if (state === 'active') session = q.session;
      if (history) session = history.session;
      return h(
        'li',
        { className: 'fq-task fq-task--' + state },
        h(
          'div',
          { className: 'fq-taskRow' },
          h(
            'button',
            {
              type: 'button',
              className: 'fq-taskToggle',
              'aria-expanded': expanded ? 'true' : 'false',
              onClick: () => onToggle(task.id),
            },
            h(
              'span',
              { className: 'fq-taskIndex', 'aria-hidden': true },
              state === 'done' ? h(Icon, { name: 'check', size: 14 }) : String(index + 1).padStart(2, '0'),
            ),
            h(
              'span',
              { className: 'fq-taskText' },
              h('span', { className: 'fq-taskTitle' }, task.title || task.id),
              h('span', { className: 'fq-taskSub' }, task.id + (task.evidence ? ' · ' + task.evidence : '')),
            ),
            h('span', { className: 'fq-taskState' }, label),
            h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
          ),
        ),
        expanded
          ? h(TaskDetail, {
              workspaceId,
              index,
              task,
              t,
              history,
              session,
              onOpenSession,
              editable,
              modelChoices,
              permissionOptions,
              onChanged,
            })
          : null,
      );
    }

    function FlowQueuePage(props) {
      const { t } = props;
      const [selectedId, setSelectedId] = useState(() => {
        try {
          return window.localStorage.getItem(STORAGE_KEY) || '';
        } catch {
          return '';
        }
      });
      const [refreshTick, setRefreshTick] = useState(0);
      const { snapshot, failure, loading } = useFlowSnapshot(refreshTick);
      const [notice, setNotice] = useState(null);
      const [pending, setPending] = useState(null);
      const [confirm, setConfirm] = useState(null);
      const [entryTab, setEntryTab] = useState('plan');
      const [taskFilter, setTaskFilter] = useState('all');
      const [planText, setPlanText] = useState('');
      const [addId, setAddId] = useState('');
      const [addPrompt, setAddPrompt] = useState('');
      const [expandedTask, setExpandedTask] = useState(null);
      const [addModel, setAddModel] = useState('');
      const [addPermission, setAddPermission] = useState('');
      const [modelCatalog, setModelCatalog] = useState(null);
      const [permissionCatalog, setPermissionCatalog] = useState(null);

      useEffect(() => {
        let alive = true;
        const controller = new AbortController();
        requestJson(apiPath('catalog'), { signal: controller.signal })
          .then((body) => {
            if (!alive) return;
            setModelCatalog(body.models);
            setPermissionCatalog(body.permissions);
          })
          .catch(() => {});
        return () => {
          alive = false;
          controller.abort();
        };
      }, []);

      const modelChoices = [];
      if (modelCatalog && Array.isArray(modelCatalog.groups)) {
        for (const group of modelCatalog.groups) {
          for (const model of group.models || []) {
            modelChoices.push({
              key: group.id + '\u0000' + model.id,
              label: (group.name || group.id) + ' · ' + (model.name || model.id),
              selection: {
                provider: group.id,
                model: model.id,
                ...(model.reasoning && model.reasoning.defaultEffort
                  ? { reasoningEffort: model.reasoning.defaultEffort }
                  : {}),
              },
            });
          }
        }
      }
      const catalogPermissions =
        permissionCatalog && Array.isArray(permissionCatalog.options) ? permissionCatalog.options : null;
      const permissionOptions =
        catalogPermissions && catalogPermissions.length
          ? catalogPermissions
          : [
              { value: 'read-only', name: t('permReadOnly') },
              { value: 'workspace-write', name: t('permWorkspace') },
              { value: 'danger-full-access', name: t('permFull') },
            ];

      const workspaces = snapshot && Array.isArray(snapshot.workspaces) ? snapshot.workspaces : [];
      const selected =
        workspaces.find((w) => w.id === selectedId) ||
        workspaces.find((w) => w.queue || w.isExternal) ||
        workspaces[0] ||
        null;
      const q = selected && selected.queue ? selected.queue : null;
      const current = q && q.cursor < q.total ? q.tasks[q.cursor] : null;
      const canReset = Boolean(q && !q.enabled && q.phase !== 'creating' && q.phase !== 'running');
      const canAdd = Boolean(
        selected && !selected.isExternal && !selected.readError && (!q || !['blocked', 'done'].includes(q.phase)),
      );
      const queueModelValue =
        q && q.modelSelection ? q.modelSelection.provider + '\u0000' + q.modelSelection.model : '';
      const queueModelChoices = modelChoices.map((choice) =>
        queueModelValue && choice.key === queueModelValue ? { ...choice, selection: q.modelSelection } : choice,
      );
      if (queueModelValue && !queueModelChoices.some((choice) => choice.key === queueModelValue)) {
        queueModelChoices.push({
          key: queueModelValue,
          label: q.modelSelection.provider + ' · ' + q.modelSelection.model,
          selection: q.modelSelection,
        });
      }

      useEffect(() => {
        setNotice(null);
        setConfirm(null);
        setExpandedTask(null);
        setEntryTab('plan');
        setTaskFilter('all');
      }, [selected && selected.id]);

      useEffect(() => {
        if (confirm === 'retry' && !(q && q.phase === 'blocked')) setConfirm(null);
        if (confirm === 'reset' && !canReset) setConfirm(null);
      }, [confirm, q && q.phase, q && q.enabled, canReset]);

      async function run(key, input, successText, extra) {
        if (!selected || pending) return;
        setPending(key);
        setNotice(null);
        try {
          const body = await requestJson(apiPath('command'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(extra ? { workspaceId: selected.id, ...extra } : { workspaceId: selected.id, input }),
          });
          setNotice({ kind: 'success', text: successText || t('actionDone'), detail: body.text });
          if (key === 'load') setPlanText('');
          if (key === 'add') {
            setAddId('');
            setAddPrompt('');
            setAddModel('');
            setAddPermission('');
          }
          setConfirm(null);
        } catch (error) {
          setNotice({ kind: 'error', text: String(error && error.message ? error.message : error) });
        } finally {
          setPending(null);
          setRefreshTick((value) => value + 1);
        }
      }

      async function changeQueueModel(value) {
        if (!selected || !q || pending) return;
        const choice = queueModelChoices.find((choice) => choice.key === value);
        setPending('queue-model');
        setNotice(null);
        try {
          const body = await requestJson(apiPath('queue-model'), {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ workspaceId: selected.id, modelSelection: choice ? choice.selection : null }),
          });
          setNotice({ kind: 'success', text: t('queueModelSaved'), detail: body.text });
          setRefreshTick((value) => value + 1);
        } catch (error) {
          setNotice({ kind: 'error', text: String(error && error.message ? error.message : error) });
        } finally {
          setPending(null);
        }
      }

      function chooseWorkspace(id) {
        if (pending) return;
        setSelectedId(id);
        try {
          window.localStorage.setItem(STORAGE_KEY, id);
        } catch {}
      }

      function tryOpenSession(sessionId) {
        if (!sessionId) return;
        let opened = false;
        try {
          opened = props.openSession(sessionId);
        } catch {
          opened = false;
        }
        if (!opened) setNotice({ kind: 'error', text: t('openSessionFailed') });
      }

      function submitPlan() {
        if (pending) return;
        const text = planText.trim();
        if (!text) {
          setNotice({ kind: 'error', text: t('planRequired') });
          return;
        }
        try {
          JSON.parse(text);
        } catch (error) {
          setNotice({
            kind: 'error',
            text: t('jsonInvalid') + ' ' + String(error && error.message ? error.message : error),
          });
          return;
        }
        run('load', 'load ' + text, t('loadSuccess'));
      }

      function submitAdd() {
        if (pending) return;
        const id = addId.trim();
        const prompt = addPrompt.trim();
        if (!id || !prompt) {
          setNotice({ kind: 'error', text: t('addRequired') });
          return;
        }
        const modelChoice = modelChoices.find((choice) => choice.key === addModel);
        const task = { id, prompt };
        if (modelChoice) task.modelSelection = modelChoice.selection;
        if (addPermission) task.permission = addPermission;
        run('add', undefined, t('addSuccess'), { task });
      }

      function addOptionFields() {
        const optionElements = [
          h('option', { key: 'model-default', value: '' }, t('modelDefaultOption')),
          ...modelChoices.map((choice) => h('option', { key: choice.key, value: choice.key }, choice.label)),
        ];
        const modelField = h(
          'label',
          { key: 'model', className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t('modelLabel')),
          h(
            'select',
            {
              className: 'fq-select',
              value: addModel,
              disabled: Boolean(pending),
              onChange: (event) => setAddModel(event.target.value),
            },
            ...optionElements,
          ),
        );
        const permissionElements = [
          h('option', { key: 'permission-default', value: '' }, t('permissionDefaultOption')),
          ...permissionOptions.map((option) =>
            h(
              'option',
              {
                key: option.value,
                value: option.value,
                title: option.description || option.name,
              },
              ['read-only', 'workspace-write', 'danger-full-access'].includes(option.value)
                ? permissionName(option.value, t)
                : option.name || option.value,
            ),
          ),
        ];
        const permissionField = h(
          'label',
          { key: 'permission', className: 'fq-field' },
          h('span', { className: 'fq-fieldLabel' }, t('permissionLabel')),
          h(
            'select',
            {
              className: 'fq-select',
              value: addPermission,
              disabled: Boolean(pending),
              onChange: (event) => setAddPermission(event.target.value),
            },
            ...permissionElements,
          ),
        );
        return [modelField, permissionField];
      }

      const sideItems = workspaces.map((workspace) => {
        const isActive = Boolean(selected && workspace.id === selected.id);
        const qq = workspace.queue;
        let meta;
        if (workspace.isExternal) meta = t('externalBadge');
        else if (!qq) meta = t('noQueue');
        else meta = qq.cursor + '/' + qq.total;
        return h(
          'button',
          {
            key: workspace.id,
            type: 'button',
            className: 'fq-ws',
            'aria-current': isActive ? 'page' : undefined,
            'aria-label': (workspace.title || workspace.path) + ' — ' + phaseLabel(workspace, t),
            disabled: Boolean(pending),
            title: workspace.path,
            onClick: () => chooseWorkspace(workspace.id),
          },
          h('span', { className: 'fq-wsDot', 'data-tone': phaseTone(workspace), 'aria-hidden': true }),
          h(
            'span',
            { className: 'fq-wsCopy' },
            h('span', { className: 'fq-wsTitle' }, workspace.title || workspace.path),
            h('span', { className: 'fq-wsPath' }, workspace.path),
          ),
          h('span', { className: 'fq-wsMeta' }, meta),
        );
      });

      let mainContent = null;
      if (!snapshot) {
        mainContent = h(
          'section',
          { className: 'fq-card fq-workspaceEmpty' },
          h('div', null, loading ? t('refreshing') : t('loadFailed') + (failure || '')),
        );
      } else if (!selected) {
        mainContent = h('section', { className: 'fq-card fq-workspaceEmpty' }, h('p', null, t('noWorkspaces')));
      } else if (selected.isExternal) {
        const ext = selected.external || {};
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h(
            'div',
            { className: 'fq-badges' },
            h('span', { className: 'fq-badge fq-badge--brand' }, t('externalBadge')),
          ),
          h('h2', { className: 'fq-headline' }, t('externalTitle')),
          h('p', { className: 'fq-sub' }, t('externalBody')),
          ext.error ? h('p', { className: 'fq-muted' }, t('externalReadFailed') + ext.error) : null,
          h(
            'dl',
            { className: 'fq-facts' },
            h('div', { className: 'fq-fact' }, h('dt', null, t('externalItem')), h('dd', null, ext.item || '—')),
            h('div', { className: 'fq-fact' }, h('dt', null, t('externalPhase')), h('dd', null, ext.phase || '—')),
            h(
              'div',
              { className: 'fq-fact' },
              h('dt', null, t('externalSession')),
              h(
                'dd',
                null,
                ext.session
                  ? h(
                      'span',
                      { className: 'fq-sessionRow' },
                      h('span', { className: 'fq-mono' }, ext.session),
                      h(
                        'button',
                        { type: 'button', className: 'fq-link', onClick: () => tryOpenSession(ext.session) },
                        t('openSession'),
                      ),
                    )
                  : '—',
              ),
            ),
          ),
        );
      } else if (selected.readError) {
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h('h2', { className: 'fq-headline' }, t('readErrorTitle')),
          h('pre', { className: 'fq-errorText' }, selected.readError),
          h('p', { className: 'fq-muted' }, '~/.dsh/flow-queue'),
        );
      } else if (!q) {
        mainContent = h(
          'section',
          { className: 'fq-card' },
          h('div', { className: 'fq-emptyIcon', 'aria-hidden': true }, h(Icon, { name: 'queue', size: 24 })),
          h('h2', { className: 'fq-headline' }, t('headlineEmpty')),
          h('p', { className: 'fq-sub' }, t('emptyHint')),
          h(
            'div',
            { className: 'fq-tabRow', role: 'tablist', 'aria-label': t('headlineEmpty') },
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'fq-tab',
                'aria-selected': entryTab === 'plan' ? 'true' : 'false',
                onClick: () => setEntryTab('plan'),
              },
              t('tabPlan'),
            ),
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                className: 'fq-tab',
                'aria-selected': entryTab === 'add' ? 'true' : 'false',
                onClick: () => setEntryTab('add'),
              },
              t('tabAdd'),
            ),
          ),
          entryTab === 'plan'
            ? h(
                'div',
                { className: 'fq-form' },
                h(
                  'label',
                  { className: 'fq-field', htmlFor: 'fq-plan-json' },
                  h('span', { className: 'fq-fieldLabel' }, t('planLabel')),
                  h('span', { className: 'fq-fieldHint' }, t('planHint')),
                  h('textarea', {
                    id: 'fq-plan-json',
                    className: 'fq-textarea fq-textarea--code',
                    value: planText,
                    onChange: (event) => setPlanText(event.target.value),
                    spellCheck: false,
                    placeholder: SAMPLE_PLAN,
                  }),
                ),
                h(
                  'div',
                  { className: 'fq-formRow' },
                  h(
                    Button,
                    { variant: 'primary', icon: 'plus', disabled: Boolean(pending), onClick: submitPlan },
                    pending === 'load' ? t('needing') : t('loadPlan'),
                  ),
                  h(
                    Button,
                    { variant: 'quiet', onClick: () => setPlanText(SAMPLE_PLAN), disabled: Boolean(pending) },
                    t('useSample'),
                  ),
                ),
              )
            : h(
                'div',
                { className: 'fq-form' },
                h(
                  'label',
                  { className: 'fq-field', htmlFor: 'fq-add-id' },
                  h('span', { className: 'fq-fieldLabel' }, t('addIdLabel')),
                  h('span', { className: 'fq-fieldHint' }, t('addIdHint')),
                  h('input', {
                    id: 'fq-add-id',
                    className: 'fq-input',
                    value: addId,
                    onChange: (event) => setAddId(event.target.value),
                    placeholder: 'MAP',
                    autoCapitalize: 'off',
                    spellCheck: false,
                  }),
                ),
                h(
                  'label',
                  { className: 'fq-field', htmlFor: 'fq-add-prompt' },
                  h('span', { className: 'fq-fieldLabel' }, t('addPromptLabel')),
                  h('span', { className: 'fq-fieldHint' }, t('addPromptHint')),
                  h('textarea', {
                    id: 'fq-add-prompt',
                    className: 'fq-textarea',
                    value: addPrompt,
                    onChange: (event) => setAddPrompt(event.target.value),
                  }),
                ),
                ...addOptionFields(),
                h(
                  'div',
                  { className: 'fq-formRow' },
                  h(
                    Button,
                    { variant: 'primary', icon: 'plus', disabled: Boolean(pending), onClick: submitAdd },
                    pending === 'add' ? t('needing') : t('addTask'),
                  ),
                ),
                h('p', { className: 'fq-muted' }, t('addFormHint')),
              ),
        );
      }

      if (selected && q) {
        const actions = [];
        if (q.enabled) {
          actions.push(
            h(
              Button,
              {
                key: 'pause',
                icon: 'pause',
                disabled: Boolean(pending),
                onClick: () => run('pause', 'pause', t('pauseSuccess')),
              },
              pending === 'pause' ? t('needing') : t('pause'),
            ),
          );
        } else if (q.phase === 'ready' || q.phase === 'running') {
          actions.push(
            h(
              Button,
              {
                key: 'start',
                variant: 'primary',
                icon: 'play',
                disabled: Boolean(pending),
                onClick: () => run('start', 'start', q.cursor === 0 ? t('startSuccess') : t('resumeSuccess')),
              },
              pending === 'start' ? t('needing') : q.cursor === 0 ? t('start') : t('resume'),
            ),
          );
        }
        if (q.phase === 'blocked' && current) {
          actions.push(
            h(
              Button,
              {
                key: 'retry',
                variant: 'primary',
                icon: 'retry',
                disabled: Boolean(pending),
                onClick: () => setConfirm('retry'),
              },
              t('retryTask'),
            ),
          );
        }
        if (canReset) {
          actions.push(
            h(
              Button,
              {
                key: 'archive',
                variant: q.phase === 'done' ? 'primary' : undefined,
                icon: 'archive',
                disabled: Boolean(pending),
                onClick: () => setConfirm('reset'),
              },
              t('archive'),
            ),
          );
        }

        const pct = q.total ? Math.round((q.cursor / q.total) * 100) : 0;
        const sub =
          q.phase === 'done'
            ? t('doneHint')
            : q.phase === 'ready' && q.enabled && selected.waiting
              ? t('waitingHint')
              : '';
        const history = (taskId) => {
          if (!Array.isArray(q.history)) return null;
          return q.history.find((entry) => entry.id === taskId) || null;
        };
        const taskRows = q.tasks
          .map((task, index) => ({ task, index }))
          .filter(({ index }) =>
            taskFilter === 'all' ? true : taskFilter === 'done' ? index < q.cursor : index >= q.cursor,
          )
          .map(({ task, index }) =>
            h(TaskRow, {
              key: task.id,
              task,
              index,
              state: index < q.cursor ? 'done' : index === q.cursor && q.phase !== 'done' ? 'active' : 'upcoming',
              history: history(task.id),
              q,
              workspaceId: selected.id,
              t,
              expanded: expandedTask === task.id,
              onToggle: (id) => setExpandedTask((value) => (value === id ? null : id)),
              onOpenSession: tryOpenSession,
              modelChoices,
              permissionOptions,
              onChanged: (message) => {
                setRefreshTick((value) => value + 1);
                if (message) setNotice({ kind: 'success', text: message });
              },
            }),
          );
        const statusTone = phaseTone(selected);
        const resetConfirm = confirm === 'reset' && canReset;
        const retryConfirm = confirm === 'retry' && q.phase === 'blocked' && current;
        const showAppend = canAdd;

        mainContent = [
          h(
            'section',
            { key: 'summary', className: 'fq-card' },
            h(
              'div',
              { className: 'fq-summaryHead' },
              h(
                'div',
                null,
                h(
                  'div',
                  { className: 'fq-badges' },
                  h('span', { className: 'fq-badge fq-badge--' + statusTone }, phaseLabel(selected, t)),
                ),
                h('h2', { className: 'fq-headline' }, headlineFor(selected, t)),
                sub ? h('p', { className: 'fq-sub' }, sub) : null,
              ),
              h('div', { className: 'fq-actions' }, ...actions),
            ),
            h(
              'div',
              {
                className: 'fq-progress',
                role: 'progressbar',
                'aria-label': t('progressLabel'),
                'aria-valuemin': 0,
                'aria-valuemax': q.total,
                'aria-valuenow': q.cursor,
              },
              h('div', { className: 'fq-progressFill', style: { width: pct + '%' } }),
            ),
            h(
              'div',
              { className: 'fq-progressMeta' },
              h('span', null, q.cursor + ' / ' + q.total + ' ' + t('completedSuffix')),
              h('span', null, pct + '%'),
            ),
            h(
              'div',
              { className: 'fq-modelSetting' },
              h('label', { className: 'fq-fieldLabel', htmlFor: 'fq-queue-default-model' }, t('queueDefaultModel')),
              h(
                'select',
                {
                  id: 'fq-queue-default-model',
                  className: 'fq-select fq-queueSelect',
                  value: queueModelValue,
                  disabled: Boolean(pending),
                  onChange: (event) => changeQueueModel(event.target.value),
                },
                h('option', { value: '' }, t('queueModelDefaultOption')),
                ...queueModelChoices.map((choice) => h('option', { key: choice.key, value: choice.key }, choice.label)),
              ),
              h('span', { className: 'fq-fieldHint' }, t('queueModelHint')),
            ),
            h(
              'dl',
              { className: 'fq-facts' },
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('currentTask')),
                h('dd', null, current ? current.id + ' · ' + (current.title || current.id) : t('noCurrentTask')),
              ),
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('currentSession')),
                h(
                  'dd',
                  null,
                  q.session
                    ? h(
                        'span',
                        { className: 'fq-sessionRow' },
                        h('span', { className: 'fq-mono' }, q.session),
                        h(
                          'button',
                          { type: 'button', className: 'fq-link', onClick: () => tryOpenSession(q.session) },
                          t('openSession'),
                        ),
                      )
                    : t('noSession'),
                ),
              ),
              h(
                'div',
                { className: 'fq-fact' },
                h('dt', null, t('stateUpdatedAt')),
                h('dd', null, selected.updatedAt ? formatDate(selected.updatedAt) : '—'),
              ),
            ),
            q.phase === 'blocked'
              ? h(
                  'div',
                  { className: 'fq-blocked', role: 'alert' },
                  h(Icon, { name: 'alert', size: 16, className: 'fq-noticeIcon' }),
                  h(
                    'div',
                    { className: 'fq-blockedBody' },
                    h('strong', null, t('blockedTitle')),
                    h('pre', { className: 'fq-errorText' }, q.error || '—'),
                    h('p', null, t('blockedHelp')),
                  ),
                )
              : null,
            retryConfirm
              ? h(
                  'div',
                  { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('confirmRetryTitle') },
                  h('h4', null, t('confirmRetryTitle')),
                  h('p', null, t('confirmRetryBody')),
                  h(
                    'div',
                    { className: 'fq-formRow' },
                    h(
                      Button,
                      {
                        variant: 'primary',
                        icon: 'retry',
                        disabled: Boolean(pending),
                        onClick: () => run('retry', 'retry ' + current.id, t('retrySuccess')),
                      },
                      pending === 'retry' ? t('needing') : t('confirmRetry'),
                    ),
                    h(Button, { onClick: () => setConfirm(null), disabled: Boolean(pending) }, t('cancel')),
                  ),
                )
              : null,
            resetConfirm
              ? h(
                  'div',
                  { className: 'fq-confirm', role: 'alertdialog', 'aria-label': t('confirmResetTitle') },
                  h('h4', null, t('confirmResetTitle')),
                  h('p', null, t('confirmResetBody')),
                  h(
                    'div',
                    { className: 'fq-formRow' },
                    h(
                      Button,
                      {
                        variant: 'primary',
                        icon: 'archive',
                        disabled: Boolean(pending),
                        onClick: () => run('reset', 'reset CONFIRM', t('resetSuccess')),
                      },
                      pending === 'reset' ? t('needing') : t('confirmReset'),
                    ),
                    h(Button, { onClick: () => setConfirm(null), disabled: Boolean(pending) }, t('cancel')),
                  ),
                )
              : null,
          ),
          h(
            'section',
            { key: 'tasks', className: 'fq-card' },
            h(
              'div',
              { className: 'fq-cardHeader' },
              h('h3', { className: 'fq-h3' }, t('tasksTitle')),
              h('span', { className: 'fq-count' }, q.cursor + '/' + q.total),
            ),
            h(
              'div',
              { className: 'fq-filterRow', role: 'group', 'aria-label': t('tasksTitle') },
              ...[
                ['all', 'filterAll'],
                ['open', 'filterOpen'],
                ['done', 'filterDone'],
              ].map(([value, key]) =>
                h(
                  'button',
                  {
                    key: value,
                    type: 'button',
                    className: 'fq-filter',
                    'aria-pressed': taskFilter === value ? 'true' : 'false',
                    onClick: () => setTaskFilter(value),
                  },
                  t(key),
                ),
              ),
            ),
            q.tasks.length
              ? taskRows.length
                ? h('ol', { className: 'fq-taskList' }, ...taskRows)
                : h('p', { className: 'fq-muted' }, t('noFilteredTasks'))
              : h('p', { className: 'fq-muted' }, t('noTasks')),
            q.rules
              ? h(
                  'details',
                  { className: 'fq-fold', style: { marginTop: '12px' } },
                  h(
                    'summary',
                    { className: 'fq-summary fq-foldHead', style: { padding: '10px 0 0' } },
                    h('span', null, t('rulesTitle')),
                    h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
                  ),
                  h('pre', { className: 'fq-pre', style: { marginBottom: 0 } }, q.rules),
                )
              : null,
          ),
          h(
            'section',
            { key: 'add', className: 'fq-card fq-fold', style: { padding: 0 } },
            h(
              'details',
              null,
              h(
                'summary',
                { className: 'fq-summary fq-foldHead' },
                h(
                  'span',
                  { className: 'fq-inline', style: { display: 'inline-flex', alignItems: 'center', gap: '6px' } },
                  h(Icon, { name: 'plus', size: 14 }),
                  t('addSection'),
                ),
                h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
              ),
              h(
                'div',
                { className: 'fq-foldBody' },
                showAppend
                  ? h(
                      'div',
                      { className: 'fq-form' },
                      h(
                        'label',
                        { className: 'fq-field', htmlFor: 'fq-add-id' },
                        h('span', { className: 'fq-fieldLabel' }, t('addIdLabel')),
                        h('span', { className: 'fq-fieldHint' }, t('addIdHint')),
                        h('input', {
                          id: 'fq-add-id',
                          className: 'fq-input',
                          value: addId,
                          onChange: (event) => setAddId(event.target.value),
                          placeholder: 'MAP',
                          autoCapitalize: 'off',
                          spellCheck: false,
                        }),
                      ),
                      h(
                        'label',
                        { className: 'fq-field', htmlFor: 'fq-add-prompt' },
                        h('span', { className: 'fq-fieldLabel' }, t('addPromptLabel')),
                        h('span', { className: 'fq-fieldHint' }, t('addPromptHint')),
                        h('textarea', {
                          id: 'fq-add-prompt',
                          className: 'fq-textarea',
                          value: addPrompt,
                          onChange: (event) => setAddPrompt(event.target.value),
                        }),
                      ),
                      ...addOptionFields(),
                      h(
                        'div',
                        { className: 'fq-formRow' },
                        h(
                          Button,
                          { variant: 'primary', icon: 'plus', disabled: Boolean(pending), onClick: submitAdd },
                          pending === 'add' ? t('needing') : t('addTask'),
                        ),
                      ),
                      h('p', { className: 'fq-muted' }, t('addFormHint')),
                    )
                  : h(
                      'p',
                      { className: 'fq-muted', style: { marginTop: 0 } },
                      q.phase === 'blocked' || q.phase === 'done' ? t('addBlockedStopped') : t('addBlockedHint'),
                    ),
              ),
            ),
          ),
        ];
      }

      const header = h(
        'header',
        { className: 'fq-top' },
        h(
          'div',
          null,
          h('div', { className: 'fq-kicker' }, 'DSH Flow Queue'),
          h('h1', { className: 'fq-title' }, t('pageTitle')),
          h('p', { className: 'fq-lead' }, t('pageLead')),
        ),
        h(
          'div',
          { className: 'fq-topRight' },
          h(
            Button,
            {
              icon: 'info',
              variant: 'quiet',
              onClick: () => {
                const help = document.getElementById('fq-help');
                if (help) {
                  help.open = true;
                  help.scrollIntoView({ block: 'start' });
                }
              },
            },
            t('helpTitle'),
          ),
          h(
            'span',
            { className: 'fq-statusText' },
            loading
              ? t('refreshing')
              : snapshot && snapshot.now
                ? t('refreshedAt') + ' ' + formatClock(snapshot.now)
                : '',
          ),
          h(
            Button,
            {
              icon: 'refresh',
              variant: 'quiet',
              disabled: loading,
              onClick: () => setRefreshTick((value) => value + 1),
            },
            loading ? t('refreshing') : t('refresh'),
          ),
        ),
      );

      const sidebar = h(
        'aside',
        { className: 'fq-side' },
        h(
          'div',
          { className: 'fq-sideHead' },
          h('span', { className: 'fq-sideTitle' }, t('workspaces')),
          h('span', { className: 'fq-sideCount' }, String(workspaces.length)),
        ),
        h('div', { className: 'fq-workspaceList', role: 'navigation', 'aria-label': t('workspaces') }, ...sideItems),
        h('p', { className: 'fq-sideNote' }, t('workspaceNote')),
      );

      return h(
        'div',
        { className: 'fq-page' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'fq-shell' },
          header,
          failure && snapshot
            ? h(
                'div',
                { style: { marginTop: '14px' } },
                h(
                  Notice,
                  { kind: 'error', text: t('loadFailed') + failure, t },
                  h(
                    'button',
                    { type: 'button', className: 'fq-btn', onClick: () => setRefreshTick((value) => value + 1) },
                    t('retryLoad'),
                  ),
                ),
              )
            : null,
          notice
            ? h(
                'div',
                { style: { marginTop: '14px' } },
                h(Notice, {
                  kind: notice.kind,
                  text: notice.text,
                  detail: notice.detail,
                  t,
                  onDismiss: () => setNotice(null),
                }),
              )
            : null,
          h(
            'div',
            { className: 'fq-grid' },
            sidebar,
            h('main', { className: 'fq-main' }, Array.isArray(mainContent) ? mainContent : mainContent),
          ),
          h(
            'details',
            { className: 'fq-help', id: 'fq-help' },
            h(
              'summary',
              { className: 'fq-helpSummary' },
              h('span', null, h(Icon, { name: 'info', size: 15 }), t('helpTitle')),
              h(Icon, { name: 'chevron', size: 14, className: 'fq-chev' }),
            ),
            h(
              'div',
              { className: 'fq-helpBody' },
              h('p', null, t('helpHow')),
              h(
                'ul',
                null,
                h('li', null, t('helpFields')),
                h('li', null, t('helpComplete')),
                h('li', null, t('helpBoundary')),
                h('li', null, t('helpState')),
                h('li', null, t('helpExternal')),
              ),
              h('p', null, t('helpCommands')),
              h('pre', { className: 'fq-pre fq-code' }, COMMANDS),
            ),
          ),
          h('div', { className: 'fq-footer' }, t('footer')),
        ),
      );
    }

    function QueueNavIcon({ size = 18, active }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 36 36',
          fill: 'none',
          'aria-hidden': true,
          focusable: 'false',
          style: { display: 'block', opacity: active ? 1 : 0.82 },
        },
        h('rect', { x: 6.5, y: 5, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8' }),
        h('path', {
          d: 'M12 8.75l2.1 2.1 4-4.2',
          stroke: '#fff',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('rect', { x: 6.5, y: 14.25, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8', 'fill-opacity': 0.38 }),
        h('rect', { x: 6.5, y: 23.5, width: 23, height: 7.5, rx: 3.75, fill: '#4f6fd8', 'fill-opacity': 0.18 }),
        h('circle', { cx: 26, cy: 27.25, r: 6.25, fill: '#e8a33d' }),
        h('path', {
          d: 'M26 23.8v6.4M23.6 27.8l2.4 2.4 2.4-2.4',
          stroke: '#fff',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }));
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: 'dsh-flow-queue',
              order: 30,
              label: () => t('panelLabel'),
            },
            QueueNavIcon,
          ),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register(
            {
              name: 'main',
              key: 'dsh-flow-queue',
              locale: NS,
            },
            (props) =>
              h(FlowQueuePage, {
                ...props,
                openSession: (sessionId) => {
                  const service = ctx.get('uiWorkspace');
                  if (!service || typeof service.openSession !== 'function') return false;
                  service.openSession(sessionId);
                  return true;
                },
              }),
          ),
        );
      },
    };
  },
});
