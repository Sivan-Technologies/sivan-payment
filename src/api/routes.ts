import type { FastifyInstance } from 'fastify';
import { authRoutes } from '../auth/auth.routes.js';
import { usersRoutes } from '../users/users.routes.js';
import { customersRoutes } from '../customers/customers.routes.js';
import { externalAccountsRoutes } from '../offramp/api/external-accounts.routes.js';
import { liquidationAddressesRoutes } from '../offramp/api/liquidation-addresses.routes.js';
import { walletRoutes } from '../wallets/wallet.routes.js';
import { withdrawalsRoutes } from '../offramp/api/withdrawals.routes.js';
import { webhooksRoutes } from '../webhooks/webhooks.routes.js';
import { internalBankingRailRoutes } from '../banking-rail/api/internal-banking-rail.routes.js';
import { feesRoutes } from '../offramp/api/fees.routes.js';
import { metricsRoutes } from '../metrics/metrics.routes.js';
import { providersRoutes } from '../providers/providers.routes.js';
import { adminRoutes } from '../admin/admin.routes.js';
import { paymentControlsRoutes } from '../controls/payment-controls.routes.js';
import { systemStatusRoutes } from '../system/system-status.routes.js';
import { supportRoutes } from '../support/support.routes.js';
import { db } from '../database/json-database.js';
import { getOperationalHealth } from '../monitoring/operational-health.service.js';
import { onrampOrdersRoutes } from '../onramp/api/onramp-orders.routes.js';
import { identityRoutes } from '../identity/identity.routes.js';
import { virtualAccountsRoutes } from '../virtual-accounts/api/virtual-accounts.routes.js';
import { paystackDvaRoutes } from '../virtual-accounts/api/paystackDvaRoutes.js';
import { aceSupportRoutes } from '../ace/api/ace-support.routes.js';
import { ngnRoutes } from '../ngn/api/ngn.routes.js';
import { ratesRoutes } from '../rates/api/rates.routes.js';
import { paystackUtilityRoutes } from '../ngn/api/paystackUtilityRoutes.js';
import { nombaCheckoutRoutes } from '../ngn/api/nombaCheckoutRoutes.js';
import { ghsRoutes } from '../ghs/api/ghs.routes.js';
import { ghsAdminRoutes } from '../ghs/api/ghs.admin.routes.js';
import { balanceRoutes } from '../balances/balance.routes.js';
import { supplierRoutes } from '../suppliers/supplier.routes.js';
import { kycLevelRoutes } from '../kyc/api/kyc-level.routes.js';
import { metamapKycRoutes } from '../kyc/api/metamap.routes.js';

import { developerGatewayRoutes } from '../developer-gateway/developer-gateway.routes.js';
import { developerKeysRoutes } from '../developer-gateway/developer-keys.routes.js';
import { agreementRoutes } from '../agreements/agreement.routes.js';
import { registerNgnBalanceRuntime } from '../ngn/balance-agreements/runtime.js';
import { agreementControlsRoutes } from '../agreements/agreement-controls.routes.js';
import { passkeyRoutes } from '../identity/passkey.routes.js';
import { fraudSecurityRoutes } from '../security/fraud.routes.js';
import { celoCashoutRoutes } from '../offramp/api/celo-cashout.routes.js';
import { cngnTreasuryBridgeRoutes } from '../offramp/api/cngn-treasury-bridge.routes.js';
import { eventDropsRoutes } from '../campaigns/event-drops.routes.js';
import { textileBuyRoutes } from '../offramp/api/textile-buy.routes.js';
import { moneygramRoutes } from '../moneygram/routes/moneygram.routes.js';
import { telemetryRoutes } from '../telemetry/telemetry.routes.js';
import { communityRoutes } from '../ngn/api/community.routes.js';
import { businessRoutes } from '../business/api/business.routes.js';
import { webChallengeRoutes } from '../auth/web-challenge.routes.js';
import { complianceRoutes } from '../compliance/compliance.routes.js';

