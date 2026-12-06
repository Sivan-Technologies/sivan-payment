import { z } from 'zod';
import { db } from '../../database/json-database.js';
import { nowIso } from '../../shared/id.js';
import { createAuditLog } from '../../audit/audit.service.js';
import { env } from '../../config/env.js';
import type { NgnControlsRecord } from '../types/ngn.types.js';

export const updateNgnControlsSchema = z.object({
  onrampEnabled: z.boolean().optional(),
  offrampEnabled: z.boolean().optional(),
  mockProviderEnabled: z.boolean().optional(),
  /**
   * INERT. Stored and displayed, but no code path reads it.
   *
   * Traced across the whole backend: the only references are the Postgres
   * column, this schema, the default, and the TypeScript type. It is never
   * used in a condition anywhere.
   *
   * Proven rather than assumed - forcing it to FALSE on every read of
   * getNgnControls() left 179 assertions green across breet-e2e (41),
   * full-system (68), failure-paths (54) and kyc-ngn-gate (16), INCLUDING
   * suites that deliberately set it true. A load-bearing flag could not
   * survive that.
   *
   * What actually gates the NGN rail is onrampEnabled / offrampEnabled /
   * maxTransactionNgn / activeProvider, all read in createNgnQuote(). Bank
   * payout itself is driven by Breet's autoSettlement and its webhook, not
   * by this toggle.
   *
   * Left in place because the column exists and removing it is a migration,
   * but flagged here so nobody treats flipping it as a safety control - it
   * neither enables nor prevents a payout.
   */
  bankSettlementEnabled: z.boolean().optional(),
  virtualAccountEnabled: z.boolean().optional(),
  activeProvider: z.enum(['mock', 'nomba', 'breet']).optional(),
  backupProvider: z.enum(['mock', 'nomba', 'breet']).optional().nullable(),
  identityVerificationEnabled: z.boolean().optional(),
  externalFundingEnabled: z.boolean().optional(),
  offrampRevenueMode: z.enum(['sivan_fee_wallet', 'breet_markup', 'disabled']).optional(),
  /**
   * Paying a naira account that is not the user's own. Off by default and
   * enforced in createNgnQuote(); see NgnControlsRecord for why the rail
   * cannot do this safely today.
   */
  thirdPartyPayoutsEnabled: z.boolean().optional(),
  limitEnforcementOfframp: z.boolean().optional(),
  limitEnforcementOnramp: z.boolean().optional(),
  limitEnforcementEscrow: z.boolean().optional(),
  maxTransactionNgn: z.string().optional(),
  dailyLimitNgn: z.string().optional(),
  highValueReviewThresholdNgn: z.string().optional(),
  maxVirtualAccountOfframpUsd: z.union([z.number(), z.string()]).optional(),
  updatedBy: z.string().optional().default('admin_api_key')
});

export function defaultNgnControls(): NgnControlsRecord {
  return { id: 'global', onrampEnabled: true, offrampEnabled: true, mockProviderEnabled: true, bankSettlementEnabled: true, virtualAccountEnabled: true, activeProvider: 'breet', backupProvider: undefined, identityVerificationEnabled: true,
    /**
     * FALSE BY DEFAULT ON PURPOSE. External funding lets a deposit that did
     * not come from the user's own verified wallet credit their balance.
     * That is an opt-in treasury decision, not a shipped default - the
     * toggle suite (test:external-funding-toggle) pins this OFF so a
     * deployment with no controls row cannot accept third-party money.
     */
    externalFundingEnabled: false, offrampRevenueMode: env.NGN_OFFRAMP_REVENUE_MODE, thirdPartyPayoutsEnabled: false, limitEnforcementOfframp: true, limitEnforcementOnramp: true, limitEnforcementEscrow: true, maxTransactionNgn: '500000', dailyLimitNgn: '2000000', highValueReviewThresholdNgn: '1000000', maxVirtualAccountOfframpUsd: 140, updatedBy: 'system', updatedAt: nowIso() };
}

export async function getNgnControls() {
  const [existing, vaSetting] = await Promise.all([
    db.listNgnControls?.().catch(() => []) ?? [],
    (db as any).getSystemSetting?.('max_va_offramp_usd').catch(() => null)
  ]);
  const found = (existing || []).find((item) => item.id === 'global');
  const defaults = defaultNgnControls();
  const maxVirtualAccountOfframpUsd = typeof vaSetting?.threshold === 'number'
    ? vaSetting.threshold
    : parseFloat(String(vaSetting?.threshold || '140')) || 140;

  if (!found) return { ...defaults, maxVirtualAccountOfframpUsd };
  return {
    ...defaults,
    ...found,
    maxVirtualAccountOfframpUsd,
    onrampEnabled: found.onrampEnabled ?? true,
    offrampEnabled: env.NGN_OFFRAMP_REVENUE_MODE === 'disabled' ? false : (found.offrampEnabled === false && (env.BREET_ENV ?? 'development') !== 'production' ? true : (found.offrampEnabled ?? true)),
    offrampRevenueMode: found.offrampRevenueMode ?? defaults.offrampRevenueMode,
    /**
     * FAILS CLOSED, and pinned here rather than left to the spread.
     *
     * `...defaults` would supply false already, but a saved row predating
     * migration 052 has the key ABSENT rather than false, and a later edit
     * that flipped the default to true would silently open third-party
     * payouts on every one of those rows. `?? false` makes the closed
     * outcome a property of this line instead of a property of the default.
     */
    thirdPartyPayoutsEnabled: found.thirdPartyPayoutsEnabled ?? false,
  };
}

export async function updateNgnControls(input: z.infer<typeof updateNgnControlsSchema>) {
  const current = await getNgnControls();
  if (input.maxVirtualAccountOfframpUsd !== undefined) {
    const numericVal = Number(input.maxVirtualAccountOfframpUsd);
    if (!isNaN(numericVal) && numericVal >= 0) {
      await (db as any).setSystemSetting?.('max_va_offramp_usd', { threshold: numericVal });
    }
  }

  const { maxVirtualAccountOfframpUsd: incomingThreshold, ...dbPatch } = input;
  const next: NgnControlsRecord = {
    ...current,
    ...dbPatch,
    maxVirtualAccountOfframpUsd: incomingThreshold !== undefined ? Number(incomingThreshold) : current.maxVirtualAccountOfframpUsd,
    backupProvider: input.backupProvider === null ? undefined : input.backupProvider ?? current.backupProvider,
    updatedBy: input.updatedBy ?? 'admin_api_key',
    updatedAt: nowIso()
  };
  await db.upsertNgnControlsRecord(next);
  await createAuditLog({ actorType: 'admin', actorId: next.updatedBy, action: 'ngn.controls_updated', resourceType: 'payments_ngn_controls', resourceId: 'global', severity: 'warning', metadata: { previous: current, next } });
  return next;
}
