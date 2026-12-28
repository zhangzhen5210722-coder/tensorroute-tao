// TensorRoute Multi-Subnet AI Workflow Orchestrator & Fail-Closed SLA Policy Engine
// Integrates 5 to 6 distinct Bittensor Subnets per workflow with live dTAO AMM budgeting & Drand canary selection.

(function (global) {
  'use strict';

  const C = global.TensorCrypto;
  const F = global.FinneyClient;

  const PIPELINES = [
    {
      id: 'alpha-quant',
      name: 'Verified Financial Alpha Agent',
      badge: '5 Distinct Subnets (+10 Track 3 Bonus)',
      tagline: 'Ingests live social/web streams, reasons with frontier models, generates quant alpha, attests in TEE, and serves at scale.',
      stages: [
        { step: 1, stage: 'Live Data Ingestion',      netuid: 13, fallbackNetuid: 19, weightPct: 12, commodity: 'Real-time social & web dataset slices (SN13 Data Universe)' },
        { step: 2, stage: 'Frontier CoT Reasoning',   netuid: 1,  fallbackNetuid: 64, weightPct: 16, commodity: 'Multi-step reasoning synthesis (SN1 Apex)' },
        { step: 3, stage: 'Quant Signal Scoring',     netuid: 8,  fallbackNetuid: 4,  weightPct: 24, commodity: 'Risk-adjusted trade signals (SN8 Taoshi PTN)' },
        { step: 4, stage: 'TEE Verification Gate',    netuid: 4,  fallbackNetuid: 64, weightPct: 22, commodity: 'Confidential hardware attestation (SN4 Targon)' },
        { step: 5, stage: 'Serverless Final Serving', netuid: 64, fallbackNetuid: 19, weightPct: 26, commodity: 'Low-cost high-RPS model serving (SN64 Chutes)' }
      ]
    },
    {
      id: 'sovereign-train',
      name: 'Sovereign Fine-Tune & Serve Stack',
      badge: '5 Distinct Subnets (+10 Track 3 Bonus)',
      tagline: 'End-to-end decentralized AI lifecycle: curated corpus -> foundation weights -> AutoML LoRA -> TEE eval -> low-latency serving.',
      stages: [
        { step: 1, stage: 'Training Corpus Pull',    netuid: 13, fallbackNetuid: 1,  weightPct: 14, commodity: 'Fresh domain-filtered corpus (SN13 Data Universe)' },
        { step: 2, stage: 'Base Checkpoint Select',  netuid: 9,  fallbackNetuid: 56, weightPct: 22, commodity: 'Open pretraining base model (SN9 IOTA Pretrain)' },
        { step: 3, stage: 'AutoML LoRA Fine-Tune',   netuid: 56, fallbackNetuid: 9,  weightPct: 26, commodity: 'Decentralized GPU LoRA training (SN56 Gradients)' },
        { step: 4, stage: 'Confidential TEE Audit',  netuid: 4,  fallbackNetuid: 64, weightPct: 20, commodity: 'Zero-leak benchmark evaluation (SN4 Targon)' },
        { step: 5, stage: 'Low-Latency Production',  netuid: 19, fallbackNetuid: 64, weightPct: 18, commodity: 'Sub-second production inference (SN19 Nineteen)' }
      ]
    },
    {
      id: 'consensus-mesh',
      name: '6-Subnet Consensus & Canary Mesh',
      badge: '6 Distinct Subnets (+10 Max Bonus)',
      tagline: 'Parallel multi-subnet ensemble with on-chain Drand (0x0810) canary auditing and automatic dTAO liquidity failover.',
      stages: [
        { step: 1, stage: 'Context Retrieval',       netuid: 13, fallbackNetuid: 1,  weightPct: 10, commodity: 'Live event retrieval (SN13 Data Universe)' },
        { step: 2, stage: 'Primary Serverless LLM',  netuid: 64, fallbackNetuid: 19, weightPct: 24, commodity: 'Primary inference throughput (SN64 Chutes)' },
        { step: 3, stage: 'TEE Co-Verification',     netuid: 4,  fallbackNetuid: 64, weightPct: 20, commodity: 'Hardware-attested verification (SN4 Targon)' },
        { step: 4, stage: 'Fast Edge Fallback',      netuid: 19, fallbackNetuid: 64, weightPct: 14, commodity: 'Low-latency hedge inference (SN19 Nineteen)' },
        { step: 5, stage: 'Deep Reasoning Judge',    netuid: 1,  fallbackNetuid: 4,  weightPct: 14, commodity: 'Disagreement arbiter (SN1 Apex)' },
        { step: 6, stage: 'Market Signal Overlay',   netuid: 8,  fallbackNetuid: 4,  weightPct: 18, commodity: 'Quantitative confidence score (SN8 Taoshi PTN)' }
      ]
    }
  ];

  function selectDrandCanaryLocal(netuid, drandRound, randomnessHex, uidCount) {
    // Matches TensorRouteSLAGate.sol: keccak256(abi.encodePacked(uint16 netuid, uint64 storedRound, bytes randomness)) % uidCount
    const randBytes = C.hexToBytes(randomnessHex);
    const packed = new Uint8Array(2 + 8 + randBytes.length);
    packed[0] = (netuid >> 8) & 0xff;
    packed[1] = netuid & 0xff;
    let r = BigInt(drandRound);
    for (let i = 7; i >= 0; i--) {
      packed[2 + i] = Number(r & 0xffn);
      r >>= 8n;
    }
    packed.set(randBytes, 10);
    const digest = C.keccak256(packed);
    const uid = uidCount > 0 ? Number(BigInt(digest) % BigInt(uidCount)) : 0;
    return { canaryUid: uid, pulseDigest: digest };
  }

  function evaluateStageSLA(subnet, policy) {
    const reasons = [];
    if (subnet.taoInPool < policy.minTaoPool) {
      reasons.push(`Pool ${subnet.taoInPool.toFixed(0)} TAO < ${policy.minTaoPool} TAO`);
    }
    if (Math.abs(subnet.driftPct) > policy.maxDriftPct) {
      reasons.push(`Spot/EMA drift ${subnet.driftPct.toFixed(2)}% > ${policy.maxDriftPct}%`);
    }
    if (subnet.uidCount < 32) {
      reasons.push(`Active UID capacity ${subnet.uidCount} < 32`);
    }
    return { passed: reasons.length === 0, reasons };
  }

  async function planAndQuotePipeline({ pipelineId, budgetTao, minTaoPool, maxDriftPct, subnets, globalState }) {
    const pipeline = PIPELINES.find(p => p.id === pipelineId) || PIPELINES[0];
    const snMap = new Map(subnets.map(s => [s.netuid, s]));
    const policy = { minTaoPool, maxDriftPct };

    const routedStages = pipeline.stages.map((st) => {
      const primary = snMap.get(st.netuid);
      const fallback = snMap.get(st.fallbackNetuid);
      const primaryCheck = evaluateStageSLA(primary, policy);
      let selected = primary;
      let rerouted = false;
      let status = 'SLA_PASS';
      let note = 'Primary subnet satisfies pool depth & Spot/EMA stability bounds.';

      if (!primaryCheck.passed) {
        const fbCheck = fallback ? evaluateStageSLA(fallback, policy) : { passed: false, reasons: ['No fallback'] };
        if (fbCheck.passed) {
          selected = fallback;
          rerouted = true;
          status = 'FAILOVER_REROUTED';
          note = `Fail-closed reroute from SN${primary.netuid} (${primaryCheck.reasons.join('; ')}) -> SN${fallback.netuid} ${fallback.name}.`;
        } else {
          status = 'SLA_BREACH_GUARD';
          note = `Both primary SN${primary.netuid} (${primaryCheck.reasons.join('; ')}) and fallback breached strict SLA guard.`;
        }
      }

      const allocatedTao = Number(((budgetTao * st.weightPct) / 100).toFixed(4));
      const canary = selectDrandCanaryLocal(
        selected.netuid,
        globalState.drandPulse.round,
        globalState.drandPulse.randomnessHex,
        selected.uidCount
      );

      return {
        ...st,
        primaryNetuid: primary.netuid,
        selectedNetuid: selected.netuid,
        selectedName: selected.name,
        selectedSymbol: selected.tokenSymbol,
        selectedColor: selected.color,
        spotPriceTao: selected.spotPriceTao,
        taoInPool: selected.taoInPool,
        driftPct: selected.driftPct,
        swapFeeBps: selected.swapFeeBps,
        healthScore: selected.healthScore,
        allocatedTao,
        rerouted,
        status,
        note,
        canaryUid: canary.canaryUid,
        canaryDigest: canary.pulseDigest
      };
    });

    // Live on-chain IAlpha.simSwapTaoForAlpha across EVERY selected stage subnet!
    const swapRes = await F.quoteMultiSubnetSwaps(
      routedStages.map(rs => ({ netuid: rs.selectedNetuid, taoAmount: rs.allocatedTao }))
    );

    let totalIdealTao = 0;
    let totalEffectiveImpactWeighted = 0;
    let slaPassedCount = 0;
    let reroutedCount = 0;
    let blockedCount = 0;

    const stagesWithQuotes = routedStages.map((rs, idx) => {
      const alphaOut = swapRes.quotes[idx].alphaOut;
      const idealAlpha = rs.spotPriceTao > 0 ? rs.allocatedTao / rs.spotPriceTao : 0;
      const priceImpactPct = idealAlpha > 0 ? Math.max(0, ((idealAlpha - alphaOut) / idealAlpha) * 100) : 0;
      totalIdealTao += rs.allocatedTao;
      totalEffectiveImpactWeighted += priceImpactPct * rs.allocatedTao;
      if (rs.status === 'SLA_PASS') slaPassedCount++;
      else if (rs.status === 'FAILOVER_REROUTED') reroutedCount++;
      else blockedCount++;

      return {
        ...rs,
        alphaOut,
        priceImpactPct
      };
    });

    const distinctNetuids = Array.from(new Set(stagesWithQuotes.map(s => s.selectedNetuid)));
    const weightedImpactPct = totalIdealTao > 0 ? totalEffectiveImpactWeighted / totalIdealTao : 0;

    // Encode exact Solidity calldata for TensorRouteSLAGate.verifySubnetLiquiditySLA(primaryNetuid, minTaoPoolRao, maxDriftBps)
    const primaryStage = stagesWithQuotes[0];
    const verifyLiquidityCalldata = C.encodeCall(
      'verifySubnetLiquiditySLA(uint16,uint64,uint256)',
      [primaryStage.selectedNetuid, C.taoToRao(minTaoPool), Math.round(maxDriftPct * 100)]
    );
    const selectCanaryCalldata = C.encodeCall(
      'selectDrandCanary(uint16,uint64)',
      [primaryStage.selectedNetuid, globalState.drandPulse.round]
    );

    const manifestPayload = {
      schema: 'tensorroute.manifest.v1',
      network: 'bittensor-finney-evm',
      chainId: globalState.chainId,
      blockNumber: globalState.blockNumber,
      drandRound: globalState.drandPulse.round,
      drandPulseDigest: globalState.drandPulse.pulseDigest,
      pipelineId: pipeline.id,
      pipelineName: pipeline.name,
      distinctSubnetsIntegrated: distinctNetuids.length,
      distinctNetuids,
      budgetTao,
      slaPolicy: { minTaoPoolTao: minTaoPool, maxSpotEmaDriftPct: maxDriftPct },
      weightedAmmImpactPct: Number(weightedImpactPct.toFixed(4)),
      summary: { slaPassedCount, reroutedCount, blockedCount },
      evmCalldata: {
        verifySubnetLiquiditySLA: verifyLiquidityCalldata,
        selectDrandCanary: selectCanaryCalldata
      },
      stages: stagesWithQuotes.map(s => ({
        step: s.step,
        stage: s.stage,
        primaryNetuid: s.primaryNetuid,
        selectedNetuid: s.selectedNetuid,
        subnetName: s.selectedName,
        allocatedTao: s.allocatedTao,
        liveAlphaQuote: Number(s.alphaOut.toFixed(6)),
        ammImpactPct: Number(s.priceImpactPct.toFixed(4)),
        canaryUid: s.canaryUid,
        status: s.status
      }))
    };

    const manifestJson = JSON.stringify(manifestPayload, null, 2);
    const manifestSha256 = await C.sha256Hex(manifestJson);

    return {
      pipeline,
      budgetTao,
      policy,
      quoteLatencyMs: swapRes.latencyMs,
      distinctNetuids,
      weightedImpactPct,
      slaPassedCount,
      reroutedCount,
      blockedCount,
      stages: stagesWithQuotes,
      verifyLiquidityCalldata,
      selectCanaryCalldata,
      manifestPayload,
      manifestJson,
      manifestSha256
    };
  }

  global.TensorRouter = {
    PIPELINES,
    selectDrandCanaryLocal,
    evaluateStageSLA,
    planAndQuotePipeline
  };
})(window);
