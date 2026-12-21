window.__ModuleLoader__.load({
  id: 'dsh-bridge-host',
  factory(require) {
    const React = require('react');
    const route = 'codex-dsh-bridge/switch';
    const activeSession = (ctx) =>
      Object.values(ctx.sessions.list.getSnapshot().byId).find((row) => (row.retainedBy?.mainView ?? 0) > 0)?.id;

    async function post(data) {
      const response = await fetch(route, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      const text = await response.text();
      let result = {};
      try {
        result = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`HTTP ${response.status}${text ? `: ${text.slice(0, 120)}` : ''}`);
      }
      if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
    }

    function trackNavigation(ctx) {
      const abort = new AbortController();
      let handled;
      let timer;
      const tick = async () => {
        try {
          const response = await fetch(route, { signal: abort.signal });
          if (!response.ok) return;
          const target = await response.json();
          if (!target || abort.signal.aborted) return;
          const receiving = target.pending || target.title;
          // DSH 的页面引用和 Host Agent 独立，清掉页面不能释放写入权。
          if (receiving && !target.live) return;
          if (handled !== target.token) {
            // 直接写入的会话不会触发活会话创建事件，打开前刷新侧栏目录。
            await ctx.sessions.refresh();
            if (abort.signal.aborted) return;
            if (!ctx.sessions.list.getSnapshot().byId[target.sessionId]) return;
            if (activeSession(ctx) !== target.sessionId) ctx.uiWorkspace.openSession(target.sessionId);
            if (activeSession(ctx) !== target.sessionId) return;
            handled = target.token;
          }
          if (!receiving) await post({ action: 'finishNavigation', token: target.token });
        } catch (error) {
          if (!abort.signal.aborted) console.warn('AgentBridge:', error);
        } finally {
          if (!abort.signal.aborted) timer = setTimeout(tick, 1200);
        }
      };
      timer = setTimeout(tick, 0);
      return () => {
        abort.abort();
        clearTimeout(timer);
      };
    }

    // 切换目标集中在这里维护：新增客户端只需加一项，按钮始终只有一个。
    const switchTargets = [
      { action: 'openCodex', label: '切到 Codex', title: '切到配对的 Codex 会话' },
      { action: 'openWorkbuddy', label: '切到 WorkBuddy', title: '把当前 DSH 会话写入配对的 WorkBuddy 会话' },
    ];

    return {
      inject: ['slots', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        const Switch = () => {
          const { Button, Menu } = require('@deepseek-ai/dsh-client-ui-primitives');
          const [open, setOpen] = React.useState(false);
          const [busy, setBusy] = React.useState('');
          const [error, setError] = React.useState('');
          const switchApp = async (action) => {
            const sessionId = activeSession(ctx);
            if (busy || !sessionId) return;
            setOpen(false);
            setBusy(action);
            setError('');
            try {
              await post({ action, sessionId });
            } catch (cause) {
              setError(cause.message);
            } finally {
              setBusy('');
            }
          };
          const trigger = React.createElement(
            Button,
            {
              type: 'button',
              size: 'sm',
              variant: 'ghost',
              disabled: Boolean(busy),
              onClick: () => setOpen((value) => !value),
              'aria-haspopup': 'menu',
              'aria-expanded': open && !busy,
              title: '切换到其他客户端',
              style: { flexShrink: 0, whiteSpace: 'nowrap' },
            },
            busy ? '正在切换…' : '切换 ▾',
          );
          return React.createElement(
            React.Fragment,
            null,
            React.createElement(Menu, {
              open: open && !busy,
              anchor: trigger,
              items: switchTargets.map((target) => ({
                id: target.action,
                label: target.label,
                disabled: Boolean(busy),
              })),
              onSelect: (id) => {
                if (switchTargets.some((target) => target.action === id)) switchApp(id);
              },
              onClose: () => setOpen(false),
              side: 'top',
              align: 'end',
              portal: true,
              dense: true,
              compact: true,
            }),
            error &&
              React.createElement(
                'span',
                {
                  role: 'alert',
                  title: error,
                  style: { maxWidth: '12em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                },
                error,
              ),
          );
        };
        ctx.effect(() => trackNavigation(ctx));
        ctx.slots.inject('conversation.input.right', () =>
          ctx.slots.register(
            {
              name: 'conversation.input.right',
              id: 'codex-dsh-bridge-switch',
              order: 5,
            },
            Switch,
          ),
        );
      },
    };
  },
});
