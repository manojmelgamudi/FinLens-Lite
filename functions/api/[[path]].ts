interface CloudflarePagesContext {
  request: Request;
  env: Record<string, string | undefined>;
}

const ALLOWED_FINANCE_ACTIONS = new Set([
  'addPerson',
  'updatePerson',
  'archivePerson',
  'restorePerson',
  'addTransaction',
  'updateTransaction',
  'reverseTransaction',
  'archiveTransaction',
  'createEMIPlan',
  'createCustomEMIExpense',
  'recordEMIPayment',
  'updateEMIPaymentDetails',
  'updateInstallment',
  'pauseEMIPlan',
  'resumeEMIPlan',
  'cancelEMIPlan',
  'completeEMIPlan',
  'addInvestment',
  'updateInvestment',
  'archiveInvestment',
  'addDebt',
  'updateDebt',
  'settleDebt',
  'archiveDebt',
  'updateSettings',
  'updateLists',
  'addCustomField',
  'updateCustomField',
  'archiveCustomField',
  'importWorkbookSeed',
]);

const ipRateLimitMap = new Map<string, { attempts: number; lockedUntil: number }>();

class AppsScriptProxyError extends Error {
  status: number;
  code?: string;
  lockedUntil?: number;
  failedAttempts?: number;

  constructor(
    message: string,
    status = 400,
    opts?: { code?: string; lockedUntil?: number; failedAttempts?: number }
  ) {
    super(message);
    this.status = status;
    this.code = opts?.code;
    this.lockedUntil = opts?.lockedUntil;
    this.failedAttempts = opts?.failedAttempts;
  }
}

function getCorsHeaders(env: Record<string, string | undefined>): Record<string, string> {
  const allowedOrigin = String(env.CORS_ORIGIN || '').trim();
  if (!allowedOrigin) return {};
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  env: Record<string, string | undefined> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...getCorsHeaders(env),
    },
  });
}

function sendErrorResponse(err: unknown, env: Record<string, string | undefined>): Response {
  if (err instanceof AppsScriptProxyError) {
    return jsonResponse(
      {
        ok: false,
        code: err.code,
        error: err.message,
        lockedUntil: err.lockedUntil,
        failedAttempts: err.failedAttempts,
      },
      err.status,
      env
    );
  }
  const msg = err instanceof Error ? err.message : 'Unexpected server error.';
  return jsonResponse({ ok: false, error: msg }, 500, env);
}

function validateGasUrl(rawUrl: string): string {
  const clean = rawUrl.trim();
  if (!clean) {
    throw new AppsScriptProxyError(
      'Backend Apps Script Web App URL (GAS_WEB_APP_URL) is not configured on the host.',
      503,
      { code: 'BACKEND_NOT_CONFIGURED' }
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new AppsScriptProxyError(
      'Configured GAS_WEB_APP_URL is invalid. Administrator must configure a valid https://script.google.com Web App URL.',
      503,
      { code: 'BACKEND_NOT_CONFIGURED' }
    );
  }
  if (
    parsed.protocol !== 'https:' ||
    (parsed.hostname !== 'script.google.com' && parsed.hostname !== 'script.googleusercontent.com')
  ) {
    throw new AppsScriptProxyError(
      'GAS_WEB_APP_URL must be an https://script.google.com Web App deployment URL.',
      503,
      { code: 'BACKEND_NOT_CONFIGURED' }
    );
  }
  return clean;
}

async function callAppsScript<T = unknown>(
  env: Record<string, string | undefined>,
  action: string,
  params: Record<string, unknown> = {},
  sessionToken = ''
): Promise<T> {
  const gasUrl = validateGasUrl(String(env.GAS_WEB_APP_URL || ''));
  const apiSecret = String(env.GAS_API_SECRET || '');

  let gasRes: Response;
  try {
    gasRes = await fetch(gasUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        params,
        sessionToken,
        apiSecret,
      }),
    });
  } catch {
    throw new AppsScriptProxyError(
      'Unable to reach the Google Apps Script backend. Please check network connectivity or GAS_WEB_APP_URL.',
      503,
      { code: 'BACKEND_UNREACHABLE' }
    );
  }

  const contentType = gasRes.headers.get('content-type') || '';
  const bodyText = await gasRes.text();

  if (
    contentType.includes('text/html') ||
    bodyText.trimStart().startsWith('<') ||
    bodyText.includes('accounts.google.com')
  ) {
    throw new AppsScriptProxyError(
      'Apps Script backend authorization error. Administrator: deploy the Apps Script Web App with "Execute as: Me" and "Who has access: Anyone", and authorize SpreadsheetApp permissions once in the Apps Script editor.',
      503,
      { code: 'BACKEND_AUTH_REQUIRED' }
    );
  }

  let parsed: {
    ok?: boolean;
    data?: T;
    error?: string;
    code?: string;
    lockedUntil?: number;
    failedAttempts?: number;
  };
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new AppsScriptProxyError(
      'Unexpected response received from the Apps Script backend.',
      502,
      { code: 'BACKEND_INVALID_RESPONSE' }
    );
  }

  if (!parsed || parsed.ok === false) {
    const code = parsed?.code;
    let status = 400;
    if (code === 'PIN_LOCKED') status = 429;
    else if (code === 'INVALID_PIN' || code === 'SESSION_EXPIRED') status = 401;
    else if (code === 'BACKEND_AUTH_REQUIRED' || code === 'UNAUTHORIZED_SECRET') status = 503;

    throw new AppsScriptProxyError(parsed?.error || 'Apps Script request failed.', status, {
      code,
      lockedUntil: parsed?.lockedUntil,
      failedAttempts: parsed?.failedAttempts,
    });
  }

  return parsed.data as T;
}

