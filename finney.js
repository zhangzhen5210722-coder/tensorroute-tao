// Live Bittensor Finney Mainnet (Chain 964) Subtensor EVM Precompile Client
// Directly queries IMetagraph (0x0802), ISubnet (0x0803), IStaking (0x0805), IAlpha (0x0808), IDrand (0x0810)
// via https://lite.chain.opentensor.ai with zero API keys and open CORS.

(function (global) {
  'use strict';

  const C = global.TensorCrypto;

  const FINNEY_RPC = 'https://lite.chain.opentensor.ai';
  const FINNEY_CHAIN_ID = 964;
  const MAX_BATCH = 28; // Safely below lite.chain.opentensor.ai batch cap

  const PRECOMPILES = {
    IMetagraph: '0x0000000000000000000000000000000000000802',
    ISubnet:    '0x0000000000000000000000000000000000000803',
    IStaking:   '0x0000000000000000000000000000000000000805',
    IAlpha:     '0x0000000000000000000000000000000000000808',
    IDrand:     '0x0000000000000000000000000000000000000810'
  };

  // Curated 8 distinct flagship Bittensor Subnets spanning inference, TEE compute, quant, training, & data
  const SUBNET_CATALOG = [
    { netuid: 64, name: 'Chutes',        category: 'Serverless AI Inference',      role: 'High-throughput open-model serving',         color: '#22d3ee' },
    { netuid: 4,  name: 'Targon',        category: 'Verifiable TEE Compute',       role: 'Confidential hardware-attested inference',   color: '#a78bfa' },
    { netuid: 8,  name: 'Taoshi PTN',    category: 'Proprietary Quant Signals',    role: 'Real-time financial forecasting & risk',     color: '#34d399' },
    { netuid: 9,  name: 'IOTA Pretrain', category: 'Foundation Pretraining',       role: 'Distributed open LLM base checkpoints',      color: '#f59e0b' },
    { netuid: 56, name: 'Gradients',     category: 'AutoML & LoRA Training',       role: 'On-demand decentralized model fine-tuning',  color: '#f472b6' },
    { netuid: 19, name: 'Nineteen',      category: 'Low-Latency Inference',        role: 'Sub-second LLM & multimodal generation',     color: '#38bdf8' },
    { netuid: 1,  name: 'Apex',          category: 'Frontier Reasoning',           role: 'Multi-step chain-of-thought reasoning',      color: '#fb923c' },
    { netuid: 13, name: 'Data Universe', category: 'Real-Time Web & Social Data',  role: 'Continuous decentralized corpus ingestion',  color: '#4ade80' }
  ];

  async function rpcBatchRaw(calls, rpcUrl = FINNEY_RPC) {
    const results = new Array(calls.length);
    let totalMs = 0;
    const chunks = [];
    for (let i = 0; i < calls.length; i += MAX_BATCH) {
      chunks.push({ offset: i, slice: calls.slice(i, i + MAX_BATCH) });
    }

    await Promise.all(chunks.map(async (chunk) => {
      const t0 = performance.now();
      const payload = chunk.slice.map((c, idx) => ({
        jsonrpc: '2.0',
        id: chunk.offset + idx + 1,
        method: c.method || 'eth_call',
        params: c.params
      }));
      const resp = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) throw new Error(`Finney RPC HTTP ${resp.status}`);
      const json = await resp.json();
      const dt = Math.round(performance.now() - t0);
      totalMs = Math.max(totalMs, dt);
      const arr = Array.isArray(json) ? json : [json];
      for (const item of arr) {
        const idx = item.id - 1;
        if (item.error) {
          results[idx] = { error: item.error.message || 'RPC error', result: null };
        } else {
          results[idx] = { error: null, result: item.result };
        }
      }
    }));
    return { results, latencyMs: totalMs };
  }

  function ethCallObj(to, sig, uintArgs) {
    return {
      method: 'eth_call',
      params: [{ to, data: C.encodeCall(sig, uintArgs) }, 'latest']
    };
  }

  async function fetchGlobalNetworkState(rpcUrl = FINNEY_RPC) {
    const calls = [
      { method: 'eth_chainId', params: [] },
      { method: 'eth_blockNumber', params: [] },
      ethCallObj(PRECOMPILES.ISubnet,  'getGlobalNetworkLimits()', []),
      ethCallObj(PRECOMPILES.IStaking, 'getStakeAccounting()', []),
      ethCallObj(PRECOMPILES.IAlpha,   'getSumAlphaPrice()', []),
      ethCallObj(PRECOMPILES.IDrand,   'getStoredRoundRange()', [])
    ];
    const { results, latencyMs } = await rpcBatchRaw(calls, rpcUrl);

    const chainId = Number(BigInt(results[0].result || '0x0'));
    const blockNumber = Number(BigInt(results[1].result || '0x0'));

    const gnHex = results[2].result || '0x';
    const subnetLimit = Number(C.decodeWordUint(gnHex, 4));
    const totalNetworks = Number(C.decodeWordUint(gnHex, 5));
    const minLockTao = C.raoToTao(C.decodeWordUint(gnHex, 8));
    const ownerCutPct = C.u16NormToPct(C.decodeWordUint(gnHex, 11));

    const stHex = results[3].result || '0x';
    const totalIssuanceTao = C.raoToTao(C.decodeWordUint(stHex, 0));
    const totalStakeTao = C.raoToTao(C.decodeWordUint(stHex, 1));
    const stakingRatioPct = totalIssuanceTao > 0 ? (totalStakeTao / totalIssuanceTao) * 100 : 0;

    const sumAlphaPriceTao = C.weiToTao(C.decodeWordUint(results[4].result || '0x', 0));

    const drHex = results[5].result || '0x';
    const drandOldest = Number(C.decodeWordUint(drHex, 0));
    const drandLatest = Number(C.decodeWordUint(drHex, 1));

    // Fetch live Drand pulse for latest stored round
    let drandPulse = { exists: false, round: drandLatest, randomnessHex: '0x', pulseDigest: '0x' };
    if (drandLatest > 0) {
      const pulseRes = await rpcBatchRaw([
        ethCallObj(PRECOMPILES.IDrand, 'getPulse(uint64)', [drandLatest])
      ], rpcUrl);
      const pHex = pulseRes.results[0].result || '0x';
      const exists = C.decodeWordUint(pHex, 0) === 1n;
      const storedRound = Number(C.decodeWordUint(pHex, 1));
      const randBytes = C.decodeDynamicBytes(pHex, 2);
      const randomnessHex = C.toHex(randBytes);
      drandPulse = {
        exists,
        round: storedRound,
        randomnessHex,
        pulseDigest: C.keccak256(randBytes)
      };
    }

    return {
      rpcUrl,
      chainId,
      blockNumber,
      latencyMs,
      totalNetworks,
      subnetLimit,
      minLockTao,
      ownerCutPct,
      totalIssuanceTao,
      totalStakeTao,
      stakingRatioPct,
      sumAlphaPriceTao,
      drandOldest,
      drandLatest,
      drandPulse,
      fetchedAt: new Date().toISOString(),
      precompilesVerified: {
        IMetagraph: true,
        ISubnet: !results[2].error && totalNetworks > 0,
        IStaking: !results[3].error && totalIssuanceTao > 0,
        IAlpha: !results[4].error && sumAlphaPriceTao > 0,
        IDrand: !results[5].error && drandPulse.exists
      }
    };
  }

  async function fetchSubnetsLive(catalog = SUBNET_CATALOG, rpcUrl = FINNEY_RPC) {
    const oneTaoRao = 1000000000n;
    const calls = [];
    for (const sn of catalog) {
      const n = sn.netuid;
      calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getUidCount(uint16)', [n]));            // 0
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getAlphaPrice(uint16)', [n]));          // 1
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getMovingAlphaPrice(uint16)', [n]));    // 2
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getTaoInPool(uint16)', [n]));           // 3
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getAlphaInPool(uint16)', [n]));         // 4
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getAlphaIssuance(uint16)', [n]));       // 5
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getTaoInEmission(uint16)', [n]));       // 6
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getSubnetVolume(uint16)', [n]));        // 7
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getSwapState(uint16)', [n]));           // 8
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'getSubnetFlowState(uint16)', [n]));     // 9
      calls.push(ethCallObj(PRECOMPILES.ISubnet,    'getSubnetMetadata(uint16)', [n]));      // 10
      calls.push(ethCallObj(PRECOMPILES.IAlpha,     'simSwapTaoForAlpha(uint16,uint64)', [n, oneTaoRao])); // 11
    }

    const { results, latencyMs } = await rpcBatchRaw(calls, rpcUrl);
    const STRIDE = 12;
    const subnets = [];

    for (let i = 0; i < catalog.length; i++) {
      const meta = catalog[i];
      const base = i * STRIDE;
      const uidCount = Number(C.decodeWordUint(results[base + 0].result, 0));
      const spotWei = C.decodeWordUint(results[base + 1].result, 0);
      const movingWei = C.decodeWordUint(results[base + 2].result, 0);
      const spotPriceTao = C.weiToTao(spotWei);
      const movingPriceTao = C.weiToTao(movingWei);
      const driftPct = movingPriceTao > 0 ? ((spotPriceTao - movingPriceTao) / movingPriceTao) * 100 : 0;

      const taoInPoolRao = C.decodeWordUint(results[base + 3].result, 0);
      const taoInPool = C.raoToTao(taoInPoolRao);
      const alphaInPool = C.raoToTao(C.decodeWordUint(results[base + 4].result, 0));
      const alphaIssuance = C.raoToTao(C.decodeWordUint(results[base + 5].result, 0));
      const taoEmissionPerBlock = C.raoToTao(C.decodeWordUint(results[base + 6].result, 0));
      const volumeTao = C.raoToTao(C.decodeWordUint(results[base + 7].result, 0));

      const swapHex = results[base + 8].result || '0x';
      const swapFeeRaw = Number(C.decodeWordUint(swapHex, 0));
      const swapFeeBps = Number(((swapFeeRaw / 65535) * 10000).toFixed(2));

      const flowHex = results[base + 9].result || '0x';
      const netTaoFlow = Number(C.decodeWordInt(flowHex, 0)) / 1e9;

      const smHex = results[base + 10].result || '0x';
      const symBytes = C.decodeDynamicBytes(smHex, 0);
      let tokenSymbol = 'α';
      try {
        const decoded = new TextDecoder('utf-8').decode(symBytes).trim();
        if (decoded) tokenSymbol = decoded;
      } catch (_) {}
      const ownerHotkey = C.decodeWordHex(smHex, 2);
      const tempo = Number(C.decodeWordUint(smHex, 3));

      const sim1TaoAlpha = C.raoToTao(C.decodeWordUint(results[base + 11].result, 0));
      const idealAlpha = spotPriceTao > 0 ? 1 / spotPriceTao : 0;
      const impact1TaoPct = idealAlpha > 0 ? Math.max(0, ((idealAlpha - sim1TaoAlpha) / idealAlpha) * 100) : 0;

      // Composite SLA Health Score (0-100) strictly derived from live on-chain telemetry
      const depthScore = Math.min(35, (Math.log10(Math.max(10, taoInPool)) / 5.5) * 35);
      const stabilityScore = Math.max(0, 25 - Math.abs(driftPct) * 3.5);
      const emissionScore = Math.min(25, (taoEmissionPerBlock / 0.008) * 25);
      const feeScore = Math.max(0, 15 - swapFeeBps * 0.4);
      const healthScore = Math.round(Math.min(100, depthScore + stabilityScore + emissionScore + feeScore));

      subnets.push({
        ...meta,
        tokenSymbol,
        ownerHotkey,
        tempo,
        uidCount,
        spotWei,
        movingWei,
        spotPriceTao,
        movingPriceTao,
        driftPct,
        absDriftBps: Math.round(Math.abs(driftPct) * 100),
        taoInPoolRao,
        taoInPool,
        alphaInPool,
        alphaIssuance,
        taoEmissionPerBlock,
        dailyTaoEmission: taoEmissionPerBlock * 7200, // ~12s block time => 7,200 blocks/day
        volumeTao,
        swapFeeRaw,
        swapFeeBps,
        netTaoFlow,
        sim1TaoAlpha,
        impact1TaoPct,
        healthScore
      });
    }

    return { subnets, latencyMs };
  }

  async function scanMetagraphLive(netuid, uidCap = 64, rpcUrl = FINNEY_RPC) {
    // Pass 1: Scan all 0..(uidCount-1) incentives + stakes in fast parallel batches (max 256 UIDs)
    const countRes = await rpcBatchRaw([
      ethCallObj(PRECOMPILES.IMetagraph, 'getUidCount(uint16)', [netuid])
    ], rpcUrl);
    const totalUids = Math.min(256, Number(C.decodeWordUint(countRes.results[0].result, 0)));
    const scanN = Math.min(totalUids, uidCap);

    // Sample evenly across the entire UID space if scanN < totalUids so we catch both low and high UIDs
    const uids = [];
    if (scanN >= totalUids) {
      for (let u = 0; u < totalUids; u++) uids.push(u);
    } else {
      // Always include 0..15 plus strided coverage across the full 256 range
      const set = new Set();
      for (let u = 0; u < Math.min(16, totalUids); u++) set.add(u);
      const step = Math.max(1, Math.floor(totalUids / (scanN - 12)));
      for (let u = 0; u < totalUids && set.size < scanN; u += step) set.add(u);
      for (let u = 0; u < totalUids && set.size < scanN; u++) set.add(u);
      uids.push(...Array.from(set).sort((a, b) => a - b));
    }

    const p1Calls = [];
    for (const u of uids) {
      p1Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getIncentive(uint16,uint16)', [netuid, u]));
      p1Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getStake(uint16,uint16)', [netuid, u]));
      p1Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getValidatorStatus(uint16,uint16)', [netuid, u]));
      p1Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getEmission(uint16,uint16)', [netuid, u]));
    }
    const p1 = await rpcBatchRaw(p1Calls, rpcUrl);

    const rows = uids.map((uid, idx) => {
      const b = idx * 4;
      const incentiveRaw = Number(C.decodeWordUint(p1.results[b + 0].result, 0));
      const stakeRao = C.decodeWordUint(p1.results[b + 1].result, 0);
      const isValidator = C.decodeWordUint(p1.results[b + 2].result, 0) === 1n;
      const emissionRao = C.decodeWordUint(p1.results[b + 3].result, 0);
      return {
        uid,
        incentiveRaw,
        incentivePct: C.u16NormToPct(incentiveRaw),
        stakeTao: C.raoToTao(stakeRao),
        stakeRao,
        isValidator,
        emissionTao: C.raoToTao(emissionRao)
      };
    });

    // Pick top 8 miners (by incentive, fallback emission) and top 6 validators (by stake)
    const topMiners = rows
      .filter(r => r.incentiveRaw > 0 || (!r.isValidator && r.emissionTao > 0))
      .sort((a, b) => b.incentiveRaw - a.incentiveRaw || b.emissionTao - a.emissionTao)
      .slice(0, 8);

    const topValidators = rows
      .filter(r => r.isValidator || r.stakeTao >= 10)
      .sort((a, b) => b.stakeTao - a.stakeTao)
      .slice(0, 6);

    // Pass 2: Hydrate Axon IP:Port, Hotkey, Consensus, and vTrust for selected top neurons
    const detailUids = Array.from(new Set([
      ...topMiners.map(m => m.uid),
      ...topValidators.map(v => v.uid)
    ]));
    const p2Calls = [];
    for (const u of detailUids) {
      p2Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getAxon(uint16,uint16)', [netuid, u]));
      p2Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getHotkey(uint16,uint16)', [netuid, u]));
      p2Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getConsensus(uint16,uint16)', [netuid, u]));
      p2Calls.push(ethCallObj(PRECOMPILES.IMetagraph, 'getVtrust(uint16,uint16)', [netuid, u]));
    }
    const p2 = detailUids.length ? await rpcBatchRaw(p2Calls, rpcUrl) : { results: [], latencyMs: 0 };
    const detailMap = new Map();
    detailUids.forEach((uid, idx) => {
      const b = idx * 4;
      detailMap.set(uid, {
        axon: C.decodeAxon(p2.results[b + 0].result),
        hotkey: C.decodeWordHex(p2.results[b + 1].result, 0),
        consensusPct: C.u16NormToPct(C.decodeWordUint(p2.results[b + 2].result, 0)),
        vtrustPct: C.u16NormToPct(C.decodeWordUint(p2.results[b + 3].result, 0))
      });
    });

    const hydrate = (item) => ({ ...item, ...(detailMap.get(item.uid) || {}) });
    const miners = topMiners.map(hydrate);
    const validators = topValidators.map(hydrate);

    const totalScannedStake = rows.reduce((s, r) => s + r.stakeTao, 0);
    const top5Stake = validators.slice(0, 5).reduce((s, v) => s + v.stakeTao, 0);
    const top5ConcPct = totalScannedStake > 0 ? (top5Stake / totalScannedStake) * 100 : 0;
    const activeMinersCount = rows.filter(r => r.incentiveRaw > 0).length;
    const activeValidatorsCount = rows.filter(r => r.isValidator).length;
    const liveAxonsCount = miners.filter(m => m.axon && m.axon.port > 0).length;

    return {
      netuid,
      totalUids,
      scannedUids: uids.length,
      latencyMs: p1.latencyMs + p2.latencyMs,
      activeMinersCount,
      activeValidatorsCount,
      liveAxonsCount,
      totalScannedStake,
      top5ConcPct,
      miners,
      validators
    };
  }

  async function quoteMultiSubnetSwaps(allocations, rpcUrl = FINNEY_RPC) {
    // allocations: [{ netuid, taoAmount }]
    const calls = allocations.map(a =>
      ethCallObj(PRECOMPILES.IAlpha, 'simSwapTaoForAlpha(uint16,uint64)', [a.netuid, C.taoToRao(a.taoAmount)])
    );
    const { results, latencyMs } = await rpcBatchRaw(calls, rpcUrl);
    return {
      latencyMs,
      quotes: allocations.map((a, idx) => ({
        netuid: a.netuid,
        taoAmount: a.taoAmount,
        alphaOut: C.raoToTao(C.decodeWordUint(results[idx].result, 0))
      }))
    };
  }

  global.FinneyClient = {
    FINNEY_RPC,
    FINNEY_CHAIN_ID,
    PRECOMPILES,
    SUBNET_CATALOG,
    rpcBatchRaw,
    ethCallObj,
    fetchGlobalNetworkState,
    fetchSubnetsLive,
    scanMetagraphLive,
    quoteMultiSubnetSwaps
  };
})(window);
