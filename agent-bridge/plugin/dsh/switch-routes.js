const path = '/codex-dsh-bridge/switch';
const localAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function sendJSON(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function readInput(request) {
  let text = '';
  for await (const chunk of request) {
    text += chunk.toString();
    if (text.length > 512) throw new Error('切换请求过长');
  }
  return JSON.parse(text);
}

export function registerSwitchRoutes(ctx, call, switchToCodex, switchToWorkbuddy) {
  return ctx.webServer.register({
    kind: 'exact',
    path,
    // DSH 0.2.3 起路由准入由 WebServer 统一处理：required 要求登录后的所有者会话。
    auth: 'required',
    handler: async (request, response) => {
      if (!localAddresses.has(request.socket.remoteAddress)) {
        sendJSON(response, 403, { error: '切换功能需要本机桌面会话' });
        return;
      }
      try {
        if (request.method === 'GET') {
          const target = await call(['dsh-target']);
          const live = target && Boolean(ctx.agents.get(target.sessionId));
          sendJSON(response, 200, target ? { ...target, live } : null);
          return;
        }
        if (request.method !== 'POST' || request.headers['content-type'] !== 'application/json') {
          sendJSON(response, 405, { error: '不支持的切换请求' });
          return;
        }
        const input = await readInput(request);
        if (input.action === 'openCodex' && /^session-[a-zA-Z0-9-]{1,120}$/.test(input.sessionId ?? '')) {
          await switchToCodex(input.sessionId);
        } else if (input.action === 'openWorkbuddy' && /^session-[a-zA-Z0-9-]{1,120}$/.test(input.sessionId ?? '')) {
          if (!switchToWorkbuddy) throw new Error('未启用 WorkBuddy 交接');
          await switchToWorkbuddy(input.sessionId);
        } else if (input.action === 'finishNavigation' && /^[A-Z2-7]{26,64}$/.test(input.token ?? '')) {
          await call(['finish-navigation', '--token', input.token]);
        } else {
          sendJSON(response, 400, { error: '切换参数无效' });
          return;
        }
        sendJSON(response, 200, {});
      } catch (error) {
        sendJSON(response, 409, { error: error.message });
      }
    },
  });
}
