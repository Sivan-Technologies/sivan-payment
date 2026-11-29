import { env } from '../config/env.js';

let lastAlertTimestamp = 0;
const DEBOUNCE_MS = 2500;

export function getTelegramOpsCredentials(): { token: string; chatId: string } {
  const token =
    env.TELEGRAM_OPS_BOT_TOKEN ||
    process.env.TELEGRAM_OPS_BOT_TOKEN ||
    process.env.TELEGRAM_BOT_TOKEN ||
    '';

  const chatId =
    env.TELEGRAM_OPS_CHAT_ID ||
    process.env.TELEGRAM_OPS_CHAT_ID ||
    process.env.TELEGRAM_CHANNEL_ID ||
    process.env.TELEGRAM_ADMIN_CHANNEL_ID ||
    process.env.TELEGRAM_ADMIN_CHAT_ID ||
    '';

  return { token, chatId };
}

/**
 * Low-level dispatch to Telegram Ops channel.
 */
export async function sendTelegramOpsMessage(
  text: string,
  parseMode: 'Markdown' | 'HTML' = 'Markdown'
): Promise<boolean> {
  try {
    const { token, chatId } = getTelegramOpsCredentials();
    if (!token || !chatId) return false;

    const targetUrl = `https://api.telegram.org/bot${token}/sendMessage`;
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: parseMode,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Dispatch operational error alerts directly to Telegram Ops / Admin debug chat.
 * Non-blocking, fails safe, and debounced to prevent spam storms.
 */
export async function notifyOpsTelegram(
  error: unknown,
  context: { requestId?: string; url?: string; method?: string } = {}
): Promise<void> {
  try {
    const { token, chatId } = getTelegramOpsCredentials();
    if (!token || !chatId) return;

    const now = Date.now();
    if (now - lastAlertTimestamp < DEBOUNCE_MS) return;
    lastAlertTimestamp = now;

    const err = error as Error & { code?: string; detail?: string; constraint?: string };
    const errName = err?.name || 'ServerError';
    const rawMessage = err?.message || String(error);
    const codeStr = err?.code ? ` (code: ${err.code})` : '';
    const constraintStr = err?.constraint ? `\nConstraint: \`${err.constraint}\`` : '';
    const detailStr = err?.detail ? `\nDetail: ${err.detail}` : '';

    const stack = (err?.stack || '') || (new Error().stack || '');
    const stackLines = stack.split('\n');
    const frame = stackLines.find((line) => {
      const isApp =
        line.includes('/src/') ||
        line.includes('src/') ||
        line.includes('/dist/') ||
        line.includes('dist/');
      const isExcluded =
        line.includes('node_modules') ||
        line.includes('telegram-ops-alert.');
      return isApp && !isExcluded;
    });

    let locationStr = '';
    let callerStr = '';
    if (frame) {
      const namedMatch = frame.match(/at\s+(?:async\s+)?([^\s(]+)\s+\((?:.*\/)?((?:src|dist)\/[^:]+):(\d+)(?::\d+)?\)/);
      if (namedMatch) {
        callerStr = namedMatch[1];
        locationStr = `${namedMatch[2]}:${namedMatch[3]}`;
      } else {
        const anonMatch = frame.match(/at\s+(?:.*\/)?((?:src|dist)\/[^:]+):(\d+)(?::\d+)?/);
        if (anonMatch) {
          callerStr = 'anonymous';
          locationStr = `${anonMatch[1]}:${anonMatch[2]}`;
        }
      }
    }

    const text = [
      `🚨 *SIVAN PAYMENT SERVER ERROR*`,
      `*Service:* \`sivan-payment\``,
      locationStr ? `*Location:* \`${locationStr}\`` : '',
      callerStr && callerStr !== 'anonymous' ? `*Caller:* \`${callerStr}()\`` : '',
      `*Error:* \`${errName}${codeStr}\``,
      `*Message:* \`${rawMessage.slice(0, 300)}\`${constraintStr}${detailStr}`,
      context.method && context.url ? `*Endpoint:* \`${context.method} ${context.url}\`` : '',
      context.requestId ? `*Request ID:* \`${context.requestId}\`` : '',
      `*Timestamp:* \`${new Date().toISOString()}\``,
    ]
      .filter(Boolean)
      .join('\n');

    await sendTelegramOpsMessage(text);
  } catch {
    // Non-blocking: alert failure must never disrupt application response
  }
}

/**
 * Dispatch web client errors from sivan-user-frontend to Telegram Ops.
 */
export async function notifyOpsClientError(payload: {
  message: string;
  route?: string;
  stack?: string;
  userAgent?: string;
  userId?: string;
  clientIp?: string;
}): Promise<void> {
  try {
    const text = [
      `🌐 *SIVAN WEB CLIENT ERROR*`,
      `*Service:* \`sivan-user-frontend\` (app.sivantech.online)`,
      payload.route ? `*Route:* \`${payload.route}\`` : '',
      payload.userId ? `*User ID:* \`${payload.userId}\`` : '',
      `*Error:* \`${payload.message.slice(0, 300)}\``,
      payload.clientIp ? `*Client IP:* \`${payload.clientIp}\`` : '',
      payload.userAgent ? `*User Agent:* \`${payload.userAgent.slice(0, 100)}\`` : '',
      payload.stack ? `*Stack Preview:*\n\`${payload.stack.slice(0, 250)}\`` : '',
      `*Timestamp:* \`${new Date().toISOString()}\``,
    ]
      .filter(Boolean)
      .join('\n');

    await sendTelegramOpsMessage(text);
  } catch {
    // Non-blocking
  }
}

const webhookAlertCooldowns = new Map<string, number>();
const WEBHOOK_ALERT_COOLDOWN_MS = 60_000;

/**
 * Real-time Telegram Ops alert when any inbound/outbound webhook fails
 * signature verification, processing, or downstream delivery.
 */
export async function alertWebhookFailure(params: {
  provider: string;
  stage: 'signature_verification' | 'processing' | 'delivery';
  eventType?: string;
  reference?: string;
  reason: string;
  statusCode?: number;
}): Promise<void> {
  try {
    const key = `${params.provider}:${params.stage}:${params.reference || params.eventType || 'generic'}`;
    const now = Date.now();
    const lastSent = webhookAlertCooldowns.get(key) ?? 0;
    if (now - lastSent < WEBHOOK_ALERT_COOLDOWN_MS) return;
    webhookAlertCooldowns.set(key, now);

    // Keep map bounded
    if (webhookAlertCooldowns.size > 500) {
      for (const [k, ts] of webhookAlertCooldowns.entries()) {
        if (now - ts > WEBHOOK_ALERT_COOLDOWN_MS * 5) webhookAlertCooldowns.delete(k);
      }
    }

    const stageLabel =
      params.stage === 'signature_verification'
        ? 'SIGNATURE VERIFICATION FAILED'
        : params.stage === 'delivery'
          ? 'DOWNSTREAM DELIVERY FAILED'
          : 'PROCESSING ERROR';

    const text = [
      `🚨 *SIVAN WEBHOOK FAILURE*`,
      `*Stage:* \`${stageLabel}\``,
      `*Provider:* \`${params.provider}\``,
      params.eventType ? `*Event:* \`${params.eventType}\`` : '',
      params.reference ? `*Reference:* \`${params.reference}\`` : '',
      params.statusCode ? `*HTTP Status:* \`${params.statusCode}\`` : '',
      `*Reason:* \`${String(params.reason || 'Unknown error').slice(0, 300)}\``,
      `*Timestamp:* \`${new Date().toISOString()}\``,
    ]
      .filter(Boolean)
      .join('\n');

    await sendTelegramOpsMessage(text);
  } catch {
    // Non-blocking: never disrupt webhook response
  }
}

let lastDriftAlertAt = 0;
let lastDriftMagnitudeNgn = 0;
const DRIFT_ALERT_COOLDOWN_MS = 15 * 60 * 1000;

/**
 * Real-time Telegram Ops alert when internal NGN ledger reconciliation
 * drifts by >= ₦1 (float deficit or unbalanced user accounts).
 */
export async function alertLedgerReconciliationDrift(params: {
  provider: string;
  status: 'reconciled' | 'surplus' | 'deficit' | 'float_unavailable';
  providerFloatNgn: number | null;
  ledgerLiabilityNgn: number;
  surplusOrDeficitNgn: number | null;
  unbalancedUsersCount: number;
  sampleUnbalancedUsers?: Array<{ userId: string; discrepancyNgn: number }>;
}): Promise<boolean> {
  try {
    const isDeficitDrift =
      params.surplusOrDeficitNgn !== null && params.surplusOrDeficitNgn <= -1;
    const isInternalDrift = params.unbalancedUsersCount > 0;
    const isFloatUnavailable = params.status === 'float_unavailable';

    if (!isDeficitDrift && !isInternalDrift && !isFloatUnavailable) {
      lastDriftMagnitudeNgn = 0;
      return false;
    }

    const magnitude = Math.max(
      isDeficitDrift ? Math.abs(params.surplusOrDeficitNgn ?? 0) : 0,
      ...(params.sampleUnbalancedUsers ?? []).map((u) => Math.abs(u.discrepancyNgn))
    );

    const now = Date.now();
    const worsenedByAtLeast1Ngn = magnitude >= lastDriftMagnitudeNgn + 1;
    if (now - lastDriftAlertAt < DRIFT_ALERT_COOLDOWN_MS && !worsenedByAtLeast1Ngn) {
      return false;
    }

    lastDriftAlertAt = now;
    lastDriftMagnitudeNgn = magnitude;

    const severity = isDeficitDrift || isInternalDrift ? '🔴 CRITICAL' : '🟠 WARNING';
    const sampleLines = (params.sampleUnbalancedUsers ?? [])
      .slice(0, 5)
      .map((u) => `  • \`${u.userId}\`: ₦${u.discrepancyNgn.toLocaleString('en-NG')}`)
      .join('\n');

    const text = [
      `${severity} *SIVAN LEDGER RECONCILIATION DRIFT*`,
      `*Active Rail:* \`${params.provider}\``,
      `*Status:* \`${params.status}\``,
      `*Provider Float:* \`${params.providerFloatNgn !== null ? `₦${params.providerFloatNgn.toLocaleString('en-NG')}` : 'UNAVAILABLE'}\``,
      `*Ledger User Liabilities:* \`₦${params.ledgerLiabilityNgn.toLocaleString('en-NG')}\``,
      params.surplusOrDeficitNgn !== null
        ? `*Float Delta (Float - Ledger):* \`₦${params.surplusOrDeficitNgn.toLocaleString('en-NG')}\``
        : '',
      `*Unbalanced User Accounts (>= ₦1):* \`${params.unbalancedUsersCount}\``,
      sampleLines ? `*Sample Unbalanced Accounts:*\n${sampleLines}` : '',
      `*Timestamp:* \`${new Date().toISOString()}\``,
    ]
      .filter(Boolean)
      .join('\n');

    return await sendTelegramOpsMessage(text);
  } catch {
    return false;
  }
}
