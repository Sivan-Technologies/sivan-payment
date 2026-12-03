import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { requireDeveloperApiKey, type DeveloperAuthContext } from '../../developer-gateway/apiKeyAuth.js';
import { developerKeysService } from '../../developer-gateway/developer-keys.service.js';
import { fraudClient } from '../../security/fraud-client.js';
import {
  cngnTreasuryBridgeService,
  CngnBridgeError,
  type CngnBridgeSettings,
  type CngnUtilityCategory,
} from '../service/cngn-treasury-bridge.service.js';
import { cngnUtilitiesService, CELO_CNGN_MAINNET } from '../service/cngn-utilities.service.js';
import { b2bMerchantService } from '../../business/service/b2b-merchant.service.js';
import { sendEmail } from '../../notifications/email.service.js';

function handleBridgeError(reply: FastifyReply, err: any) {
  if (err instanceof CngnBridgeError) {
    return reply.code(err.statusCode).send({
      status: 'error',
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }
  return reply.code(500).send({
    status: 'error',
    error: { code: 'INTERNAL_ERROR', message: err?.message || 'Unexpected cNGN bridge error.' },
  });
}

export async function cngnTreasuryBridgeRoutes(app: FastifyInstance) {
  // ─── Partner / External Agent Endpoints (sk_test_sivan_... or sk_live_sivan_...) ──

  app.post<{
    Body: {
      cngnAmount: number;
      bankCode?: string;
      bankName?: string;
      accountNumber: string;
      senderWallet?: string;
      agentId?: string;
      serviceAgreementId?: string;
    };
  }>(
    '/api/v1/cngn/payout-intents',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const body = request.body || ({} as any);
        const intent = await cngnTreasuryBridgeService.createPayoutIntent({
          requestId: String(request.id),
          environment: auth.isLive ? 'live' : 'sandbox',
          partnerKeyId: auth.keyId,
          agentId: body.agentId,
          serviceAgreementId: body.serviceAgreementId,
          cngnAmount: Number(body.cngnAmount),
          bankCode: body.bankCode,
          bankName: body.bankName,
          accountNumber: body.accountNumber,
          senderWallet: body.senderWallet,
          ipAddress: request.ip,
        });

        return reply.code(201).send({
          status: 'ok',
          intent,
          instructions: {
            network: 'celo-mainnet',
            token: 'cNGN',
            treasuryWallet: intent.treasuryWallet,
            expectedCngnRaw: intent.expectedCngnRaw,
            grossNgn: intent.grossNgn,
            unifiedFeeNgn: intent.unifiedFeeNgn,
            netPayoutNgn: intent.netPayoutNgn,
            confirmEndpoint: `/api/v1/cngn/payout-intents/${intent.id}/confirm`,
          },
        });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.post<{
    Params: { id: string };
    Body: { celoTxHash: string };
  }>(
    '/api/v1/cngn/payout-intents/:id/confirm',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const existing = await cngnTreasuryBridgeService.getIntent(request.params.id);
        if (!existing) {
          throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
        }
        if (existing.partnerKeyId && existing.partnerKeyId !== auth.keyId) {
          throw new CngnBridgeError(403, 'FORBIDDEN', 'This payout intent belongs to another partner key.');
        }

        const updated = await cngnTreasuryBridgeService.confirmIntentWithTxHash(
          request.params.id,
          request.body?.celoTxHash
        );
        return reply.send({ status: 'ok', intent: updated });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/cngn/payout-intents/:id',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const intent = await cngnTreasuryBridgeService.getIntent(request.params.id);
        if (!intent) {
          throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'Payout intent not found.');
        }
        if (intent.partnerKeyId && intent.partnerKeyId !== auth.keyId) {
          throw new CngnBridgeError(403, 'FORBIDDEN', 'This payout intent belongs to another partner key.');
        }
        return reply.send({ status: 'ok', intent });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  // ─── Admin Endpoints (Sivan Payments Console -> Agent Settings Tab) ──────────────

  app.get('/api/admin/cngn-bridge/settings', async (_request, reply) => {
    try {
      const settings = await cngnTreasuryBridgeService.getSettings();
      return reply.send({ success: true, settings });
    } catch (err) {
      return handleBridgeError(reply, err);
    }
  });

  app.patch<{ Body: Partial<Omit<CngnBridgeSettings, 'updatedAt'>> }>(
    '/api/admin/cngn-bridge/settings',
    async (request, reply) => {
      try {
        const actor =
          (request as any).adminUser?.id ||
          (request.headers['x-admin-actor'] as string) ||
          'superadmin';
        const settings = await cngnTreasuryBridgeService.updateSettings(request.body || {}, actor);
        return reply.send({ success: true, settings });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.get<{ Querystring: { limit?: string } }>(
    '/api/admin/cngn-bridge/intents',
    async (request, reply) => {
      try {
        const limit = Number(request.query?.limit || 50);
        const intents = await cngnTreasuryBridgeService.listIntents(Number.isFinite(limit) ? limit : 50);
        return reply.send({ success: true, intents, total: intents.length });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/cngn-bridge/intents/:id/reconcile',
    async (request, reply) => {
      try {
        const intent = await cngnTreasuryBridgeService.reconcileIntentStatus(request.params.id);
        return reply.send({ success: true, intent });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/cngn-bridge/intents/:id/refund',
    async (request, reply) => {
      try {
        const intent = await cngnTreasuryBridgeService.refundFailedPayoutOnChain(request.params.id);
        return reply.send({ success: true, intent });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.post<{ Params: { id: string } }>(
    '/api/admin/cngn-bridge/utility-intents/:id/refund',
    async (request, reply) => {
      try {
        const intent = await cngnUtilitiesService.refundFailedUtilityOnChain(request.params.id);
        return reply.send({ success: true, intent });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.get('/api/admin/cngn-bridge/partners', async (_request, reply) => {
    try {
      const [partners, merchants, settings, payoutIntents, utilityIntents] = await Promise.all([
        cngnTreasuryBridgeService.listPartnerProfiles(),
        b2bMerchantService.listMerchants().catch(() => []),
        cngnTreasuryBridgeService.getSettings(),
        cngnTreasuryBridgeService.listIntents(500).catch(() => []),
        cngnUtilitiesService.listUtilityIntents(500).catch(() => []),
      ]);

      const statsByPartner = new Map<
        string,
        { liveVolumeNgn: number; liveFeesNgn: number; liveTxCount: number; sandboxTxCount: number }
      >();
      const bump = (keyId: string | null | undefined, env: string, completed: boolean, vol: number, fee: number) => {
        if (!keyId) return;
        const cur = statsByPartner.get(keyId) || { liveVolumeNgn: 0, liveFeesNgn: 0, liveTxCount: 0, sandboxTxCount: 0 };
        if (env === 'sandbox') {
          cur.sandboxTxCount += 1;
        } else if (env === 'live' && completed) {
          cur.liveVolumeNgn += vol;
          cur.liveFeesNgn += fee;
          cur.liveTxCount += 1;
        }
        statsByPartner.set(keyId, cur);
      };

      let totalLiveVolumeNgn = 0;
      let totalLiveFeesNgn = 0;
      let completedCount = 0;
      let pendingCount = 0;
      let refundedCount = 0;

      for (const p of payoutIntents) {
        const isDone = p.status === 'COMPLETED';
        bump(p.partnerKeyId, p.environment, isDone, Number(p.grossNgn || 0), Number(p.unifiedFeeNgn || 0));
        if (p.environment === 'live') {
          if (isDone) {
            totalLiveVolumeNgn += Number(p.grossNgn || 0);
            totalLiveFeesNgn += Number(p.unifiedFeeNgn || 0);
            completedCount += 1;
          } else if (['AWAITING_CNGN', 'PAYOUT_PENDING_CONFIRMATION', 'PAYOUT_UNKNOWN'].includes(p.status)) {
            pendingCount += 1;
          } else if (p.refundStatus === 'REFUNDED' || p.status === 'PAYOUT_FAILED' || p.status === 'PAYOUT_REVERSED') {
            refundedCount += 1;
          }
        }
      }

      for (const u of utilityIntents) {
        const isDone = u.status === 'COMPLETED';
        bump(u.partnerKeyId, u.environment, isDone, Number(u.totalCngn || u.billAmountNgn || 0), Number(u.feeNgn || 0));
        if (u.environment === 'live') {
          if (isDone) {
            totalLiveVolumeNgn += Number(u.totalCngn || u.billAmountNgn || 0);
            totalLiveFeesNgn += Number(u.feeNgn || 0);
            completedCount += 1;
          } else if (u.status === 'AWAITING_CNGN' || u.status === 'CNGN_VERIFIED') {
            pendingCount += 1;
          } else if (u.refundStatus === 'REFUNDED' || u.status.startsWith('FAILED')) {
            refundedCount += 1;
          }
        }
      }

      const profileByKey = new Map(partners.map((p) => [p.partnerKeyId, p]));
      const registeredAgents = merchants.map((m: any) => {
        const profile = profileByKey.get(m.id);
        const st = statsByPartner.get(m.id) || { liveVolumeNgn: 0, liveFeesNgn: 0, liveTxCount: 0, sandboxTxCount: 0 };
        return {
          partnerKeyId: m.id,
          businessName: m.businessName || m.name || 'Partner',
          email: m.email || '',
          merchantStatus: m.status || 'active',
          isLiveEnabled: Boolean(m.isLiveEnabled),
          maskedKey: m.maskedKey || null,
          kycTier: profile?.kycTier ?? 0,
          partnerStatus: profile?.partnerStatus || 'pending',
          approvedWallets: profile?.approvedWallets || [],
          dailyCapNgn: profile?.dailyCapNgn ?? settings.defaultPartnerDailyCapNgn,
          selfNullifierHash: profile?.selfNullifierHash || null,
          approvedBy: profile?.approvedBy || null,
          liveVolumeNgn: Math.round(st.liveVolumeNgn * 100) / 100,
          liveFeesNgn: Math.round(st.liveFeesNgn * 100) / 100,
          liveTxCount: st.liveTxCount,
          sandboxTxCount: st.sandboxTxCount,
          createdAt: m.createdAt,
          updatedAt: profile?.updatedAt || m.updatedAt || m.createdAt,
        };
      });
      return reply.send({
        success: true,
        partners,
        registeredAgents,
        summary: {
          totalLiveVolumeNgn: Math.round(totalLiveVolumeNgn * 100) / 100,
          totalLiveFeesNgn: Math.round(totalLiveFeesNgn * 100) / 100,
          completedCount,
          pendingCount,
          refundedCount,
        },
        total: partners.length,
        totalRegistered: registeredAgents.length,
      });
    } catch (err) {
      return handleBridgeError(reply, err);
    }
  });

  app.post<{
    Params: { keyId: string };
    Body: {
      developerName: string;
      projectName: string;
      kycTier?: 0 | 1 | 2;
      selfNullifierHash?: string;
      hostedKycRefId?: string;
      approvedWallets?: string[];
      dailyCapNgn?: number;
      useCaseSummary?: string;
      approvalMessage?: string;
    };
  }>('/api/admin/cngn-bridge/partners/:keyId/approve-tier1', async (request, reply) => {
    try {
      const actor =
        (request as any).adminUser?.id ||
        (request.headers['x-admin-actor'] as string) ||
        'superadmin';
      const body = request.body || ({} as any);
      if (!body.developerName || !body.projectName) {
        throw new CngnBridgeError(400, 'BAD_REQUEST', 'developerName and projectName are required.');
      }
      const settings = await cngnTreasuryBridgeService.getSettings();
      const cleanMessage = body.approvalMessage ? String(body.approvalMessage).trim() : null;
      const profile = await cngnTreasuryBridgeService.upsertPartnerProfile({
        partnerKeyId: request.params.keyId,
        developerName: body.developerName,
        projectName: body.projectName,
        kycTier: body.kycTier ?? 1,
        selfNullifierHash: body.selfNullifierHash || null,
        hostedKycRefId: body.hostedKycRefId || null,
        approvedWallets: body.approvedWallets || [],
        dailyCapNgn: Number(body.dailyCapNgn || settings.defaultPartnerDailyCapNgn),
        partnerStatus: 'active',
        useCaseSummary: body.useCaseSummary || null,
        approvalMessage: cleanMessage,
        approvedBy: actor,
      });

      // Best-effort real-time email + partner.approved webhook notification
      (async () => {
        try {
          const merchantInfo = await b2bMerchantService.getMerchantProfile(request.params.keyId).catch(() => null);
          const merchant = merchantInfo?.merchant;
          const recipientEmail = merchant?.email || (body.developerName.includes('@') ? body.developerName.trim() : '');
          const walletSummary = profile.approvedWallets.length > 0
            ? profile.approvedWallets.join(', ')
            : 'Any Celo Wallet (open multi-wallet mode)';
          if (recipientEmail) {
            const customNoteBlock = cleanMessage ? `\nNote from Sivan Admin:\n${cleanMessage}\n` : '';
            await sendEmail({
              to: recipientEmail,
              subject: `Sivan Partner Portal . Live Tier ${profile.kycTier} Approved (${profile.projectName})`,
              text: [
                `Hello ${profile.projectName},`,
                '',
                `Your Sivan Partner account has been approved for Live Production (Tier ${profile.kycTier}).`,
                '',
                `Approved Limits:`,
                `- Daily Cap: ${profile.dailyCapNgn.toLocaleString()} NGN / day`,
                `- Per-Transaction Payout Range: ${settings.minPerTxNgn.toLocaleString()} NGN to ${settings.maxPerTxNgn.toLocaleString()} NGN`,
                `- Allowed Celo Wallets: ${walletSummary}`,
                customNoteBlock,
                `You can view your live credentials and limits at https://partners.sivantech.online/dashboard`,
                '',
                `Need help? Contact support@sivantech.online`,
              ].join('\n'),
            });
          }
          if (merchant?.webhookUrl) {
            const eventPayload = JSON.stringify({
              event: 'partner.approved',
              timestamp: new Date().toISOString(),
              data: {
                partnerKeyId: profile.partnerKeyId,
                projectName: profile.projectName,
                kycTier: profile.kycTier,
                dailyCapNgn: profile.dailyCapNgn,
                minPayoutNgn: settings.minPerTxNgn,
                maxPayoutNgn: settings.maxPerTxNgn,
                approvedWallets: profile.approvedWallets,
                approvalMessage: cleanMessage,
                updatedAt: profile.updatedAt,
              },
            });
            const sig = merchant.webhookSecret
              ? crypto.createHmac('sha256', merchant.webhookSecret).update(eventPayload).digest('hex')
              : '';
            await fetch(merchant.webhookUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(sig ? { 'x-sivan-signature': sig } : {}),
              },
              body: eventPayload,
            });
          }
        } catch (notifyErr) {
          console.warn('[cngn-bridge] Partner approval notification warning:', notifyErr);
        }
      })();

      return reply.send({ success: true, partner: profile });
    } catch (err) {
      return handleBridgeError(reply, err);
    }
  });

  app.post<{
    Params: { keyId: string };
    Body: { reason?: string; badActorAddress?: string };
  }>('/api/admin/cngn-bridge/partners/:keyId/suspend', async (request, reply) => {
    try {
      const actor =
        (request as any).adminUser?.id ||
        (request.headers['x-admin-actor'] as string) ||
        'superadmin';
      const existing = await cngnTreasuryBridgeService.getPartnerProfile(request.params.keyId);
      const profile = await cngnTreasuryBridgeService.upsertPartnerProfile({
        partnerKeyId: request.params.keyId,
        developerName: existing?.developerName || 'Suspended Partner',
        projectName: existing?.projectName || '',
        kycTier: existing?.kycTier ?? 0,
        selfNullifierHash: existing?.selfNullifierHash || null,
        hostedKycRefId: existing?.hostedKycRefId || null,
        approvedWallets: existing?.approvedWallets || [],
        dailyCapNgn: 0,
        partnerStatus: 'suspended',
        useCaseSummary: request.body?.reason || existing?.useCaseSummary || 'Suspended by admin',
        approvedBy: actor,
      });

      await developerKeysService.revokeKey(request.params.keyId, request.body?.reason || 'Suspended from Agent Settings');

      if (request.body?.badActorAddress) {
        fraudClient
          .sendFeedback({
            outcome: 'confirmed_fraud',
            badActorAddress: request.body.badActorAddress,
          })
          .catch(() => {});
      }

      return reply.send({ success: true, partner: profile });
    } catch (err) {
      return handleBridgeError(reply, err);
    }
  });

  // ─── Agentic cNGN Utilities & Bills Endpoints (sk_test_sivan_... or sk_live_sivan_...) ──

  app.post<{
    Body: {
      serviceType: CngnUtilityCategory;
      amountNgn: number;
      targetPayload?: Record<string, any>;
      phoneNumber?: string;
      network?: string;
      planId?: string;
      planCode?: string;
      meterNumber?: string;
      disco?: string;
      meterType?: string;
      smartcardNumber?: string;
      provider?: string;
      customerId?: string;
      agentId?: string;
    };
  }>(
    '/api/v1/cngn/utility-intents',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const body = request.body || ({} as any);
        const targetPayload = body.targetPayload || {
          phoneNumber: body.phoneNumber,
          network: body.network,
          planId: body.planId,
          planCode: body.planCode,
          meterNumber: body.meterNumber,
          disco: body.disco,
          meterType: body.meterType,
          smartcardNumber: body.smartcardNumber,
          provider: body.provider,
          customerId: body.customerId,
        };
        const intent = await cngnUtilitiesService.createUtilityIntent({
          requestId: String(request.id),
          environment: auth.isLive ? 'live' : 'sandbox',
          partnerKeyId: auth.keyId,
          userId: auth.keyId,
          agentId: body.agentId,
          serviceType: body.serviceType,
          amountNgn: Number(body.amountNgn),
          targetPayload,
          ipAddress: request.ip,
        });
        return reply.code(201).send({
          status: 'ok',
          intent,
          instructions: {
            network: 'celo-mainnet',
            token: 'cNGN',
            cngnContract: CELO_CNGN_MAINNET,
            treasuryWallet: intent.treasuryWallet,
            expectedCngnRaw: intent.expectedCngnRaw,
            billAmountNgn: intent.billAmountNgn,
            feeNgn: intent.feeNgn,
            totalCngn: intent.totalCngn,
            confirmEndpoint: `/api/v1/cngn/utility-intents/${intent.id}/confirm`,
          },
        });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.post<{
    Params: { id: string };
    Body: { celoTxHash: string };
  }>(
    '/api/v1/cngn/utility-intents/:id/confirm',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const existing = await cngnUtilitiesService.getUtilityIntent(request.params.id);
        if (!existing) {
          throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'cNGN utility intent not found.');
        }
        if (existing.partnerKeyId && existing.partnerKeyId !== auth.keyId) {
          throw new CngnBridgeError(403, 'FORBIDDEN', 'This utility intent belongs to another partner key.');
        }
        const updated = await cngnUtilitiesService.confirmUtilityIntent(
          request.params.id,
          request.body?.celoTxHash
        );
        return reply.send({ status: 'ok', intent: updated });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/v1/cngn/utility-intents/:id',
    { preHandler: requireDeveloperApiKey },
    async (request, reply) => {
      try {
        const auth = (request as any).developerAuth as DeveloperAuthContext;
        const intent = await cngnUtilitiesService.getUtilityIntent(request.params.id);
        if (!intent) {
          throw new CngnBridgeError(404, 'INTENT_NOT_FOUND', 'cNGN utility intent not found.');
        }
        if (intent.partnerKeyId && intent.partnerKeyId !== auth.keyId) {
          throw new CngnBridgeError(403, 'FORBIDDEN', 'This utility intent belongs to another partner key.');
        }
        return reply.send({ status: 'ok', intent });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );

  app.get<{ Querystring: { limit?: string } }>(
    '/api/admin/cngn-bridge/utility-intents',
    async (request, reply) => {
      try {
        const intents = await cngnUtilitiesService.listUtilityIntents(Number(request.query?.limit || 30));
        return reply.send({ status: 'ok', intents });
      } catch (err) {
        return handleBridgeError(reply, err);
      }
    }
  );
}
