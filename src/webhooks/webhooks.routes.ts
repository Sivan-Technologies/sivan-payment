import type { FastifyInstance } from 'fastify';
import { processBridgeWebhook } from './webhooks.service.js';
import { processPaystackWebhook, PaystackWebhookError } from './paystackWebhookHandler.js';
import { processMoneyGramWebhook, MoneyGramWebhookError } from './moneygramWebhookHandler.js';
import { getBankingRailAdapter } from '../banking-rail/banking-rail-registry.js';
import { sivanCheckoutService } from '../ngn/service/sivan-checkout.service.js';
import { alertWebhookFailure } from '../monitoring/telegram-ops-alert.js';
import { cngnTreasuryBridgeService } from '../offramp/service/cngn-treasury-bridge.service.js';

export async function webhooksRoutes(app: FastifyInstance) {
  app.post('/api/webhooks/bridge', async (request, reply) => {
    const rawBody = (request as any).rawBody as Buffer | undefined;
    const signature = request.headers['x-webhook-signature'];
    const signatureHeader = Array.isArray(signature) ? signature[0] : signature;
    try {
      const result = await processBridgeWebhook(
        (request.body ?? {}) as any,
        rawBody ?? Buffer.from(JSON.stringify(request.body ?? {})),
        signatureHeader
      );
      return reply.code(200).send({ data: result });
    } catch (error: any) {
      void alertWebhookFailure({
        provider: 'bridge',
        stage: error?.statusCode === 401 || error?.statusCode === 400 ? 'signature_verification' : 'processing',
        reason: error?.message || 'Bridge webhook error',
        statusCode: error?.statusCode,
      });
      throw error;
    }
  });

  const handlePaystackWebhook = async (request: any, reply: any) => {
    const rawBody = request.rawBody as Buffer | undefined;
    const signature = request.headers['x-paystack-signature'];
    const signatureHeader = Array.isArray(signature) ? signature[0] : signature;

    try {
      const result = await processPaystackWebhook(
        request.body ?? {},
        rawBody ?? Buffer.from(JSON.stringify(request.body ?? {})),
        signatureHeader
      );
      return reply.code(200).send({ data: result });
    } catch (error: any) {
      const bodyEvent = String(request.body?.event || 'unknown');
      const bodyRef = String(request.body?.data?.reference || '');
      if (error instanceof PaystackWebhookError) {
        void alertWebhookFailure({
          provider: 'paystack',
          stage: error.statusCode === 401 || error.statusCode === 400 ? 'signature_verification' : 'processing',
          eventType: bodyEvent,
          reference: bodyRef || undefined,
          reason: error.message,
          statusCode: error.statusCode,
        });
        return reply.code(error.statusCode).send({
          error: {
            name: error.name,
            message: error.message,
          },
        });
      }
      void alertWebhookFailure({
        provider: 'paystack',
        stage: 'processing',
        eventType: bodyEvent,
        reference: bodyRef || undefined,
        reason: error?.message || 'Unexpected Paystack webhook error',
        statusCode: 500,
      });
      throw error;
    }
  };

  const handleMoneyGramWebhook = async (request: any, reply: any) => {
    const rawBody = request.rawBody as Buffer | undefined;
    const raw = rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

    try {
      await processMoneyGramWebhook(
        request.body ?? {},
        raw,
        request.headers
      );
      // MoneyGram specification requires HTTP 200 with an EMPTY body.
      return reply.code(200).type('text/plain').send('');
    } catch (error: any) {
      if (error instanceof MoneyGramWebhookError) {
        void alertWebhookFailure({
          provider: 'moneygram',
          stage: error.statusCode === 401 || error.statusCode === 400 ? 'signature_verification' : 'processing',
          reason: error.message,
          statusCode: error.statusCode,
        });
        return reply.code(error.statusCode).send({
          error: {
            name: error.name,
            message: error.message,
          },
        });
      }
      void alertWebhookFailure({
        provider: 'moneygram',
        stage: 'processing',
        reason: error?.message || 'Unexpected MoneyGram webhook error',
        statusCode: 500,
      });
      throw error;
    }
  };

  app.post('/api/webhooks/paystack', handlePaystackWebhook);
  app.post('/webhooks/paystack', handlePaystackWebhook);

  const handleNombaWebhook = async (request: any, reply: any) => {
    const rawBody = request.rawBody as Buffer | undefined;
    const raw = rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers[key.toLowerCase()] = value;
      else if (Array.isArray(value) && typeof value[0] === 'string') headers[key.toLowerCase()] = value[0];
    }

    try {
      const adapter = getBankingRailAdapter('nomba');
      const isValid = adapter.verifyWebhookSignature(raw, headers);

      const event = adapter.parseWebhookEvent(raw);

      if (!isValid && process.env.APP_ENV === 'production') {
        const sigHeader = headers['nomba-sig-value']
          ? 'nomba-sig-value'
          : headers['x-nomba-signature']
            ? 'x-nomba-signature'
            : headers['nomba-signature']
              ? 'nomba-signature'
              : headers['x-signature']
                ? 'x-signature'
                : 'none';
        const sigVal = headers[sigHeader] || '';
        let eventType = 'unknown';
        try {
          const parsed = JSON.parse(raw.toString('utf8'));
          eventType = String(parsed?.event_type || parsed?.eventType || parsed?.type || 'unknown');
        } catch {
          // ignore
        }
        console.warn('[nomba-webhook] Signature verification failed in production', {
          hasRawBody: Boolean(rawBody),
          rawLen: raw.length,
          sigHeader,
          sigPrefix: sigVal.slice(0, 8),
          sigSuffix: sigVal.slice(-8),
          nombaSigAlgo: headers['nomba-signature-algorithm'] || null,
          nombaSigVersion: headers['nomba-signature-version'] || null,
          nombaTimestamp: headers['nomba-timestamp'] || null,
          eventType,
          bodyPreview: raw.toString('utf8').slice(0, 220),
        });

        const candidateRef = event.type === 'deposit.received' ? (event.reference || '') : '';
        const isSivanCheckout =
          event.type === 'deposit.received' &&
          (candidateRef.startsWith('sivan_dep_') || candidateRef.startsWith('sivan_agr_'));

        if (!isSivanCheckout) {
          void alertWebhookFailure({
            provider: 'nomba',
            stage: 'signature_verification',
            eventType,
            reference: 'reference' in event ? event.reference : undefined,
            reason: `Signature verification failed (header: ${sigHeader})`,
            statusCode: 401,
          });
          return reply.code(401).send({ error: 'invalid_signature' });
        }

        // Only proceed for Sivan checkout references because sivanCheckoutService.verifyCheckoutTransaction
        // performs an authoritative OAuth API lookup against Nomba before any ledger credit occurs.
        console.warn(`[nomba-webhook] Proceeding via authoritative Nomba API verification for ${candidateRef}`);
      }

      console.log(`[nomba-webhook] Ingested event: ${event.type}`);

      if (event.type === 'deposit.received') {
        const orderRef = event.reference || '';
        // If reference indicates a Sivan checkout order (deposit or agreement funding)
        if (orderRef.startsWith('sivan_') || orderRef.startsWith('agr_') || String(event.providerCustomerId || '').startsWith('sivan_')) {
          const verification = await sivanCheckoutService.verifyCheckoutTransaction(orderRef, 'nomba').catch((err) => {
            console.error('[nomba-webhook] verifyCheckoutTransaction error:', err?.message || err);
            return null;
          });
          if (verification && verification.verified) {
            await sivanCheckoutService.processCheckoutSuccess(verification).catch((err) => {
              console.warn('[nomba-webhook] Checkout success auto-processing notice:', err.message);
            });
          } else {
            console.warn('[nomba-webhook] Checkout verification did not pass for', orderRef, verification?.status);
          }
        }

        // If reference or userId matches an agreement, notify agreement sync
        const targetId = event.userId.startsWith('agr_') ? event.userId : event.providerCustomerId;
        if (targetId.startsWith('agr_') && !orderRef.startsWith('sivan_agr_')) {
          const agreementId = targetId.replace(/^agr_/, '');
          console.log(`[nomba-webhook] Agreement deposit received for agreementId: ${agreementId}, amount: ${event.amountKobo}`);
          const escrowUrl = process.env.CORE_API_BASE_URL || process.env.ESCROW_AGENT_URL;
          const coreSecret = process.env.CORE_API_SECRET;
          if (escrowUrl && coreSecret) {
            void fetch(`${escrowUrl.replace(/\/$/, '')}/api/escrows/${encodeURIComponent(agreementId)}/fund`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-core-api-key': coreSecret },
              body: JSON.stringify({ amountKobo: event.amountKobo, providerRef: event.reference, provider: 'nomba' }),
              signal: AbortSignal.timeout(4000),
            }).catch((err) => console.warn('[nomba-webhook] Agreement funding notification failed:', err.message));
          }
        }
      }

      if (event.type === 'transfer.success' || event.type === 'transfer.failed' || event.type === 'transfer.reversed') {
        await cngnTreasuryBridgeService
          .handleOutboundTransferWebhook({
            provider: 'nomba',
            eventType: event.type,
            providerRef: event.providerRef,
          })
          .catch((err) => console.warn('[nomba-webhook] cNGN bridge transfer sync error:', err?.message || err));
      }

      return reply.code(200).send({ status: 'received', eventType: event.type });
    } catch (err: any) {
      console.error('[nomba-webhook] Webhook processing error:', err.message);
      void alertWebhookFailure({
        provider: 'nomba',
        stage: 'processing',
        reason: err?.message || 'Nomba webhook processing error',
        statusCode: 500,
      });
      return reply.code(200).send({ status: 'error_handled', message: err.message });
    }
  };

  app.post('/api/webhooks/nomba', handleNombaWebhook);
  app.post('/webhooks/nomba', handleNombaWebhook);
  app.get('/api/webhooks/nomba', async (_req, reply) => reply.code(200).send({ status: 'ok', service: 'nomba-webhook-receiver' }));
  app.get('/webhooks/nomba', async (_req, reply) => reply.code(200).send({ status: 'ok', service: 'nomba-webhook-receiver' }));

  const handleNinePsbWebhook = async (request: any, reply: any) => {
    const rawBody = request.rawBody as Buffer | undefined;
    const raw = rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers[key.toLowerCase()] = value;
      else if (Array.isArray(value) && typeof value[0] === 'string') headers[key.toLowerCase()] = value[0];
    }

    try {
      const adapter = getBankingRailAdapter('9psb');
      const isValid = adapter.verifyWebhookSignature(raw, headers);

      if (!isValid && process.env.APP_ENV === 'production') {
        console.warn('[9psb-webhook] Signature verification failed in production');
        void alertWebhookFailure({
          provider: '9psb',
          stage: 'signature_verification',
          reason: '9PSB webhook signature verification failed in production',
          statusCode: 401,
        });
        return reply.code(401).send({ error: 'invalid_signature' });
      }

      const event = adapter.parseWebhookEvent(raw);
      console.log(`[9psb-webhook] Ingested event: ${event.type}`);

      if (event.type === 'deposit.received') {
        const orderRef = event.reference || '';
        if (orderRef.startsWith('sivan_') || orderRef.startsWith('agr_') || String(event.providerCustomerId || '').startsWith('sivan_')) {
          const verification = await sivanCheckoutService.verifyCheckoutTransaction(orderRef, '9psb').catch(() => null);
          if (verification && verification.verified) {
            await sivanCheckoutService.processCheckoutSuccess(verification).catch((err) => {
              console.warn('[9psb-webhook] Checkout success auto-processing notice:', err.message);
            });
          }
        }

        const targetId = event.userId.startsWith('agr_') ? event.userId : event.providerCustomerId;
        if (targetId.startsWith('agr_') && !orderRef.startsWith('sivan_agr_')) {
          const agreementId = targetId.replace(/^agr_/, '');
          console.log(`[9psb-webhook] Agreement deposit received for agreementId: ${agreementId}, amount: ${event.amountKobo}`);
          const escrowUrl = process.env.CORE_API_BASE_URL || process.env.ESCROW_AGENT_URL;
          const coreSecret = process.env.CORE_API_SECRET;
          if (escrowUrl && coreSecret) {
            void fetch(`${escrowUrl.replace(/\/$/, '')}/api/escrows/${encodeURIComponent(agreementId)}/fund`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-core-api-key': coreSecret },
              body: JSON.stringify({ amountKobo: event.amountKobo, providerRef: event.reference, provider: '9psb' }),
              signal: AbortSignal.timeout(4000),
            }).catch((err) => console.warn('[9psb-webhook] Agreement funding notification failed:', err.message));
          }
        }
      }

      if (event.type === 'transfer.success' || event.type === 'transfer.failed' || event.type === 'transfer.reversed') {
        await cngnTreasuryBridgeService
          .handleOutboundTransferWebhook({
            provider: '9psb',
            eventType: event.type,
            providerRef: event.providerRef,
          })
          .catch((err) => console.warn('[9psb-webhook] cNGN bridge transfer sync error:', err?.message || err));
      }

      return reply.code(200).send({ status: 'received', eventType: event.type });
    } catch (err: any) {
      console.error('[9psb-webhook] Webhook processing error:', err.message);
      void alertWebhookFailure({
        provider: '9psb',
        stage: 'processing',
        reason: err?.message || '9PSB webhook processing error',
        statusCode: 500,
      });
      return reply.code(200).send({ status: 'error_handled', message: err.message });
    }
  };

  app.post('/api/webhooks/9psb', handleNinePsbWebhook);
  app.post('/webhooks/9psb', handleNinePsbWebhook);
  app.get('/api/webhooks/9psb', async (_req, reply) => reply.code(200).send({ status: 'ok', service: '9psb-webhook-receiver' }));
  app.get('/webhooks/9psb', async (_req, reply) => reply.code(200).send({ status: 'ok', service: '9psb-webhook-receiver' }));

  const handleAggregatorWebhook = async (request: any, reply: any) => {
    const rawBody = request.rawBody as Buffer | undefined;
    const raw = rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(request.headers)) {
      if (typeof value === 'string') headers[key.toLowerCase()] = value;
    }

    const adapter = getBankingRailAdapter('aggregator');
    if (!adapter.verifyWebhookSignature(raw, headers)) {
      console.warn('[aggregator-webhook] Rejecting webhook: invalid signature across all rails');
      void alertWebhookFailure({
        provider: 'aggregator',
        stage: 'signature_verification',
        reason: 'Invalid webhook signature across all configured rails',
        statusCode: 400,
      });
      return reply.code(400).send({ status: 'error', message: 'Invalid webhook signature' });
    }

    try {
      const event = adapter.parseWebhookEvent(raw);
      if (event.type === 'deposit.received') {
        const orderRef = event.reference || '';
        if (orderRef.startsWith('sivan_') || orderRef.startsWith('agr_') || String(event.providerCustomerId || '').startsWith('sivan_')) {
          const verification = await sivanCheckoutService.verifyCheckoutTransaction(orderRef, 'nomba').catch(() => null);
          if (verification && verification.verified) {
            await sivanCheckoutService.processCheckoutSuccess(verification).catch((err) => {
              console.warn('[aggregator-webhook] Checkout success auto-processing notice:', err.message);
            });
          }
        }
        return reply.code(200).send({ status: 'success', event: event.type, reference: event.reference });
      }

      if (event.type === 'transfer.success' || event.type === 'transfer.failed' || event.type === 'transfer.reversed') {
        await cngnTreasuryBridgeService
          .handleOutboundTransferWebhook({
            provider: 'aggregator',
            eventType: event.type,
            providerRef: event.providerRef,
          })
          .catch((err) => console.warn('[aggregator-webhook] cNGN bridge transfer sync error:', err?.message || err));
        return reply.code(200).send({ status: 'success', event: event.type, providerRef: event.providerRef });
      }

      return reply.code(200).send({ status: 'ignored', originalType: (event as any).originalType });
    } catch (err: any) {
      console.error('[aggregator-webhook] Webhook processing error:', err.message);
      return reply.code(200).send({ status: 'error_handled', message: err.message });
    }
  };

  app.post('/api/webhooks/aggregator', handleAggregatorWebhook);
  app.post('/webhooks/aggregator', handleAggregatorWebhook);
  app.get('/api/webhooks/aggregator', async (_req, reply) => reply.code(200).send({ status: 'ok', service: 'aggregator-webhook-receiver' }));
  app.get('/webhooks/aggregator', async (_req, reply) => reply.code(200).send({ status: 'ok', service: 'aggregator-webhook-receiver' }));

  app.post('/api/webhooks/moneygram', handleMoneyGramWebhook);
  app.post('/webhooks/moneygram', handleMoneyGramWebhook);
  app.post('/api/webhooks/ramps-sandbox', handleMoneyGramWebhook);
  app.post('/webhooks/ramps-sandbox', handleMoneyGramWebhook);
  app.post('/api/webhooks/ramps', handleMoneyGramWebhook);
  app.post('/webhooks/ramps', handleMoneyGramWebhook);
  app.get('/api/webhooks/moneygram', async (_req, reply) => {
    return reply.code(200).send({ status: 'ok', service: 'moneygram-webhook-receiver' });
  });
  app.get('/api/webhooks/ramps-sandbox', async (_req, reply) => {
    return reply.code(200).send({ status: 'ok', service: 'moneygram-webhook-receiver' });
  });
  app.get('/api/webhooks/ramps', async (_req, reply) => {
    return reply.code(200).send({ status: 'ok', service: 'moneygram-webhook-receiver' });
  });
}

