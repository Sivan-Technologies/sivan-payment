import assert from 'node:assert/strict';
import { EventDropsService, EventDropError } from '../src/campaigns/event-drops.service.js';

async function run() {
  const credited: Array<{ userId: string; amountNgn: number }> = [];
  const notified: string[] = [];

  const mockEligible = Array.from({ length: 20 }, (_, i) => ({
    userId: `usr_event_${i + 1}`,
    fullName: `Attendee ${i + 1}`,
    sivanTag: `@attendee${i + 1}`,
    whatsappNumber: `+23480100000${String(i + 10)}`,
    createdAt: '2026-12-06T14:30:00.000Z',
  }));

  const svc = new EventDropsService({
    useMemoryStore: true,
    listEligibleUsers: async () => mockEligible,
    creditWinnerNgn: async ({ userId, amountNgn }) => {
      credited.push({ userId, amountNgn });
    },
    notifyWinnerWhatsApp: async ({ whatsappNumber }) => {
      notified.push(whatsappNumber);
    },
  });

  // 1. Create Dec 6 campaign (10,000 NGN budget, 2,000 NGN reward -> 5 winners, 0 NGN fee)
  const campaign = await svc.createCampaign({
    title: 'Dec 6 Live Event Drop',
    windowStartAt: '2026-12-06T13:00:00.000Z',
    windowEndAt: '2026-12-06T16:00:00.000Z',
    totalBudgetNgn: 10000,
    rewardPerWinnerNgn: 2000,
    withdrawalFeeNgn: 0,
    status: 'ACTIVE',
    createdBy: 'founder',
  });
  assert.equal(campaign.maxWinners, 5);
  assert.equal(campaign.withdrawalFeeNgn, 0);

  // 2. Fire 10 simultaneous Draw Winners clicks -> ONLY 1 may succeed, exactly 5 unique winners
  const attempts = await Promise.allSettled(
    Array.from({ length: 10 }, () => svc.drawWinners(campaign.id, 'founder'))
  );
  const fulfilled = attempts.filter((r) => r.status === 'fulfilled');
  const rejected = attempts.filter((r) => r.status === 'rejected');

  assert.equal(fulfilled.length, 1, `Expected 1 winning draw, got ${fulfilled.length}`);
  assert.equal(rejected.length, 9, `Expected 9 ALREADY_DRAWN rejections, got ${rejected.length}`);
  for (const r of rejected) {
    const err = (r as PromiseRejectedResult).reason;
    assert.ok(err instanceof EventDropError && err.code === 'ALREADY_DRAWN');
  }

  const drawRes = (fulfilled[0] as PromiseFulfilledResult<any>).value;
  assert.equal(drawRes.winners.length, 5);
  assert.equal(drawRes.campaign.disbursedNgn, 10000);
  assert.equal(credited.length, 5);
  assert.equal(notified.length, 5);
  assert.equal(new Set(credited.map((c) => c.userId)).size, 5, 'All 5 winners must be unique');

  // 3. Withdrawal fee override + anti-Sybil same-NUBAN protection
  const w1 = drawRes.winners[0];
  const w2 = drawRes.winners[1];
  const override1 = await svc.resolveWinnerWithdrawalOverride(w1.userId, '8102524846');
  assert.ok(override1);
  assert.equal(override1.withdrawalFeeNgn, 0);

  await svc.markWinnerWithdrawn(override1.winnerId, '8102524846', 'ngntx_test_1');

  // Winner 2 attempting to withdraw to the SAME NUBAN must be blocked (403 CAMPAIGN_DUPLICATE_NUBAN)
  await assert.rejects(
    () => svc.resolveWinnerWithdrawalOverride(w2.userId, '8102524846'),
    (e: any) => e instanceof EventDropError && e.code === 'CAMPAIGN_DUPLICATE_NUBAN'
  );

  // Winner 2 withdrawing to a distinct NUBAN succeeds with 0 fee
  const override2 = await svc.resolveWinnerWithdrawalOverride(w2.userId, '8102524847');
  assert.ok(override2);
  assert.equal(override2.withdrawalFeeNgn, 0);

  console.log('ALL_EVENT_DROPS_CONCURRENCY_AND_FEE_TESTS_PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
