import type { FastifyInstance } from 'fastify';
import { parseBody } from '../../shared/validation.js';
import { bvnInfoMatchSchema, completeNgnBvnConsent, getNgnKycProviderHealth, ninInfoMatchSchema, verifyNgnBvnIdentity, verifyNgnNinIdentity } from '../service/ngn-kyc-level.service.js';

export async function kycLevelRoutes(app: FastifyInstance) {
  app.get('/api/admin/kyc/ngn/provider-health', async () => ({ data: await getNgnKycProviderHealth() }));

  app.post('/api/users/:userId/kyc/ngn-bvn/verify', async (request) => {
    const { userId } = request.params as { userId: string };
    const body = parseBody(bvnInfoMatchSchema, request.body);
    return { data: await verifyNgnBvnIdentity(userId, body) };
  });

  /**
   * Verify a NIN. THE SECOND ROUTE TO LEVEL 2, not a higher level.
   *
   * The ladder already documents IDENTITY as "NIN and/or BVN validated against
   * the national source" and names the action 'nin_bvn'. Until now BVN was the
   * only implementation, which meant a user unwilling to share a BVN - a
   * reasonable position, since it links every bank account they own - had no
   * way to verify at all.
   *
   * Synchronous, unlike the Flutterwave BVN consent flow: there is no NIMC
   * approval page, so this settles in one call and needs no /complete twin.
   */
  app.post('/api/users/:userId/kyc/ngn-nin/verify', async (request) => {
    const { userId } = request.params as { userId: string };
    const body = parseBody(ninInfoMatchSchema, request.body);
    return { data: await verifyNgnNinIdentity(userId, body) };
  });

  /**
   * FINISH a consent-based BVN check. The other half of /verify.
   *
   * Flutterwave's flow is asynchronous by regulation - the CBN requires the
   * BVN owner to approve on a NIBSS page - so /verify can only ever return
   * 'review' plus a consent URL. Without this route the customer approved and
   * nothing ever collected the result: the row stayed at 'review' and they
   * stayed at Level 1. The provider method to do it existed and had no caller.
   *
   * POST, not GET, because it settles a verification and writes a row - a GET
   * would be prefetchable by a browser and retried by intermediaries.
   *
   * Takes NO BODY. The provider reference comes from the user's own stored
   * pending row, so nobody can complete another person's consent by supplying
   * a reference they happened to see in a redirect URL.
   */
  app.post('/api/users/:userId/kyc/ngn-bvn/complete', async (request) => {
    const { userId } = request.params as { userId: string };
    return { data: await completeNgnBvnConsent(userId) };
  });

  /**
   * Validate a step-up verification token (public / user frontend).
   */
  app.get('/api/verification-requests/validate', async (request) => {
    const { token } = (request.query || {}) as { token?: string };
    const { validateStepUpVerificationToken } = await import('../../admin/verification-request.service.js');
    const result = await validateStepUpVerificationToken(token || '');
    return { data: result };
  });

  /**
   * Submit credentials against a step-up verification request.
   */
  app.post('/api/verification-requests/submit', async (request) => {
    const { z } = await import('zod');
    const body = z
      .object({
        token: z.string().min(1, 'token is required'),
        nin: z.string().optional(),
        proofOfAddressDocId: z.string().optional(),
        sourceOfFundsDocId: z.string().optional(),
        passportDocId: z.string().optional(),
        notes: z.string().optional(),
      })
      .parse(request.body);

    const { submitStepUpVerification } = await import('../../admin/verification-request.service.js');
    const result = await submitStepUpVerification(body.token, {
      nin: body.nin,
      proofOfAddressDocId: body.proofOfAddressDocId,
      sourceOfFundsDocId: body.sourceOfFundsDocId,
      passportDocId: body.passportDocId,
      notes: body.notes,
    });
    return { data: result };
  });

  /**
   * Resolve Tier 2 KYC context (Locked Country + BVN/DVA check) for WhatsApp Meta Flow INIT.
   */
  app.get('/api/users/:userId/kyc/tier2/context', async (request) => {
    const { requireIdentityServiceSecret } = await import('../../shared/service-auth.js');
    requireIdentityServiceSecret(request);
    const { userId } = request.params as { userId: string };
    const { getUserTier2KycContext } = await import('../../admin/verification-request.service.js');
    return { data: await getUserTier2KycContext(userId) };
  });

  /**
   * Submit WhatsApp Meta Flow Tier 2 KYC step (Step 1: Address + Bank Statement, Step 2: NIN + DOB).
   */
  app.post('/api/users/:userId/kyc/tier2/step-up', async (request) => {
    const { requireIdentityServiceSecret } = await import('../../shared/service-auth.js');
    requireIdentityServiceSecret(request);
    const { userId } = request.params as { userId: string };
    const { z } = await import('zod');
    const body = z
      .object({
        step: z.enum(['address', 'nin']),
        country: z.string().min(2).max(16),
        streetAddress: z.string().optional(),
        city: z.string().optional(),
        stateRegion: z.string().optional(),
        documentType: z.string().optional(),
        documentFileName: z.string().optional(),
        documentMimeType: z.string().optional(),
        proofOfAddressUrl: z.string().optional(),
        nin: z.string().optional(),
        dateOfBirth: z.string().optional(),
      })
      .parse(request.body);

    const { submitWhatsAppTier2KycStep } = await import('../../admin/verification-request.service.js');
    const result = await submitWhatsAppTier2KycStep({
      userIdOrPhone: userId,
      ...body,
    });
    return { data: result };
  });

  /**
   * Issue a self-serve web step-up verification session (?token=...) for a WhatsApp/Telegram user.
   */
  app.post('/api/users/:userId/kyc/step-up/web-session', async (request) => {
    const { requireIdentityServiceSecret } = await import('../../shared/service-auth.js');
    requireIdentityServiceSecret(request);
    const { userId } = request.params as { userId: string };
    const { db } = await import('../../database/json-database.js');
    const { notFound } = await import('../../shared/errors.js');
    const { createStepUpVerificationRequest } = await import('../../admin/verification-request.service.js');

    const raw = decodeURIComponent(userId).replace(/^whatsapp:/i, '').trim();
    const digits = raw.replace(/\D/g, '');
    const user =
      (await db.findUserById(raw)) ||
      (await db.findUserByWhatsappNumber(raw)) ||
      (digits ? await db.findUserByWhatsappNumber(`+${digits}`) : undefined) ||
      (digits ? await db.findUserByWhatsappNumber(`whatsapp:+${digits}`) : undefined);

    if (!user) {
      throw notFound(`User ${userId}`);
    }

    const result = await createStepUpVerificationRequest({
      adminId: 'whatsapp_self_serve',
      userId: user.id,
      requestedModules: ['nin', 'proof_of_address', 'source_of_funds', 'global_passport'],
      reason: 'Upgrade account tier and upload identity verification documents via Sivan Web.',
      expiresInHours: 72,
    });
    return { data: result };
  });
}
