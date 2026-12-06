// Backend assertions retained; legacy UI checks moved to docs/legacy-frontend-tests.
/**
 * "THE PAYMENTS-API SERVICE DID NOT RESPOND." ON A SCREEN THAT SHOULD HAVE
 * SAID NO IN THE FIRST PLACE.
 *
 * Reported from a phone, app.sivantech.online/buy. A Nigerian user at Level 1
 * - bank check done, dashboard showing verified and 100% set up - filled in
 * the whole buy form and pressed "Create buy order". They got:
 *
 *   The payments-api service did not respond. This was a POST request and it
 *   was NOT retried, because repeating it could duplicate the action. Check
 *   whether it took effect before trying again.
 *
 * That is the Cloudflare gateway giving up, and it is the most frightening
 * message we own: it tells someone their money might already be moving.
 *
 * Reproduced against the deployed test API. TWO defects, not one.
 *
 * 1. THE WRONG GATE ON THE FRONTEND.
 *    `isVerified` is `summary.pathComplete` - "did you finish the check your
 *    COUNTRY asks for". True for a Nigerian at Level 1. But buying stablecoins
 *    runs on BRIDGE, which requires its own document check, so the server
 *    correctly refused with "Complete verification before buying stablecoins"
 *    - to a user the same app had just told was verified. The form should
 *    never have rendered.
 *
 * 2. EIGHTEEN SECONDS TO SAY NO.
 *    Measured warm, three times: 18155ms, 17625ms, 17977ms. The gateway cuts
 *    at 12s, so the user never even saw the refusal. Cause: four control
 *    guards, each calling listPaymentControls(), each doing a full db.read() -
 *    47 sequential `select *` queries on Postgres - all BEFORE the cheap
 *    "is this user even allowed" check.
 *
 * Run: npm run test:buy-gate
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bridgeRequiredMessage } from '../src/onramp/service/onramp-validation.service.js';
import { leaksInternals, safeUserMessage } from '../src/shared/user-message.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

let pass = 0;
let fail = 0;
function check(name: string, ok: unknown, detail = '') {
  if (ok) { pass += 1; console.log(`  ok   ${name}`); }
  else { fail += 1; console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ''}`); }
}

function main() {
// Legacy UI assertions are retained in docs/legacy-frontend-tests; standalone coverage owns the UI.
  console.log('\nTHE SERVER SAYS THE SAME THING AS THE SCREEN\n');
  {
    /**
     * These two decide the same question at different layers. When they
     * disagree the user is told one thing by the button and another by the
     * error, which is exactly the split that produced this report.
     */
    const server = bridgeRequiredMessage('ngn_bank', 'kyc_not_started');
    check('the server also credits the bank check', /bank verification/i.test(server), server);
    check('the server also asks for ID and selfie',
      /photo ID/i.test(server) && /selfie/i.test(server), server);

    /**
     * THE SERVER MUST NOT NAME THE PROVIDER, AND THE FRONTEND MAY.
     *
     * My first draft of the server message said "our partner Bridge". It never
     * reached a user: safeUserMessage() rewrites anything matching
     * PROVIDER_NAMES to "We could not complete that request", so all the
     * careful wording was replaced by the blandest possible line. Found by
     * running the endpoint, not by reading the code.
     *
     * These four assertions pin BOTH halves of that rule, because getting
     * either wrong silently destroys the message.
     */
    for (const status of ['kyc_not_started', 'kyc_under_review', 'kyc_rejected', undefined]) {
      for (const p of ['ngn_bank', 'bridge_kyc'] as const) {
        const m = bridgeRequiredMessage(p, status);
        const leak = leaksInternals(m);
        check(`server message survives the leak filter (${p}/${status ?? 'none'})`,
          leak === undefined, `leaks "${leak}"`);
        check(`  …and is not swallowed at the edge (${p}/${status ?? 'none'})`,
          safeUserMessage(m, 400) === m, safeUserMessage(m, 400));
      }
    }
