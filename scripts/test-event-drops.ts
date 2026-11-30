import assert from 'node:assert/strict';
import { EventDropsService, EventDropError } from '../src/campaigns/event-drops.service.js';

async function run() {
  const credited: Array<{ userId: string; amountNgn: number }> = [];
  const notified: string[] = [];

  const mockEligible = [
    ...Array.from({ length: 20 }, (_, i) => ({
      userId: `usr_event_${i + 1}`,
      fullName: `Attendee ${i + 1}`,
      sivanTag: `@attendee${i + 1}`,
      whatsappNumber: `+23480100000${String(i + 10)}`,
      createdAt: '2026-12-06T14:30:00.000Z',
    })),
    // Must be excluded: missing @SivanTag (incomplete onboarding)
    {
      userId: 'usr_no_tag',
      fullName: 'Incomplete User',
      sivanTag: null,
      whatsappNumber: '+2348099999901',
      createdAt: '2026-12-06T14:35:00.000Z',
    },
    // Must be excluded: missing WhatsApp number (not a WhatsApp signup)
    {
      userId: 'usr_no_wa',
      fullName: 'Web Only User',
      sivanTag: '@webonly',
      whatsappNumber: null,
      createdAt: '2026-12-06T14:36:00.000Z',
    },
  ];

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

  // Verify mandatory WhatsApp + @SivanTag filter excludes incomplete users
  const filteredPool = await svc.getEligibleUsersInWindow(campaign.windowStartAt, campaign.windowEndAt);
  assert.equal(filteredPool.length, 20, 'Users without @SivanTag or WhatsApp must be excluded');
  assert.ok(!filteredPool.some((u) => u.userId === 'usr_no_tag' || u.userId === 'usr_no_wa'));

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
  assert.equal(drawRes.campaign.status, 'PENDING_APPROVAL');
  assert.equal(drawRes.winners.length, 5);
  assert.equal(drawRes.campaign.disbursedNgn, 0, 'No funds may be disbursed before Admin approval');
  assert.equal(credited.length, 0, 'No ledger credits may be written before Admin approval');
  assert.equal(notified.length, 0, 'No WhatsApp win alerts may be sent before Admin approval');

  // Pending winners must NOT get withdrawal override before approval
  const preApprovalOverride = await svc.resolveWinnerWithdrawalOverride(drawRes.winners[0].userId, '8102524846');
  assert.equal(preApprovalOverride, null);

  // 3. Replace a no-show / out-of-event attendee (slot #1) before approval
  const absentWinner = drawRes.winners[0];
  const replaceRes = await svc.replaceWinner(campaign.id, absentWinner.id, 'founder');
  assert.equal(replaceRes.excludedWinner.withdrawalStatus, 'EXCLUDED');
  assert.ok(replaceRes.replacementWinner, 'Must draw a fresh replacement from remaining pool');
  assert.notEqual(replaceRes.replacementWinner.userId, absentWinner.userId);
  assert.equal(credited.length, 0, 'Still zero credits during replacement');

  const pendingAfterReplace = replaceRes.winners.filter((w) => w.withdrawalStatus === 'PENDING_APPROVAL');
  assert.equal(pendingAfterReplace.length, 5, 'Must still have 5 active pending winners');
  assert.ok(
    !pendingAfterReplace.some((w) => w.userId === absentWinner.userId),
    'Excluded no-show must not remain in pending winners'
  );

  // 4. Fire 10 simultaneous Approve & Disburse clicks -> ONLY 1 may succeed, exactly 5 approved winners credited
  const approveAttempts = await Promise.allSettled(
    Array.from({ length: 10 }, () => svc.approveAndDisburse(campaign.id, 'founder'))
  );
  const approveFulfilled = approveAttempts.filter((r) => r.status === 'fulfilled');
  const approveRejected = approveAttempts.filter((r) => r.status === 'rejected');

  assert.equal(approveFulfilled.length, 1, `Expected 1 winning approval, got ${approveFulfilled.length}`);
  assert.equal(approveRejected.length, 9, `Expected 9 rejections, got ${approveRejected.length}`);

  const approveRes = (approveFulfilled[0] as PromiseFulfilledResult<any>).value;
  assert.equal(approveRes.campaign.status, 'DRAWN');
  assert.equal(approveRes.campaign.disbursedNgn, 10000);
  assert.equal(credited.length, 5);
  assert.equal(notified.length, 5);
  assert.equal(new Set(credited.map((c) => c.userId)).size, 5, 'All 5 credited winners must be unique');
  assert.ok(
    !credited.some((c) => c.userId === absentWinner.userId),
    'Excluded out-of-event user must NEVER be credited'
  );

  // 5. Withdrawal fee override + anti-Sybil same-NUBAN protection
  const creditedWinners = approveRes.winners.filter((w: any) => w.withdrawalStatus === 'CREDITED');
  assert.equal(creditedWinners.length, 5);
  const w1 = creditedWinners[0];
  const w2 = creditedWinners[1];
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
