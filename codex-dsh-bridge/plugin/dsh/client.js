window.__ModuleLoader__.load({
  id: '@local/dsh-bridge-host',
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
      const result = await response.json();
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
          if (!abort.signal.aborted) console.warn('Codex × DSH Bridge:', error);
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

    return {
      inject: ['slots', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        const Switch = () => {
          const { Button } = require('@deepseek-ai/dsh-client-ui-primitives');
          const [busy, setBusy] = React.useState(false);
          const [error, setError] = React.useState('');
          const switchApp = async () => {
            const sessionId = activeSession(ctx);
            if (busy || !sessionId) return;
            setBusy(true);
            setError('');
            try {
              await post({ action: 'openCodex', sessionId });
            } catch (cause) {
              setError(cause.message);
            } finally {
              setBusy(false);
            }
          };
          return React.createElement(
            React.Fragment,
            null,
            React.createElement(
              Button,
              {
                type: 'button',
                size: 'sm',
                variant: 'ghost',
                disabled: busy,
                onClick: switchApp,
                'aria-busy': busy,
                title: '切回配对的 Codex 会话',
                style: { flexShrink: 0, whiteSpace: 'nowrap' },
              },
              busy ? '正在切换…' : '切回 Codex',
            ),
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
