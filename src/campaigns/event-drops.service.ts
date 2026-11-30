import crypto from 'node:crypto';
import type pg from 'pg';
import { db } from '../database/json-database.js';
import { env } from '../config/env.js';
import { createBalanceLedgerEntry } from '../balances/balance.service.js';

export type EventDropStatus = 'DRAFT' | 'ACTIVE' | 'PENDING_APPROVAL' | 'DRAWN' | 'CLOSED';

export interface EventDropCampaign {
  id: string;
  title: string;
  windowStartAt: string;
  windowEndAt: string;
  totalBudgetNgn: number;
  rewardPerWinnerNgn: number;
  maxWinners: number;
  withdrawalFeeNgn: number;
  status: EventDropStatus;
  drawnCount: number;
  disbursedNgn: number;
  createdBy: string;
  createdAt: string;
  drawnAt: string | null;
}

export interface EventDropWinner {
  id: string;
  campaignId: string;
  userId: string;
  whatsappNumber: string | null;
  sivanTag: string | null;
  fullName: string;
  awardedNgn: number;
  withdrawalFeeNgn: number;
  claimedNuban: string | null;
  withdrawalStatus: 'PENDING_APPROVAL' | 'EXCLUDED' | 'CREDITED' | 'WITHDRAWN';
  transferId: string | null;
  awardedAt: string;
  withdrawnAt: string | null;
}

export interface EligibleEventUser {
  userId: string;
  fullName: string;
  sivanTag: string | null;
  whatsappNumber: string | null;
  createdAt: string;
}

export class EventDropError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string
  ) {
    super(message);
    this.name = 'EventDropError';
  }
}

export interface EventDropsDeps {
  useMemoryStore?: boolean;
  listEligibleUsers?: (windowStartAt: string, windowEndAt: string) => Promise<EligibleEventUser[]>;
  creditWinnerNgn?: (params: {
    userId: string;
    amountNgn: number;
    campaignId: string;
    campaignTitle: string;
  }) => Promise<void>;
  notifyWinnerWhatsApp?: (params: {
    whatsappNumber: string;
    fullName: string;
    amountNgn: number;
    withdrawalFeeNgn: number;
    campaignTitle: string;
  }) => Promise<void>;
}

function cryptoShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class EventDropsService {
  private schemaReady = false;
  private memoryCampaigns = new Map<string, EventDropCampaign>();
  private memoryWinners = new Map<string, EventDropWinner>();
  private deps: EventDropsDeps;

  constructor(deps: EventDropsDeps = {}) {
    this.deps = deps;
  }

  private getPool(): pg.Pool | null {
    if (this.deps.useMemoryStore) return null;
    const database: any = db;
    if (typeof database?.getPool === 'function') {
      try {
        return database.getPool();
      } catch {
        return null;
      }
    }
    return null;
  }

  public async ensureSchema(): Promise<void> {
    if (this.schemaReady) return;
    const pool = this.getPool();
    if (!pool) {
      this.schemaReady = true;
      return;
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS event_drop_campaigns (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        window_start_at TIMESTAMPTZ NOT NULL,
        window_end_at TIMESTAMPTZ NOT NULL,
        total_budget_ngn NUMERIC(18,2) NOT NULL CHECK (total_budget_ngn > 0),
        reward_per_winner_ngn NUMERIC(18,2) NOT NULL CHECK (reward_per_winner_ngn > 0),
        max_winners INTEGER NOT NULL CHECK (max_winners > 0),
        withdrawal_fee_ngn NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (withdrawal_fee_ngn >= 0),
        status TEXT NOT NULL DEFAULT 'DRAFT',
        drawn_count INTEGER NOT NULL DEFAULT 0,
        disbursed_ngn NUMERIC(18,2) NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL DEFAULT 'admin',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        drawn_at TIMESTAMPTZ
      );

      CREATE TABLE IF NOT EXISTS event_drop_winners (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES event_drop_campaigns(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        whatsapp_number TEXT,
        sivan_tag TEXT,
        full_name TEXT NOT NULL,
        awarded_ngn NUMERIC(18,2) NOT NULL,
        withdrawal_fee_ngn NUMERIC(18,2) NOT NULL DEFAULT 0,
        claimed_nuban TEXT,
        withdrawal_status TEXT NOT NULL DEFAULT 'CREDITED',
        transfer_id TEXT,
        awarded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        withdrawn_at TIMESTAMPTZ,
        UNIQUE (campaign_id, user_id)
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_event_drop_winners_campaign_phone
        ON event_drop_winners (campaign_id, whatsapp_number)
        WHERE whatsapp_number IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_event_drop_winners_campaign_nuban
        ON event_drop_winners (campaign_id, claimed_nuban)
        WHERE claimed_nuban IS NOT NULL;
    `);

    this.schemaReady = true;
  }

  public async createCampaign(input: {
    title: string;
    windowStartAt: string;
    windowEndAt: string;
    totalBudgetNgn: number;
    rewardPerWinnerNgn: number;
    withdrawalFeeNgn?: number;
    status?: 'DRAFT' | 'ACTIVE';
    createdBy?: string;
  }): Promise<EventDropCampaign> {
    await this.ensureSchema();

    const title = String(input.title || '').trim();
    if (!title) throw new EventDropError(400, 'INVALID_TITLE', 'Event campaign title is required.');

    const startMs = Date.parse(input.windowStartAt);
    const endMs = Date.parse(input.windowEndAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new EventDropError(400, 'INVALID_WINDOW', 'windowEndAt must be a valid timestamp after windowStartAt.');
    }

    const totalBudgetNgn = Math.round(Number(input.totalBudgetNgn) * 100) / 100;
    const rewardPerWinnerNgn = Math.round(Number(input.rewardPerWinnerNgn) * 100) / 100;
    const withdrawalFeeNgn = Math.max(0, Math.round(Number(input.withdrawalFeeNgn ?? 0) * 100) / 100);

    if (!Number.isFinite(totalBudgetNgn) || totalBudgetNgn <= 0) {
      throw new EventDropError(400, 'INVALID_BUDGET', 'totalBudgetNgn must be positive.');
    }
    if (!Number.isFinite(rewardPerWinnerNgn) || rewardPerWinnerNgn <= 0 || rewardPerWinnerNgn > totalBudgetNgn) {
      throw new EventDropError(400, 'INVALID_REWARD', 'rewardPerWinnerNgn must be positive and <= totalBudgetNgn.');
    }

    const maxWinners = Math.floor(totalBudgetNgn / rewardPerWinnerNgn);
    if (maxWinners < 1) {
      throw new EventDropError(400, 'INVALID_WINNERS', 'Budget must cover at least 1 winner.');
    }

    const campaign: EventDropCampaign = {
      id: `evd_${crypto.randomUUID()}`,
      title,
      windowStartAt: new Date(startMs).toISOString(),
      windowEndAt: new Date(endMs).toISOString(),
      totalBudgetNgn,
      rewardPerWinnerNgn,
      maxWinners,
      withdrawalFeeNgn,
      status: input.status === 'ACTIVE' ? 'ACTIVE' : 'DRAFT',
      drawnCount: 0,
      disbursedNgn: 0,
      createdBy: input.createdBy || 'admin',
      createdAt: new Date().toISOString(),
      drawnAt: null,
    };

    const pool = this.getPool();
    if (!pool) {
      this.memoryCampaigns.set(campaign.id, campaign);
      return { ...campaign };
    }

    await pool.query(
      `INSERT INTO event_drop_campaigns (
         id, title, window_start_at, window_end_at, total_budget_ngn,
         reward_per_winner_ngn, max_winners, withdrawal_fee_ngn, status, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        campaign.id,
        campaign.title,
        campaign.windowStartAt,
        campaign.windowEndAt,
        campaign.totalBudgetNgn,
        campaign.rewardPerWinnerNgn,
        campaign.maxWinners,
        campaign.withdrawalFeeNgn,
        campaign.status,
        campaign.createdBy,
      ]
    );

    return campaign;
  }

  public async updateCampaign(
    id: string,
    patch: Partial<{
      title: string;
      windowStartAt: string;
      windowEndAt: string;
      totalBudgetNgn: number;
      rewardPerWinnerNgn: number;
      withdrawalFeeNgn: number;
      status: EventDropStatus;
    }>
  ): Promise<EventDropCampaign> {
    await this.ensureSchema();
    const existing = await this.getCampaign(id);
    if (!existing) throw new EventDropError(404, 'CAMPAIGN_NOT_FOUND', 'Event campaign not found.');

    if (
      (existing.status === 'PENDING_APPROVAL' || existing.status === 'DRAWN') &&
      (patch.totalBudgetNgn !== undefined || patch.rewardPerWinnerNgn !== undefined)
    ) {
      throw new EventDropError(409, 'ALREADY_DRAWN', 'Cannot modify budget or reward after winners have been drawn.');
    }

    const totalBudgetNgn =
      patch.totalBudgetNgn !== undefined ? Math.round(Number(patch.totalBudgetNgn) * 100) / 100 : existing.totalBudgetNgn;
    const rewardPerWinnerNgn =
      patch.rewardPerWinnerNgn !== undefined
        ? Math.round(Number(patch.rewardPerWinnerNgn) * 100) / 100
        : existing.rewardPerWinnerNgn;
    const withdrawalFeeNgn =
      patch.withdrawalFeeNgn !== undefined
        ? Math.max(0, Math.round(Number(patch.withdrawalFeeNgn) * 100) / 100)
        : existing.withdrawalFeeNgn;
    const maxWinners = Math.floor(totalBudgetNgn / rewardPerWinnerNgn);
    if (maxWinners < 1) {
      throw new EventDropError(400, 'INVALID_BUDGET', 'Budget must cover at least 1 winner.');
    }

    const next: EventDropCampaign = {
      ...existing,
      title: patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title,
      windowStartAt: patch.windowStartAt ? new Date(patch.windowStartAt).toISOString() : existing.windowStartAt,
      windowEndAt: patch.windowEndAt ? new Date(patch.windowEndAt).toISOString() : existing.windowEndAt,
      totalBudgetNgn,
      rewardPerWinnerNgn,
      maxWinners,
      withdrawalFeeNgn,
      status: patch.status || existing.status,
    };

    const pool = this.getPool();
    if (!pool) {
      this.memoryCampaigns.set(next.id, next);
      return { ...next };
    }

    await pool.query(
      `UPDATE event_drop_campaigns SET
         title = $2,
         window_start_at = $3,
         window_end_at = $4,
         total_budget_ngn = $5,
         reward_per_winner_ngn = $6,
         max_winners = $7,
         withdrawal_fee_ngn = $8,
         status = $9
       WHERE id = $1`,
      [
        next.id,
        next.title,
        next.windowStartAt,
        next.windowEndAt,
        next.totalBudgetNgn,
        next.rewardPerWinnerNgn,
        next.maxWinners,
        next.withdrawalFeeNgn,
        next.status,
      ]
    );
    return next;
  }

  public async getCampaign(id: string): Promise<EventDropCampaign | null> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      const c = this.memoryCampaigns.get(id);
      return c ? { ...c } : null;
    }
    const res = await pool.query('SELECT * FROM event_drop_campaigns WHERE id = $1', [id]);
    return res.rows[0] ? this.mapCampaignRow(res.rows[0]) : null;
  }

  public async listCampaigns(): Promise<EventDropCampaign[]> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      return Array.from(this.memoryCampaigns.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    const res = await pool.query('SELECT * FROM event_drop_campaigns ORDER BY created_at DESC LIMIT 50');
    return res.rows.map((r) => this.mapCampaignRow(r));
  }

  public async listWinners(campaignId: string): Promise<EventDropWinner[]> {
    await this.ensureSchema();
    const pool = this.getPool();
    if (!pool) {
      return Array.from(this.memoryWinners.values())
        .filter((w) => w.campaignId === campaignId)
        .sort((a, b) => a.awardedAt.localeCompare(b.awardedAt));
    }
    const res = await pool.query(
      'SELECT * FROM event_drop_winners WHERE campaign_id = $1 ORDER BY awarded_at ASC',
      [campaignId]
    );
    return res.rows.map((r) => this.mapWinnerRow(r));
  }

  /**
   * Finds all completed WhatsApp users who registered inside the Event Time Window
   * (zero changes to WhatsApp onboarding).
   * Mandatory requirements:
   *   1. Registered within [windowStartAt, windowEndAt]
   *   2. Active WhatsApp number (signed up via WhatsApp)
   *   3. Completed @SivanTag (finished onboarding)
   *   4. Unique normalized phone number (1 entry per person)
   */
  public async getEligibleUsersInWindow(windowStartAt: string, windowEndAt: string): Promise<EligibleEventUser[]> {
    if (this.deps.listEligibleUsers) {
      const injected = await this.deps.listEligibleUsers(windowStartAt, windowEndAt);
      const seenPhones = new Set<string>();
      return injected.filter((u) => {
        const phoneKey = String(u.whatsappNumber || '').replace(/\D/g, '');
        const tag = String(u.sivanTag || '').replace(/^@+/, '').trim();
        if (phoneKey.length < 7 || !tag) return false;
        if (seenPhones.has(phoneKey)) return false;
        seenPhones.add(phoneKey);
        return true;
      });
    }

    const startMs = Date.parse(windowStartAt);
    const endMs = Date.parse(windowEndAt);
    const data = await db.read();
    const links = await db.listCustomerIdentityLinks().catch(() => []);
    const waByUser = new Map<string, string>();
    for (const l of links) {
      if (l.status === 'linked' && l.whatsappNumber && !waByUser.has(l.paymentUserId)) {
        waByUser.set(l.paymentUserId, l.whatsappNumber);
      }
    }

    const seenPhones = new Set<string>();
    const eligible: EligibleEventUser[] = [];

    for (const user of data.users ?? []) {
      const createdMs = Date.parse(user.createdAt || '');
      if (!Number.isFinite(createdMs) || createdMs < startMs || createdMs > endMs) continue;

      // Mandatory Requirement 1: Signed up via WhatsApp (valid WhatsApp number)
      const phone = (user.whatsappNumber || waByUser.get(user.id) || '').trim();
      const phoneKey = phone.replace(/\D/g, '');
      if (phoneKey.length < 7) continue;

      // Mandatory Requirement 2: Completed @SivanTag during onboarding
      const rawTag = String(user.username || '').replace(/^@+/, '').trim();
      if (!rawTag) continue;

      // Mandatory Requirement 3: One entry per unique phone number
      if (seenPhones.has(phoneKey)) continue;
      seenPhones.add(phoneKey);

      const fullName = (user.fullName || '').trim() || rawTag;

      eligible.push({
        userId: user.id,
        fullName,
        sivanTag: `@${rawTag}`,
        whatsappNumber: phone,
        createdAt: user.createdAt,
      });
    }

    return eligible;
  }

  /**
   * Step 1 (Draw Shortlist for Admin Review):
   * Atomically locks the campaign (ACTIVE -> PENDING_APPROVAL), selects up to maxWinners
   * unique verified users from the Event Time Window using cryptographic randomness,
   * and saves them as PENDING_APPROVAL. Zero NGN is credited and zero WhatsApp win alerts
   * are sent until the Admin explicitly approves the final list via approveAndDisburse().
   */
  public async drawWinners(
    campaignId: string,
    _actorId = 'admin'
  ): Promise<{ campaign: EventDropCampaign; winners: EventDropWinner[]; eligibleCount: number }> {
    await this.ensureSchema();
    const campaign = await this.getCampaign(campaignId);
    if (!campaign) throw new EventDropError(404, 'CAMPAIGN_NOT_FOUND', 'Event campaign not found.');
    if (campaign.status !== 'ACTIVE') {
      throw new EventDropError(409, 'CAMPAIGN_NOT_ACTIVE', `Campaign status is ${campaign.status}. Set status to ACTIVE before drawing.`);
    }

    const eligible = await this.getEligibleUsersInWindow(campaign.windowStartAt, campaign.windowEndAt);
    if (eligible.length === 0) {
      throw new EventDropError(400, 'NO_ELIGIBLE_USERS', 'No registered users found inside the configured Event Time Window yet.');
    }

    const selected = cryptoShuffle(eligible).slice(0, campaign.maxWinners);
    const plannedDisbursement = Math.round(selected.length * campaign.rewardPerWinnerNgn * 100) / 100;
    if (plannedDisbursement > campaign.totalBudgetNgn + 0.001) {
      throw new EventDropError(400, 'BUDGET_EXCEEDED', 'Calculated disbursement exceeds campaign budget.');
    }

    const nowIso = new Date().toISOString();
    const pool = this.getPool();

    // Atomic single-draw lock: ONLY ONE caller can ever transition ACTIVE (drawn_count = 0) -> PENDING_APPROVAL
    if (!pool) {
      const current = this.memoryCampaigns.get(campaignId);
      if (!current || current.status !== 'ACTIVE' || current.drawnCount > 0) {
        throw new EventDropError(409, 'ALREADY_DRAWN', 'Winners have already been drawn for this campaign.');
      }
      current.status = 'PENDING_APPROVAL';
      current.drawnCount = selected.length;
      current.disbursedNgn = 0;
      current.drawnAt = nowIso;
    } else {
      const lockRes = await pool.query(
        `UPDATE event_drop_campaigns
         SET status = 'PENDING_APPROVAL',
             drawn_count = $2,
             disbursed_ngn = 0,
             drawn_at = NOW()
         WHERE id = $1 AND status = 'ACTIVE' AND drawn_count = 0
         RETURNING *`,
        [campaignId, selected.length]
      );
      if (lockRes.rowCount !== 1) {
        throw new EventDropError(409, 'ALREADY_DRAWN', 'Winners have already been drawn for this campaign.');
      }
    }

    const winners: EventDropWinner[] = [];
    for (const user of selected) {
      const winner: EventDropWinner = {
        id: `evw_${crypto.randomUUID()}`,
        campaignId: campaign.id,
        userId: user.userId,
        whatsappNumber: user.whatsappNumber,
        sivanTag: user.sivanTag,
        fullName: user.fullName,
        awardedNgn: campaign.rewardPerWinnerNgn,
        withdrawalFeeNgn: campaign.withdrawalFeeNgn,
        claimedNuban: null,
        withdrawalStatus: 'PENDING_APPROVAL',
        transferId: null,
        awardedAt: nowIso,
        withdrawnAt: null,
      };

      if (!pool) {
        this.memoryWinners.set(winner.id, winner);
      } else {
        await pool.query(
          `INSERT INTO event_drop_winners (
             id, campaign_id, user_id, whatsapp_number, sivan_tag, full_name,
             awarded_ngn, withdrawal_fee_ngn, withdrawal_status, awarded_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING_APPROVAL',NOW())
           ON CONFLICT (campaign_id, user_id) DO NOTHING`,
          [
            winner.id,
            winner.campaignId,
            winner.userId,
            winner.whatsappNumber,
            winner.sivanTag,
            winner.fullName,
            winner.awardedNgn,
            winner.withdrawalFeeNgn,
          ]
        );
      }

      winners.push(winner);
    }

    const updatedCampaign = (await this.getCampaign(campaignId)) || {
      ...campaign,
      status: 'PENDING_APPROVAL' as const,
      drawnCount: selected.length,
      disbursedNgn: 0,
      drawnAt: nowIso,
    };

    return { campaign: updatedCampaign, winners, eligibleCount: eligible.length };
  }

  /**
   * Step 1b (Replace No-Show / Out-of-Event Attendee Before Approval):
   * Marks the selected PENDING_APPROVAL winner as EXCLUDED (so they can never be picked again
   * in this campaign) and draws 1 fresh replacement from the remaining Event Time Window pool.
   */
  public async replaceWinner(
    campaignId: string,
    winnerId: string,
    _actorId = 'admin'
  ): Promise<{
    campaign: EventDropCampaign;
    excludedWinner: EventDropWinner;
    replacementWinner: EventDropWinner | null;
    winners: EventDropWinner[];
    remainingPoolCount: number;
  }> {
    await this.ensureSchema();
    const campaign = await this.getCampaign(campaignId);
    if (!campaign) throw new EventDropError(404, 'CAMPAIGN_NOT_FOUND', 'Event campaign not found.');
    if (campaign.status !== 'PENDING_APPROVAL') {
      throw new EventDropError(
        409,
        'CAMPAIGN_NOT_PENDING_APPROVAL',
        `Cannot replace winners when campaign status is ${campaign.status}. Replacements are only allowed during PENDING_APPROVAL.`
      );
    }

    const existingWinners = await this.listWinners(campaignId);
    const target = existingWinners.find((w) => w.id === winnerId);
    if (!target) {
      throw new EventDropError(404, 'WINNER_NOT_FOUND', 'Selected winner slot not found in this campaign.');
    }
    if (target.withdrawalStatus !== 'PENDING_APPROVAL') {
      throw new EventDropError(
        409,
        'WINNER_NOT_REPLACEABLE',
        `Winner slot status is ${target.withdrawalStatus} and cannot be replaced.`
      );
    }

    const pool = this.getPool();
    if (!pool) {
      const mem = this.memoryWinners.get(winnerId);
      if (mem) mem.withdrawalStatus = 'EXCLUDED';
    } else {
      await pool.query(
        `UPDATE event_drop_winners
         SET withdrawal_status = 'EXCLUDED'
         WHERE id = $1 AND campaign_id = $2 AND withdrawal_status = 'PENDING_APPROVAL'`,
        [winnerId, campaignId]
      );
    }

    const excludedWinner: EventDropWinner = { ...target, withdrawalStatus: 'EXCLUDED' };
    const alreadySeenUserIds = new Set(existingWinners.map((w) => w.userId));
    const eligible = await this.getEligibleUsersInWindow(campaign.windowStartAt, campaign.windowEndAt);
    const remaining = eligible.filter((u) => !alreadySeenUserIds.has(u.userId));

    let replacementWinner: EventDropWinner | null = null;
    if (remaining.length > 0) {
      const picked = cryptoShuffle(remaining)[0];
      const nowIso = new Date().toISOString();
      replacementWinner = {
        id: `evw_${crypto.randomUUID()}`,
        campaignId: campaign.id,
        userId: picked.userId,
        whatsappNumber: picked.whatsappNumber,
        sivanTag: picked.sivanTag,
        fullName: picked.fullName,
        awardedNgn: campaign.rewardPerWinnerNgn,
        withdrawalFeeNgn: campaign.withdrawalFeeNgn,
        claimedNuban: null,
        withdrawalStatus: 'PENDING_APPROVAL',
        transferId: null,
        awardedAt: nowIso,
        withdrawnAt: null,
      };

      if (!pool) {
        this.memoryWinners.set(replacementWinner.id, replacementWinner);
      } else {
        await pool.query(
          `INSERT INTO event_drop_winners (
             id, campaign_id, user_id, whatsapp_number, sivan_tag, full_name,
             awarded_ngn, withdrawal_fee_ngn, withdrawal_status, awarded_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING_APPROVAL',NOW())
           ON CONFLICT (campaign_id, user_id) DO NOTHING`,
          [
            replacementWinner.id,
            replacementWinner.campaignId,
            replacementWinner.userId,
            replacementWinner.whatsappNumber,
            replacementWinner.sivanTag,
            replacementWinner.fullName,
            replacementWinner.awardedNgn,
            replacementWinner.withdrawalFeeNgn,
          ]
        );
      }
    }

    const updatedWinners = await this.listWinners(campaignId);
    const activePendingCount = updatedWinners.filter((w) => w.withdrawalStatus === 'PENDING_APPROVAL').length;

    if (!pool) {
      const memCamp = this.memoryCampaigns.get(campaignId);
      if (memCamp) memCamp.drawnCount = activePendingCount;
    } else {
      await pool.query(
        `UPDATE event_drop_campaigns SET drawn_count = $2 WHERE id = $1`,
        [campaignId, activePendingCount]
      );
    }

    const updatedCampaign = (await this.getCampaign(campaignId)) || {
      ...campaign,
      drawnCount: activePendingCount,
    };

    return {
      campaign: updatedCampaign,
      excludedWinner,
      replacementWinner,
      winners: updatedWinners,
      remainingPoolCount: Math.max(0, remaining.length - (replacementWinner ? 1 : 0)),
    };
  }

  /**
   * Step 2 (Admin Approval & Atomic Disbursement):
   * Atomically transitions PENDING_APPROVAL -> DRAWN (single-disbursement lock),
   * credits each approved PENDING_APPROVAL winner via createBalanceLedgerEntry,
   * and dispatches WhatsApp win notifications with Withdraw Now copy.
   */
  public async approveAndDisburse(
    campaignId: string,
    actorId = 'admin'
  ): Promise<{ campaign: EventDropCampaign; winners: EventDropWinner[] }> {
    await this.ensureSchema();
    const campaign = await this.getCampaign(campaignId);
    if (!campaign) throw new EventDropError(404, 'CAMPAIGN_NOT_FOUND', 'Event campaign not found.');
    if (campaign.status !== 'PENDING_APPROVAL') {
      throw new EventDropError(
        409,
        'CAMPAIGN_NOT_PENDING_APPROVAL',
        `Campaign status is ${campaign.status}. Draw winners first before approving disbursement.`
      );
    }

    const allWinners = await this.listWinners(campaignId);
    const approvedWinners = allWinners.filter((w) => w.withdrawalStatus === 'PENDING_APPROVAL');
    if (approvedWinners.length === 0) {
      throw new EventDropError(400, 'NO_APPROVED_WINNERS', 'No pending winners left to approve.');
    }

    const totalDisbursed = Math.round(approvedWinners.length * campaign.rewardPerWinnerNgn * 100) / 100;
    if (totalDisbursed > campaign.totalBudgetNgn + 0.001) {
      throw new EventDropError(400, 'BUDGET_EXCEEDED', 'Approved disbursement exceeds campaign budget.');
    }

    const nowIso = new Date().toISOString();
    const pool = this.getPool();

    // Atomic single-approval lock: ONLY ONE caller can ever transition PENDING_APPROVAL -> DRAWN
    if (!pool) {
      const current = this.memoryCampaigns.get(campaignId);
      if (!current || current.status !== 'PENDING_APPROVAL') {
        throw new EventDropError(409, 'ALREADY_APPROVED', 'Winners have already been approved and disbursed.');
      }
      current.status = 'DRAWN';
      current.drawnCount = approvedWinners.length;
      current.disbursedNgn = totalDisbursed;
      current.drawnAt = nowIso;
    } else {
      const lockRes = await pool.query(
        `UPDATE event_drop_campaigns
         SET status = 'DRAWN',
             drawn_count = $2,
             disbursed_ngn = $3,
             drawn_at = NOW()
         WHERE id = $1 AND status = 'PENDING_APPROVAL'
         RETURNING *`,
        [campaignId, approvedWinners.length, totalDisbursed]
      );
      if (lockRes.rowCount !== 1) {
        throw new EventDropError(409, 'ALREADY_APPROVED', 'Winners have already been approved and disbursed.');
      }
    }

    for (const winner of approvedWinners) {
      if (!pool) {
        const mem = this.memoryWinners.get(winner.id);
        if (mem) {
          mem.withdrawalStatus = 'CREDITED';
          mem.awardedAt = nowIso;
        }
      } else {
        await pool.query(
          `UPDATE event_drop_winners
           SET withdrawal_status = 'CREDITED', awarded_at = NOW()
           WHERE id = $1 AND campaign_id = $2`,
          [winner.id, campaignId]
        );
      }

      // Authoritative NGN ledger credit (backed by active settlement rail float)
      if (this.deps.creditWinnerNgn) {
        await this.deps.creditWinnerNgn({
          userId: winner.userId,
          amountNgn: campaign.rewardPerWinnerNgn,
          campaignId: campaign.id,
          campaignTitle: campaign.title,
        });
      } else {
        await createBalanceLedgerEntry(
          {
            userId: winner.userId,
            asset: 'ngn',
            amount: campaign.rewardPerWinnerNgn.toFixed(2),
            kind: 'credit_available',
            status: 'available',
            sourceType: 'event_drop_reward',
            sourceId: campaign.id,
            transferId: `event_drop_${campaign.id}_${winner.userId}`,
            description: `Sivan Ai Event Reward (${campaign.title})`,
          },
          { actorType: 'admin', actorId }
        );
      }

      // Non-blocking WhatsApp Win Alert (strict Withdraw Now copy, no em-dashes)
      if (winner.whatsappNumber) {
        void this.sendWinnerWhatsAppAlert({
          whatsappNumber: winner.whatsappNumber,
          fullName: winner.fullName,
          amountNgn: campaign.rewardPerWinnerNgn,
          withdrawalFeeNgn: campaign.withdrawalFeeNgn,
          campaignTitle: campaign.title,
        });
      }
    }

    const updatedCampaign = (await this.getCampaign(campaignId)) || {
      ...campaign,
      status: 'DRAWN' as const,
      drawnCount: approvedWinners.length,
      disbursedNgn: totalDisbursed,
      drawnAt: nowIso,
    };
    const finalWinners = await this.listWinners(campaignId);

    return { campaign: updatedCampaign, winners: finalWinners };
  }

  /**
   * Called during NGN bank withdrawal to apply an Event Drop withdrawal fee override
   * (e.g. 0 NGN fee) and enforce the anti-Sybil 1-payout-per-NUBAN-per-campaign rule.
   */
  public async resolveWinnerWithdrawalOverride(
    userId: string,
    destinationAccountNumber: string
  ): Promise<{ winnerId: string; campaignId: string; withdrawalFeeNgn: number } | null> {
    await this.ensureSchema();
    const cleanNuban = String(destinationAccountNumber || '').trim();
    const pool = this.getPool();

    let winner: EventDropWinner | null = null;
    if (!pool) {
      for (const w of this.memoryWinners.values()) {
        if (w.userId === userId && w.withdrawalStatus === 'CREDITED') {
          winner = w;
          break;
        }
      }
      if (!winner) return null;
      if (cleanNuban) {
        for (const w of this.memoryWinners.values()) {
          if (w.campaignId === winner.campaignId && w.claimedNuban === cleanNuban && w.id !== winner.id) {
            throw new EventDropError(
              403,
              'CAMPAIGN_DUPLICATE_NUBAN',
              'This destination bank account has already received a reward payout for this event.'
            );
          }
        }
      }
      return {
        winnerId: winner.id,
        campaignId: winner.campaignId,
        withdrawalFeeNgn: winner.withdrawalFeeNgn,
      };
    }

    const res = await pool.query(
      `SELECT * FROM event_drop_winners
       WHERE user_id = $1 AND withdrawal_status = 'CREDITED'
       ORDER BY awarded_at DESC
       LIMIT 1`,
      [userId]
    );
    if (!res.rows[0]) return null;
    winner = this.mapWinnerRow(res.rows[0]);

    if (cleanNuban) {
      const dup = await pool.query(
        `SELECT id FROM event_drop_winners
         WHERE campaign_id = $1 AND claimed_nuban = $2 AND id <> $3
         LIMIT 1`,
        [winner.campaignId, cleanNuban, winner.id]
      );
      if (dup.rows.length > 0) {
        throw new EventDropError(
          403,
          'CAMPAIGN_DUPLICATE_NUBAN',
          'This destination bank account has already received a reward payout for this event.'
        );
      }
    }

    return {
      winnerId: winner.id,
      campaignId: winner.campaignId,
      withdrawalFeeNgn: winner.withdrawalFeeNgn,
    };
  }

  public async markWinnerWithdrawn(winnerId: string, accountNumber: string, transferId: string): Promise<void> {
    await this.ensureSchema();
    const pool = this.getPool();
    const nowIso = new Date().toISOString();
    if (!pool) {
      const w = this.memoryWinners.get(winnerId);
      if (w) {
        w.withdrawalStatus = 'WITHDRAWN';
        w.claimedNuban = accountNumber;
        w.transferId = transferId;
        w.withdrawnAt = nowIso;
      }
      return;
    }

    await pool.query(
      `UPDATE event_drop_winners
       SET withdrawal_status = 'WITHDRAWN',
           claimed_nuban = $2,
           transfer_id = $3,
           withdrawn_at = NOW()
       WHERE id = $1`,
      [winnerId, accountNumber, transferId]
    );
  }

  private async sendWinnerWhatsAppAlert(params: {
    whatsappNumber: string;
    fullName: string;
    amountNgn: number;
    withdrawalFeeNgn: number;
    campaignTitle: string;
  }): Promise<void> {
    if (this.deps.notifyWinnerWhatsApp) {
      await this.deps.notifyWinnerWhatsApp(params);
      return;
    }

    try {
      const rawWaUrl = env.WHATSAPP_NOTIFICATION_URL || process.env.WHATSAPP_NOTIFICATION_URL;
      const secret = process.env.NOTIFY_SECRET || process.env.NOTIFICATION_SECRET || process.env.CORE_API_SECRET;
      if (!rawWaUrl || !secret) return;

      const amtText = `₦${params.amountNgn.toLocaleString('en-NG')}`;
      const feeNote =
        params.withdrawalFeeNgn === 0
          ? 'Your bank withdrawal fee for this reward is ₦0.'
          : `Withdrawal fee: ₦${params.withdrawalFeeNgn.toLocaleString('en-NG')}.`;

      const body =
        `🎉 Sivan Ai . You Won ${amtText}\n\n` +
        `Congratulations ${params.fullName}! You were selected in ${params.campaignTitle}.\n\n` +
        `• Credited to NGN Balance: ${amtText}\n` +
        `• ${feeNote}\n\n` +
        `To withdraw to your Nigerian bank account now, tap Withdraw Now or type WITHDRAW.`;

      const waNotifyUrl = rawWaUrl.endsWith('/api/notify') ? rawWaUrl : `${rawWaUrl.replace(/\/$/, '')}/api/notify`;
      const formattedTo = params.whatsappNumber.startsWith('whatsapp:')
        ? params.whatsappNumber
        : `whatsapp:${params.whatsappNumber.startsWith('+') ? params.whatsappNumber : `+${params.whatsappNumber.replace(/\D/g, '')}`}`;

      await fetch(waNotifyUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-notify-secret': secret,
        },
        body: JSON.stringify({ to: formattedTo, body }),
        signal: AbortSignal.timeout(8000),
      });
    } catch (err: any) {
      console.warn('[event-drops] WhatsApp winner alert failed:', err?.message || err);
    }
  }

  private mapCampaignRow(r: any): EventDropCampaign {
    return {
      id: String(r.id),
      title: String(r.title),
      windowStartAt: new Date(r.window_start_at).toISOString(),
      windowEndAt: new Date(r.window_end_at).toISOString(),
      totalBudgetNgn: Number(r.total_budget_ngn),
      rewardPerWinnerNgn: Number(r.reward_per_winner_ngn),
      maxWinners: Number(r.max_winners),
      withdrawalFeeNgn: Number(r.withdrawal_fee_ngn),
      status: String(r.status) as EventDropStatus,
      drawnCount: Number(r.drawn_count),
      disbursedNgn: Number(r.disbursed_ngn),
      createdBy: String(r.created_by),
      createdAt: new Date(r.created_at).toISOString(),
      drawnAt: r.drawn_at ? new Date(r.drawn_at).toISOString() : null,
    };
  }

  private mapWinnerRow(r: any): EventDropWinner {
    return {
      id: String(r.id),
      campaignId: String(r.campaign_id),
      userId: String(r.user_id),
      whatsappNumber: r.whatsapp_number ? String(r.whatsapp_number) : null,
      sivanTag: r.sivan_tag ? String(r.sivan_tag) : null,
      fullName: String(r.full_name),
      awardedNgn: Number(r.awarded_ngn),
      withdrawalFeeNgn: Number(r.withdrawal_fee_ngn),
      claimedNuban: r.claimed_nuban ? String(r.claimed_nuban) : null,
      withdrawalStatus: String(r.withdrawal_status) as 'CREDITED' | 'WITHDRAWN',
      transferId: r.transfer_id ? String(r.transfer_id) : null,
      awardedAt: new Date(r.awarded_at).toISOString(),
      withdrawnAt: r.withdrawn_at ? new Date(r.withdrawn_at).toISOString() : null,
    };
  }
}

export const eventDropsService = new EventDropsService();
