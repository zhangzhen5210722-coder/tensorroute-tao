// TensorRoute 14-Case Automated Test Suite (Deterministic Crypto/ABI + Live Finney Mainnet 5-Precompile Verification)

(function (global) {
  'use strict';

  const C = global.TensorCrypto;
  const F = global.FinneyClient;
  const R = global.TensorRouter;

  function assert(cond, msg) {
    if (!cond) throw new Error(msg);
  }

  async function runAllTests(liveState) {
    const cases = [
      {
        id: 'T01',
        name: 'Keccak-256 standard selector sanity (transfer(address,uint256))',
        run: () => {
          const s = C.selector('transfer(address,uint256)');
          assert(s === '0xa9059cbb', `Expected 0xa9059cbb, got ${s}`);
          return `selector=${s}`;
        }
      },
      {
        id: 'T02',
        name: 'Subtensor EVM precompile 4-byte selectors match RaoFoundation/subtensor',
        run: () => {
          const m = C.selector('getUidCount(uint16)');
          const a = C.selector('getAlphaPrice(uint16)');
          const q = C.selector('simSwapTaoForAlpha(uint16,uint64)');
          const d = C.selector('getStoredRoundRange()');
          assert(m === '0x1f193572', `IMetagraph mismatch: ${m}`);
          assert(a === '0x69e38bc3', `IAlpha mismatch: ${a}`);
          assert(q === '0x27c3f0fb', `simSwap mismatch: ${q}`);
          assert(d === '0x060ccc42', `IDrand mismatch: ${d}`);
          return `0x1f193572 / 0x69e38bc3 / 0x27c3f0fb / 0x060ccc42`;
        }
      },
      {
        id: 'T03',
        name: 'Bittensor 9-decimal rao <-> 18-decimal EVM wei conversion invariants',
        run: () => {
          assert(C.taoToRao(1.5) === 1500000000n, 'taoToRao(1.5) failed');
          assert(Math.abs(C.raoToTao(2500000000n) - 2.5) < 1e-9, 'raoToTao failed');
          assert(Math.abs(C.weiToTao(58671379000000000n) - 0.058671379) < 1e-9, 'weiToTao failed');
          return '1 TAO = 1e9 rao = 1e18 wei exact';
        }
      },
      {
        id: 'T04',
        name: 'AxonInfo uint128 IPv4 endpoint decoder matches on-chain SN64 format',
        run: () => {
          const ip = C.decodeIpv4((52n << 24n) | (40n << 16n) | (13n << 8n) | 54n);
          assert(ip === '52.40.13.54', `Expected 52.40.13.54, got ${ip}`);
          assert(C.decodeIpv4(0n) === '0.0.0.0', 'Zero IP check failed');
          return `52.40.13.54 decoded`;
        }
      },
      {
        id: 'T05',
        name: 'Live Bittensor Finney Mainnet Chain ID == 964 & advancing block height',
        run: () => {
          assert(liveState.global && liveState.global.chainId === 964, `ChainId=${liveState.global && liveState.global.chainId}`);
          assert(liveState.global.blockNumber > 9_800_000, `Unexpected block ${liveState.global.blockNumber}`);
          return `chainId=964, block=#${liveState.global.blockNumber.toLocaleString()}`;
        }
      },
      {
        id: 'T06',
        name: 'All 5 Subtensor EVM precompiles live (0x0802 / 0x0803 / 0x0805 / 0x0808 / 0x0810)',
        run: () => {
          const pv = liveState.global.precompilesVerified;
          assert(pv.IMetagraph && pv.ISubnet && pv.IStaking && pv.IAlpha && pv.IDrand, 'Not all 5 precompiles verified');
          return `5/5 precompiles active (${liveState.global.totalNetworks}/${liveState.global.subnetLimit} subnets)`;
        }
      },
      {
        id: 'T07',
        name: 'Live IStaking (0x0805) TAO issuance & staking ratio bounds (0 < ratio < 100%)',
        run: () => {
          const g = liveState.global;
          assert(g.totalIssuanceTao > 1_000_000 && g.totalIssuanceTao < 21_000_000, `Issuance out of bounds: ${g.totalIssuanceTao}`);
          assert(g.stakingRatioPct > 20 && g.stakingRatioPct < 99, `Staking ratio out of bounds: ${g.stakingRatioPct}`);
          return `${g.totalStakeTao.toFixed(0)} / ${g.totalIssuanceTao.toFixed(0)} TAO (${g.stakingRatioPct.toFixed(1)}%)`;
        }
      },
      {
        id: 'T08',
        name: 'Live IAlpha (0x0808) fetches all 8 distinct subnets with positive dTAO liquidity',
        run: () => {
          assert(liveState.subnets && liveState.subnets.length === 8, `Expected 8 subnets`);
          for (const sn of liveState.subnets) {
            assert(sn.uidCount > 0 && sn.spotPriceTao > 0 && sn.taoInPool > 100, `Bad subnet SN${sn.netuid}`);
          }
          return `8/8 live subnets (SN64 pool=${liveState.subnets[0].taoInPool.toFixed(0)} TAO)`;
        }
      },
      {
        id: 'T09',
        name: 'Live simSwapTaoForAlpha (0x0808) agrees with spot price within AMM slippage bounds',
        run: () => {
          const sn64 = liveState.subnets.find(s => s.netuid === 64);
          assert(sn64 && sn64.sim1TaoAlpha > 0, 'Missing SN64 swap quote');
          const impliedPrice = 1 / sn64.sim1TaoAlpha;
          const relDiff = Math.abs(impliedPrice - sn64.spotPriceTao) / sn64.spotPriceTao;
          assert(relDiff < 0.05, `Swap vs spot divergence too wide: ${(relDiff * 100).toFixed(2)}%`);
          return `1 TAO -> ${sn64.sim1TaoAlpha.toFixed(4)} α64 (impact ${sn64.impact1TaoPct.toFixed(3)}%)`;
        }
      },
      {
        id: 'T10',
        name: 'Live ISubnet.getSubnetMetadata (0x0803) decodes UTF-8 subnet token symbols & tempos',
        run: () => {
          const syms = liveState.subnets.map(s => `SN${s.netuid}:${s.tokenSymbol}`).join(' ');
          assert(liveState.subnets.every(s => s.tokenSymbol && s.tempo > 0), 'Missing symbol or tempo');
          return syms;
        }
      },
      {
        id: 'T11',
        name: 'Live IMetagraph (0x0802) discovers active miners, validators & non-zero hotkeys',
        run: () => {
          const mg = liveState.metagraph;
          assert(mg && mg.scannedUids >= 32, 'Metagraph scan missing');
          assert(mg.miners.length > 0 && mg.validators.length > 0, 'No active miners/validators found');
          assert(mg.miners[0].hotkey && mg.miners[0].hotkey.startsWith('0x'), 'Missing hotkey');
          return `SN${mg.netuid}: ${mg.activeMinersCount} active miners, ${mg.validators.length} top validators`;
        }
      },
      {
        id: 'T12',
        name: 'Live IDrand (0x0810) verifiable randomness deterministically selects canary UID',
        run: () => {
          const dp = liveState.global.drandPulse;
          assert(dp.exists && dp.randomnessHex.length >= 66, 'Drand pulse missing');
          const c1 = R.selectDrandCanaryLocal(64, dp.round, dp.randomnessHex, 256);
          const c2 = R.selectDrandCanaryLocal(64, dp.round, dp.randomnessHex, 256);
          assert(c1.canaryUid === c2.canaryUid && c1.canaryUid >= 0 && c1.canaryUid < 256, 'Non-deterministic canary');
          return `round #${dp.round} -> canary UID ${c1.canaryUid}`;
        }
      },
      {
        id: 'T13',
        name: 'Fail-closed SLA policy reroutes when pool threshold exceeds smaller subnet depth',
        run: () => {
          const sn13 = liveState.subnets.find(s => s.netuid === 13);
          const strict = R.evaluateStageSLA(sn13, { minTaoPool: 50000, maxDriftPct: 10 });
          assert(!strict.passed && strict.reasons.length > 0, 'Strict SLA failed to trip on SN13');
          const sn64 = liveState.subnets.find(s => s.netuid === 64);
          const pass64 = R.evaluateStageSLA(sn64, { minTaoPool: 50000, maxDriftPct: 10 });
          assert(pass64.passed, 'SN64 should pass 50k TAO depth check');
          return `SN13 (${sn13.taoInPool.toFixed(0)} TAO) gated -> reroutes to SN64 (${sn64.taoInPool.toFixed(0)} TAO)`;
        }
      },
      {
        id: 'T14',
        name: 'Multi-Subnet Route Manifest integrates >=5 distinct subnets with SHA-256 digest',
        run: () => {
          const rt = liveState.route;
          assert(rt && rt.distinctNetuids.length >= 5, `Distinct subnets=${rt && rt.distinctNetuids.length}`);
          assert(rt.manifestSha256 && rt.manifestSha256.length === 66, 'Bad SHA-256 digest');
          return `${rt.distinctNetuids.length} distinct subnets, sha256=${C.shortHash(rt.manifestSha256, 8, 6)}`;
        }
      }
    ];

    const out = [];
    for (const tc of cases) {
      try {
        const detail = await tc.run();
        out.push({ id: tc.id, name: tc.name, passed: true, detail });
      } catch (err) {
        out.push({ id: tc.id, name: tc.name, passed: false, detail: err.message || String(err) });
      }
    }
    return {
      total: out.length,
      passed: out.filter(x => x.passed).length,
      failed: out.filter(x => !x.passed).length,
      results: out
    };
  }

  global.TensorTests = { runAllTests };
})(window);
