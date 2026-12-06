/**
 * Satisfy the withdrawal PIN gate in a fixture, the way a real user would.
 *
 * WITHDRAWAL_PIN_ENFORCED flipped to default true in env.ts, because web PIN
 * enrollment and the two chat verification flows all landed. Both money-out
 * rails call assertWithdrawalAuthorised before anything that costs money, so
 * from that commit onward every fixture that moves funds has to present a PIN.
 *
 * Four suites predated the flip, seeded no PIN, and died on
 * "Set a withdrawal PIN before you withdraw." They were failing for a correct
 * reason: the product changed under them.
 *
 * The fix sets a real PIN through the real service and presents it on the
 * call. It does NOT set WITHDRAWAL_PIN_ENFORCED=false, and it does NOT seed
 * the PIN row by hand. Both of those would make the suites pass while
 * destroying the thing they are now in CI to prove: that the money-out path
 * refuses an unauthorised caller. A fixture that disables the control it runs
 * through is not a test, it is a green light.
 */
import { setWithdrawalPin } from '../../src/identity/withdrawal-pin.service.js';

/** Digits only, long enough for the min(6) on both rails' schemas. */
export const WITHDRAWAL_PIN = '246813';

/**
 * Give a seeded fixture user a withdrawal PIN.
 *
 * Idempotent: setting a PIN over an existing one is refused by the service, so
 * a suite that seeds the same user twice does not blow up on the second call.
 */
export async function givenWithdrawalPin(userId: string): Promise<void> {
  try {
    await setWithdrawalPin(userId, { pin: WITHDRAWAL_PIN }, { ipAddress: '127.0.0.1' });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/already|existing|current/i.test(message)) return;
    throw error;
  }
}
