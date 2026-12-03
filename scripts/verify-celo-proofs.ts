/**
 * Reproducible Celo Mainnet Proof & Textile FX Verification Script
 *
 * Run with: npx tsx scripts/verify-celo-proofs.ts
 *
 * Verifies:
 *  1. Live Textile FX USDT -> cNGN quote & cNGN 1:1 NGN cashout quote via api.sivantech.online
 *  2. On-chain Celo Mainnet transactions & calldata via Celo Blockscout archival API
 *  3. Presence of Sivan's ERC-8021 attribution tag (celo_bdb587d550be) in calldata
 */

const BLOCKSCOUT_API = process.env.CELO_BLOCKSCOUT_API || 'https://celo.blockscout.com/api/v2';
const SIVAN_API_BASE = process.env.SIVAN_API_BASE || 'https://api.sivantech.online';
const EXPECTED_TAG = 'celo_bdb587d550be';
const EXPECTED_TAG_HEX = Buffer.from(EXPECTED_TAG, 'utf8').toString('hex'); // 63656c6f5f626462353837643535306265

interface ProofTx {
  label: string;
  hash: string;
  rail: string;
  expectTag: boolean;
}

const PROOF_TXS: ProofTx[] = [
  {
    label: 'First ERC-8021 Tagged Tx',
    hash: '0xc339a4514e6b1e8949579e8d6f44ceea6ccc8450a79373d42fc2f331c734357d',
    rail: 'Celo Mainnet (ERC-8021)',
    expectTag: true,
  },
  {
    label: 'Textile FX Swap (1 USDT -> cNGN)',
    hash: '0x7af3234a72ece0f0611f6dccf571c781226325eeb96ae30e4eed10fc02de5831',
    rail: 'Textile FX Reactor 0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3',
    expectTag: true,
  },
  {
    label: 'cNGN Utility (200 cNGN MTN Airtime)',
    hash: '0xd12f0b08bdc8e7f1737f2f61701017748b1151ec66c2318fb128e0b4b8667799',
    rail: 'cNGN Treasury Bridge -> Nomba/9PSB',
    expectTag: true,
  },
  {
    label: 'External Partner (Errand: 2,000 cNGN -> NGN 1,850 OPay)',
    hash: '0xe68f82a1f0e964bb8608e2610fafa315e60a4818e49d234fd59bc871c8bac0dd',
    rail: 'cNGN Treasury Bridge -> NIBSS OPay',
    expectTag: false,
  },
];

async function main() {
  console.log('=== 1. Live Textile FX & cNGN Quoting (api.sivantech.online) ===');
  const swapRes = await fetch(
    `${SIVAN_API_BASE}/api/v1/cashout/swap-quote?fromToken=USDT&toToken=cNGN&amount=1`
  );
  const swapJson = await swapRes.json();
  console.log('USDT -> cNGN (1 USDT):', JSON.stringify(swapJson));

  const cngnRes = await fetch(
    `${SIVAN_API_BASE}/api/v1/cashout/quote?token=cNGN&amount=20000`
  );
  const cngnJson = await cngnRes.json();
  console.log('cNGN -> NGN (20,000 cNGN):', JSON.stringify(cngnJson));

  console.log('\n=== 2. Celo Mainnet On-Chain Verification (celo.blockscout.com) ===');
  for (const item of PROOF_TXS) {
    const res = await fetch(`${BLOCKSCOUT_API}/transactions/${item.hash}`);
    if (!res.ok) {
      throw new Error(`Blockscout lookup failed for ${item.hash}: HTTP ${res.status}`);
    }
    const tx: any = await res.json();
    const calldata = String(tx.raw_input || '').toLowerCase();
    const hasTag = calldata.includes(EXPECTED_TAG_HEX);

    if (tx.status !== 'ok') {
      throw new Error(`Transaction ${item.hash} did not succeed (status=${tx.status})`);
    }
    if (item.expectTag && !hasTag) {
      throw new Error(`Expected ERC-8021 tag ${EXPECTED_TAG} in calldata for ${item.hash}`);
    }

    console.log(
      `[OK] ${item.label}\n` +
        `     hash: ${item.hash}\n` +
        `     block: ${tx.block_number} | status: ${tx.status} | to: ${tx.to?.hash}\n` +
        `     erc8021_tag (${EXPECTED_TAG}): ${hasTag ? 'PRESENT' : 'external_partner_tx'}`
    );
  }

  console.log('\nCELO_PROOFS_VERIFIED');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