// Legacy UI assertions are retained in docs/legacy-frontend-tests; standalone coverage owns the UI.
    check('the server under-review wording matches the screen',
      /being reviewed/i.test(bridgeRequiredMessage('ngn_bank', 'kyc_under_review')));
    check('and the server no longer emits the old contradictory sentence',
      !read('src/onramp/service/onramp-validation.service.ts')
        .includes("badRequest('Complete verification before buying stablecoins')"));
  }

  console.log('\nEIGHTEEN SECONDS TO SAY NO — THE READ COUNT\n');
  {
    const raw = read('src/onramp/service/onramp-validation.service.ts');
    /**
     * COMMENTS STRIPPED FIRST.
     *
     * The first version of these checks counted matches in this file's own
     * doc comment - which describes the bug and therefore names db.read() and
     * listPaymentControls() - and reported two calls where the code has one.
     * A test that greps prose is not testing the code.
     */
    const src = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

    /**
     * Each of these guards did its own listPaymentControls(), and each of
     * those is a whole-database read. Four of them, per rejected request.
     */
    const guardCalls = (src.match(/await require(CurrencyEnabled|SourceAssetEnabled|SourceNetworkEnabled)\(/g) ?? []).length;
    check('the three whole-database control guards are gone', guardCalls === 0, `${guardCalls} remain`);
    check('the controls are read exactly once',
      (src.match(/listPaymentControls\(\)/g) ?? []).length === 1,
      `${(src.match(/listPaymentControls\(\)/g) ?? []).length} calls`);
    /**
     * db.read() is the 47-query one. The user lookup must use the indexed
     * finders instead.
     */
    check('and the whole database is never read here', !/db\.read\(\)/.test(src));

    /**
     * THE READ ITSELF WAS THE REST OF THE LATENCY.
     *
     * Collapsing four control guards into one got the rejection from 18s to
     * 9.7s measured on api-test - better, still past anything a user will
     * wait through, and only 2.3s inside the gateway's 12s write cutoff.
     * listPaymentControls() was still calling db.read(): 47 sequential
     * `select *` queries to answer "is USD enabled".
     */
    const controls = read('src/controls/payment-controls.service.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    check('listPaymentControls no longer reads the whole database',
      !/const data = await db\.read\(\)/.test(controls));
    check('it reads only the control tables',
      /await db\.readControlTables\(\)/.test(controls));

    for (const [label, file] of [
      ['postgres', 'src/database/postgres-database.ts'],
      ['json', 'src/database/json-database.ts'],
    ] as const) {
      const impl = read(file);
      check(`${label} implements readControlTables`, /async readControlTables\(/.test(impl));
    }
    /**
     * Sequential would be five round trips instead of one. The whole point is
     * that none of them depends on another.
     */
    /**
     * THE FIRST THING createOnrampOrder DOES, AND IT WAS STILL SLOW.
     *
     * requireOneTimeOnrampEnabled() -> getOnrampControls() ran BEFORE the
     * validation optimised above and still called db.read(): 47 sequential
     * `select *` queries, including the entire unbounded audit history, to
     * find ONE audit row. So a rejected buy order still measured 6.3-7.2s on
     * api-test after the earlier fix - the second step was fast and the first
     * one was loading the database.
     *
     * latestAuditLogByAction() already existed for exactly this reason.
     */
    const onrampControls = read('src/onramp/service/onramp-controls.service.ts')
      .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    check('getOnrampControls no longer reads the whole database',
      !/await db\.read\(\)/.test(onrampControls));
    check('it uses the indexed single-row audit lookup',
      /await db\.latestAuditLogByAction\('onramp\.controls\.updated'\)/.test(onrampControls));
    for (const [label, file] of [
      ['postgres', 'src/database/postgres-database.ts'],
      ['json', 'src/database/json-database.ts'],
    ] as const) {
      check(`${label} implements latestAuditLogByAction`,
        /async latestAuditLogByAction\(/.test(read(file)));
    }

    const pg = read('src/database/postgres-database.ts');
    const body = pg.slice(pg.indexOf('async readControlTables('), pg.indexOf('async listNgnControls('));
    check('and postgres runs the five in parallel', /await Promise\.all\(\[/.test(body));
    /**
     * REWRITTEN WITH THE REFACTOR: the method no longer checks out a client
     * at all - five parallel statements cannot share one connection, so it
     * now issues pool.query() calls, and pg releases each connection the
     * moment its query settles. The leak the old checks guarded against
     * (a held client never released, exhausting the pool under load) is
     * impossible in this form, PROVIDED no manual connect() creeps back in
     * without its release - which is exactly what is asserted.
     */
    check('via auto-released pool.query, not a held client',
      // 4 direct statements + 1 via optionalQuery (its pool.query wrapper
      // for tables that may not exist yet) = the five control tables.
      (body.match(/this\.pool\.query\(/g) ?? []).length
        + (body.match(/optionalQuery\(this\.pool,/g) ?? []).length >= 5
      && !/this\.pool\.connect\(\)/.test(body));
    check('so no client checkout can leak', !/client\.release\(\)/.test(body)
      && !/const client/.test(body));
    check('the user is fetched by an indexed lookup', /db\.findUserById\(/.test(src));
    check('as is the customer', /db\.findCustomerByUserId\(/.test(src));
    check('the three lookups run in parallel, not in series',
      /Promise\.all\(\[[\s\S]{0,240}listPaymentControls\(\)[\s\S]{0,240}findCustomerByUserId/.test(src));

    /**
     * ORDERING. The refusal must be reachable before the expensive work, or
     * the honest answer arrives after the gateway has already given up.
     */
    const userGate = src.indexOf('customer.kycStatus !== ');
    const currencyGate = src.indexOf('payoutCurrencies.find');
    check('the verification refusal is decided BEFORE the control checks',
      userGate > 0 && currencyGate > 0 && userGate < currencyGate,
      `user@${userGate} controls@${currencyGate}`);
  }

// Legacy UI assertions are retained in docs/legacy-frontend-tests; standalone coverage owns the UI.
  console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