export async function registerRoutes(app: FastifyInstance) {
  app.get('/', async () => ({ status: 'ok', service: 'sivan-payments' }));
  app.get('/ping', async (_request, reply) => reply.type('text/plain').send('ok'));
  app.get('/health', async () => ({ status: 'ok', service: 'sivan-payments' }));
  /**
   * ASK THE DATABASE, DO NOT DESCRIBE THE POOL.
   *
   * This returned a hardcoded `status: 'ok'` alongside pool counters, so it
   * stayed green through an outage where every database-backed endpoint 500'd.
   * `totalCount: 0` - no connection ever established - was reported as healthy.
   *
   * Now it runs `select 1` and answers honestly, and 503s when it fails so a
   * plain uptime monitor alerts without parsing the body.
   */
  app.get('/health/db', async (_request, reply) => {
    const probe = await db.ping();
    return reply.code(probe.ok ? 200 : 503).send({
      status: probe.ok ? 'ok' : 'unavailable',
      latencyMs: probe.latencyMs,
      // The driver's message names the real cause - expired credentials, a
      // suspended instance, an exhausted connection limit - and it is the one
      // thing an operator needs. It is not user-facing.
      ...(probe.error ? { error: probe.error } : {}),
      database: db.getPoolStats(),
    });
  });

  /**
   * Is the money moving?
   *
   * /health says the process is up; this says the product is working. The
   * difference matters because every incident so far has been silent - a
   * stuck webhook, a discarded event, a stale deploy - and /health returned
   * 200 through all of them.
   *
   * Returns 503 when any signal is critical, so a plain uptime monitor
   * (UptimeRobot, Better Stack, an ALB health check) alerts on it without
   * needing to parse the body. 200 with warnings, so a slow review queue
   * does not page anyone at 3am.
   *
   * PUBLIC ON PURPOSE. It exposes counts and states, never user data, and an
   * alerting endpoint behind auth is one credential away from not alerting.
   */
  app.get('/health/operational', async (_request, reply) => {
    const health = await getOperationalHealth();
    return reply.code(health.status === 'critical' ? 503 : 200).send(health);
  });
  await authRoutes(app);
  await webChallengeRoutes(app);
  await usersRoutes(app);
  await identityRoutes(app);
  await virtualAccountsRoutes(app);
  await paystackDvaRoutes(app);
  await customersRoutes(app);
  await externalAccountsRoutes(app);
  await liquidationAddressesRoutes(app);
  await walletRoutes(app);
  await withdrawalsRoutes(app);
  await onrampOrdersRoutes(app);
  await feesRoutes(app);
  await metricsRoutes(app);
  await providersRoutes(app);
  await paymentControlsRoutes(app);
  await systemStatusRoutes(app);
  await ngnRoutes(app);
  await ratesRoutes(app);
  await paystackUtilityRoutes(app);
  await nombaCheckoutRoutes(app);
  await ghsRoutes(app);
  await ghsAdminRoutes(app);
  await balanceRoutes(app);
  await supplierRoutes(app);
  await kycLevelRoutes(app);
  await metamapKycRoutes(app);
  await complianceRoutes(app);
  await supportRoutes(app);
  await aceSupportRoutes(app);
  await adminRoutes(app);
  await webhooksRoutes(app);
  await internalBankingRailRoutes(app);
  await moneygramRoutes(app);
  await app.register(developerGatewayRoutes);
  await developerKeysRoutes(app);
  await agreementRoutes(app);
  await registerNgnBalanceRuntime(app);
  await agreementControlsRoutes(app);
  await passkeyRoutes(app);
  await fraudSecurityRoutes(app);
  await celoCashoutRoutes(app);
  await cngnTreasuryBridgeRoutes(app);
  await eventDropsRoutes(app);
  await textileBuyRoutes(app);
  await telemetryRoutes(app);
  await communityRoutes(app);
  await businessRoutes(app);
}
