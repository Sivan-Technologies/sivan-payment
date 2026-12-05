import test from 'node:test';
import assert from 'node:assert/strict';
import { env } from '../src/config/env.js';
import { solanaRpc } from '../src/wallets/solana/solana-rpc.js';

test('solanaRpc fails over cleanly when fallback endpoint returns HTTP 403 for indexed calls', async (t) => {
  const origFetch = globalThis.fetch;
  const origPrimary = env.SOLANA_RPC_URL;
  const origFallback = env.SOLANA_RPC_FALLBACK_URL;
  const calledUrls: string[] = [];

  (env as any).SOLANA_RPC_URL = 'https://primary-rpc.example.com';
  (env as any).SOLANA_RPC_FALLBACK_URL = 'https://fallback-rpc.example.com';

  t.after(() => {
    globalThis.fetch = origFetch;
    (env as any).SOLANA_RPC_URL = origPrimary;
    (env as any).SOLANA_RPC_FALLBACK_URL = origFallback;
  });

  globalThis.fetch = (async (input: any) => {
    const url = String(input);
    calledUrls.push(url);
    if (calledUrls.length === 1) {
      return new Response('rate limited', { status: 429 });
    }
    if (calledUrls.length === 2) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32602, message: 'Indexed requests require a personal token.' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        result: { value: [] },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await solanaRpc<{ value: unknown[] }>('getTokenAccountsByOwner', ['11111111111111111111111111111111'], {
    production: true,
  });

  assert.equal(res.usedFallback, true);
  assert.deepEqual(res.result, { value: [] });
  assert.deepEqual(calledUrls, [
    'https://primary-rpc.example.com',
    'https://fallback-rpc.example.com',
    'https://api.mainnet-beta.solana.com',
  ]);
});