function extractBearerToken(request: Request): string {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice('Bearer '.length).trim();
}

function getClientKey(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    'default'
  );
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    throw new AppsScriptProxyError('Invalid JSON request body.', 400);
  }
}

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: getCorsHeaders(env),
    });
  }

  const pathname = new URL(request.url).pathname.replace(/\/+$/, '');
  const method = request.method.toUpperCase();

  try {
    if (method === 'GET' && pathname === '/api/auth/status') {
      try {
        const data = await callAppsScript<{
          backendConfigured?: boolean;
          spreadsheetReady?: boolean;
          adminError?: string;
          pinConfigured: boolean;
          pinLength: number;
          lockedUntil: number;
          failedAttempts: number;
          sessionTimeoutMinutes: number;
        }>(env, 'getAuthStatus');

        const clientKey = getClientKey(request);
        const rl = ipRateLimitMap.get(clientKey);
        const ipLock = rl && rl.lockedUntil > Date.now() ? rl.lockedUntil : 0;

        return jsonResponse(
          {
            ok: true,
            data: {
              backendConfigured: data.backendConfigured !== false && data.spreadsheetReady !== false,
              adminError: data.adminError || '',
              pinConfigured: Boolean(data.pinConfigured),
              pinLength: data.pinLength || 4,
              lockedUntil: Math.max(data.lockedUntil || 0, ipLock),
              failedAttempts: Math.max(data.failedAttempts || 0, rl?.attempts || 0),
              sessionTimeoutMinutes: data.sessionTimeoutMinutes || 15,
            },
          },
          200,
          env
        );
      } catch (err) {
        if (err instanceof AppsScriptProxyError && err.status === 503) {
          return jsonResponse(
            {
              ok: true,
              data: {
                backendConfigured: false,
                adminError: err.message,
                pinConfigured: false,
                pinLength: 4,
                lockedUntil: 0,
                failedAttempts: 0,
                sessionTimeoutMinutes: 15,
              },
            },
            200,
            env
          );
        }
        return sendErrorResponse(err, env);
      }
    }

    if (method === 'POST' && pathname === '/api/auth/setup-pin') {
      const body = await readJsonBody(request);
      const pin = String(body.pin || '').trim();
      const confirmPin = String(body.confirmPin || '').trim();
      if (!/^\d{4,8}$/.test(pin)) {
        return jsonResponse({ ok: false, error: 'PIN must be between 4 and 8 digits.' }, 400, env);
      }
      if (pin !== confirmPin) {
        return jsonResponse({ ok: false, error: 'PIN confirmation does not match.' }, 400, env);
      }
      const data = await callAppsScript<{
        sessionToken: string;
        expiresAt: number;
        pinLength: number;
      }>(env, 'setupPin', { pin, confirmPin });
      return jsonResponse({ ok: true, data }, 200, env);
    }

    if (method === 'POST' && pathname === '/api/auth/verify-pin') {
      const clientKey = getClientKey(request);
      const rl = ipRateLimitMap.get(clientKey) || { attempts: 0, lockedUntil: 0 };
      if (rl.lockedUntil > Date.now()) {
        const waitSec = Math.ceil((rl.lockedUntil - Date.now()) / 1000);
        return jsonResponse(
          {
            ok: false,
            code: 'PIN_LOCKED',
            error: `Too many incorrect attempts. Try again in ${waitSec}s.`,
            lockedUntil: rl.lockedUntil,
          },
          429,
          env
        );
      }

      const body = await readJsonBody(request);
      const pin = String(body.pin || '').trim();
      if (!/^\d{4,8}$/.test(pin)) {
        return jsonResponse({ ok: false, error: 'Enter a valid numeric PIN.' }, 400, env);
      }

      try {
        const data = await callAppsScript<{ sessionToken: string; expiresAt: number }>(
          env,
          'verifyPin',
          { pin }
        );
        ipRateLimitMap.delete(clientKey);
        return jsonResponse({ ok: true, data }, 200, env);
      } catch (err) {
        if (err instanceof AppsScriptProxyError && err.code === 'INVALID_PIN') {
          const nextAttempts = rl.attempts + 1;
          if (nextAttempts >= 5) {
            const lockedUntil = Date.now() + 5 * 60 * 1000;
            ipRateLimitMap.set(clientKey, { attempts: 0, lockedUntil });
            return jsonResponse(
              {
                ok: false,
                code: 'PIN_LOCKED',
                error: 'Maximum attempts reached. Locked for 5 minutes.',
                lockedUntil,
              },
              429,
              env
            );
          }
          ipRateLimitMap.set(clientKey, { attempts: nextAttempts, lockedUntil: 0 });
        }
        return sendErrorResponse(err, env);
      }
    }

    if (method === 'POST' && pathname === '/api/auth/change-pin') {
      const token = extractBearerToken(request);
      if (!token) {
        return jsonResponse(
          { ok: false, code: 'SESSION_EXPIRED', error: 'Authentication required. Please enter your PIN.' },
          401,
          env
        );
      }
      const body = await readJsonBody(request);
      const data = await callAppsScript<{ pinLength?: number }>(
        env,
        'changePin',
        {
          currentPin: String(body.currentPin || '').trim(),
          newPin: String(body.newPin || '').trim(),
          confirmPin: String(body.confirmPin || '').trim(),
        },
        token
      );
      return jsonResponse({ ok: true, data }, 200, env);
    }

    if (method === 'GET' && pathname === '/api/auth/session') {
      const token = extractBearerToken(request);
      if (!token) {
        return jsonResponse(
          { ok: false, code: 'SESSION_EXPIRED', error: 'Authentication required. Please enter your PIN.' },
          401,
          env
        );
      }
      const data = await callAppsScript<{ valid: boolean; expiresAt?: number }>(
        env,
        'validateSession',
        {},
        token
      );
      return jsonResponse({ ok: true, data }, 200, env);
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const token = extractBearerToken(request);
      if (token && env.GAS_WEB_APP_URL) {
        try {
          await callAppsScript(env, 'logout', {}, token);
        } catch {
          // Ignore backend error during logout cleanup
        }
      }
      return jsonResponse({ ok: true }, 200, env);
    }

    if (method === 'GET' && pathname === '/api/finance/dashboard') {
      const token = extractBearerToken(request);
      if (!token) {
        return jsonResponse(
          { ok: false, code: 'SESSION_EXPIRED', error: 'Authentication required. Please enter your PIN.' },
          401,
          env
        );
      }
      const data = await callAppsScript(env, 'getDashboardSummary', {}, token);
      return jsonResponse({ ok: true, data }, 200, env);
    }

    if (method === 'POST' && pathname === '/api/finance/action') {
      const token = extractBearerToken(request);
      if (!token) {
        return jsonResponse(
          { ok: false, code: 'SESSION_EXPIRED', error: 'Authentication required. Please enter your PIN.' },
          401,
          env
        );
      }
      const body = await readJsonBody(request);
      const action = String(body.action || '').trim();
      const operationId = String(body.operationId || '').trim();
      const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<
        string,
        unknown
      >;

      if (!ALLOWED_FINANCE_ACTIONS.has(action)) {
        return jsonResponse({ ok: false, error: `Unsupported action: ${action}` }, 400, env);
      }

      const data = await callAppsScript(
        env,
        'syncAction',
        {
          subAction: action,
          operationId,
          ...payload,
        },
        token
      );
      return jsonResponse({ ok: true, data }, 200, env);
    }

    return jsonResponse({ ok: false, error: 'API endpoint not found.' }, 404, env);
  } catch (err) {
    return sendErrorResponse(err, env);
  }
}
