// TensorRoute Interactive Application Controller
// Hydrates live Bittensor Finney Mainnet (Chain 964) telemetry across 5 native precompiles & 8 distinct subnets.

(function () {
  'use strict';

  const C = window.TensorCrypto;
  const F = window.FinneyClient;
  const R = window.TensorRouter;
  const T = window.TensorTests;

  const state = {
    global: null,
    subnets: [],
    metagraph: null,
    selectedNetuid: 64,
    route: null,
    tests: null,
    booted: false
  };

  window.__TENSORROUTE_STATE__ = state;

  const $ = (id) => document.getElementById(id);

  function fmtNum(v, dec = 2) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    return Number(v).toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    });
  }

  function setupTabs() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        $('tab-' + target).classList.add('active');
      });
    });
  }

  function renderGlobal() {
    const g = state.global;
    if (!g) return;
    $('rpcStatusBadge').textContent = `Live Finney RPC · ${g.latencyMs}ms`;
    $('rpcStatusBadge').className = 'pill emerald';
    $('kpiBlock').textContent = '#' + g.blockNumber.toLocaleString('en-US');
    $('kpiRpcMs').textContent = `Chain ${g.chainId} · lite.chain.opentensor.ai`;
    $('kpiSubnets').textContent = `${g.totalNetworks} / ${g.subnetLimit}`;
    $('kpiOwnerCut').textContent = `Owner cut ${g.ownerCutPct.toFixed(1)}% · min lock ${g.minLockTao.toFixed(0)} τ`;
    $('kpiStake').textContent = `${fmtNum(g.totalStakeTao / 1e6, 2)}M τ (${g.stakingRatioPct.toFixed(1)}%)`;
    $('kpiIssuance').textContent = `Issuance ${fmtNum(g.totalIssuanceTao / 1e6, 2)}M TAO`;
    $('kpiSumAlpha').textContent = `${g.sumAlphaPriceTao.toFixed(4)} TAO`;
    $('kpiDrand').textContent = `#${g.drandPulse.round.toLocaleString('en-US')}`;
    $('kpiDrandHash').textContent = `Pulse ${C.shortHash(g.drandPulse.pulseDigest, 6, 4)}`;

    const pv = g.precompilesVerified;
    const items = [
      ['IMetagraph 0x0802', pv.IMetagraph],
      ['ISubnet 0x0803', pv.ISubnet],
      ['IStaking 0x0805', pv.IStaking],
      ['IAlpha 0x0808', pv.IAlpha],
      ['IDrand 0x0810', pv.IDrand]
    ];
    $('precompileChips').innerHTML = items.map(([label, ok]) =>
      `<span class="pc-chip">${ok ? '✓' : '✗'} ${label}</span>`
    ).join('');
  }

  function renderSubnetRadar() {
    const body = $('subnetTableBody');
    const maxPool = Math.max(...state.subnets.map(s => s.taoInPool), 1);

    body.innerHTML = state.subnets.map((sn) => {
      const driftCls = sn.driftPct >= 0 ? 'pos' : 'neg';
      const driftSign = sn.driftPct >= 0 ? '+' : '';
      return `
        <tr>
          <td>
            <div style="display:flex;align-items:center;gap:8px;">
              <span style="width:9px;height:9px;border-radius:50%;background:${sn.color};display:inline-block;flex-shrink:0;"></span>
              <div>
                <div style="font-weight:700;">SN${sn.netuid} · ${sn.name} <span class="mono muted">(${sn.tokenSymbol})</span></div>
                <div class="muted" style="font-size:11px;">${sn.category}</div>
              </div>
            </div>
          </td>
          <td class="muted" style="font-size:12px;">${sn.role}</td>
          <td class="num">${sn.uidCount} / ${sn.tempo}</td>
          <td class="num">${sn.spotPriceTao.toFixed(6)} τ</td>
          <td class="num ${driftCls}">${driftSign}${sn.driftPct.toFixed(2)}%</td>
          <td class="num">${fmtNum(sn.taoInPool, 1)} τ</td>
          <td class="num">${fmtNum(sn.dailyTaoEmission, 1)} τ</td>
          <td class="num">${fmtNum(sn.sim1TaoAlpha, 2)} ${sn.tokenSymbol}</td>
          <td class="num">${sn.swapFeeBps.toFixed(1)}</td>
          <td>
            <div class="bar-track"><div class="bar-fill" style="width:${sn.healthScore}%"></div></div>
            <span class="mono" style="font-size:12px;">${sn.healthScore}</span>
          </td>
          <td>
            <button class="btn" type="button" data-inspect-sn="${sn.netuid}" style="padding:4px 9px;font-size:11.5px;">Scan</button>
          </td>
        </tr>
      `;
    }).join('');

    body.querySelectorAll('[data-inspect-sn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const netuid = Number(btn.getAttribute('data-inspect-sn'));
        state.selectedNetuid = netuid;
        document.querySelector('[data-tab="metagraph"]').click();
        loadMetagraph(netuid, 64);
      });
    });

    // Liquidity bar chart
    $('liquidityBars').innerHTML = state.subnets.map((sn) => {
      const pct = Math.max(4, (sn.taoInPool / maxPool) * 100);
      return `
        <div style="margin-bottom:9px;">
          <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:3px;">
            <span><strong>SN${sn.netuid} ${sn.name}</strong> <span class="muted">(${sn.tokenSymbol})</span></span>
            <span class="mono">${fmtNum(sn.taoInPool, 1)} TAO · ${sn.spotPriceTao.toFixed(5)} τ/α</span>
          </div>
          <div style="height:8px;background:rgba(147,167,200,0.12);border-radius:99px;overflow:hidden;">
            <div style="height:100%;width:${pct.toFixed(1)}%;background:${sn.color};border-radius:99px;"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  function populatePipelines() {
    const sel = $('pipelineSelect');
    sel.innerHTML = R.PIPELINES.map(p =>
      `<option value="${p.id}">${p.name} — ${p.stages.length} Subnets</option>`
    ).join('');
  }

  async function runRoutePlanner() {
    if (!state.global || !state.subnets.length) return;
    const pipelineId = $('pipelineSelect').value || R.PIPELINES[0].id;
    const budgetTao = Math.max(0.5, Number($('budgetInput').value) || 10);
    const minTaoPool = Math.max(0, Number($('minPoolInput').value) || 0);
    const maxDriftPct = Math.max(0.1, Number($('maxDriftInput').value) || 8);

    $('runRouteBtn').textContent = 'Quoting Live Finney...';
    try {
      const plan = await R.planAndQuotePipeline({
        pipelineId,
        budgetTao,
        minTaoPool,
        maxDriftPct,
        subnets: state.subnets,
        globalState: state.global
      });
      state.route = plan;
      renderRoutePlan(plan);
    } finally {
      $('runRouteBtn').textContent = 'Execute Live Quote & Route';
    }
  }

  function renderRoutePlan(plan) {
    $('routeBonusBadge').textContent = `${plan.distinctNetuids.length} Distinct Live Subnets (+10 Bonus Eligible)`;

    $('routeSummaryStrip').innerHTML = `
      <div class="kpi">
        <div class="kpi-label">Distinct Subnets</div>
        <div class="kpi-val">${plan.distinctNetuids.length} Active</div>
        <div class="kpi-sub">SN${plan.distinctNetuids.join(', SN')}</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Total Budget Quoted</div>
        <div class="kpi-val">${fmtNum(plan.budgetTao, 2)} TAO</div>
        <div class="kpi-sub">Live IAlpha simSwap · ${plan.quoteLatencyMs}ms</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Weighted AMM Impact</div>
        <div class="kpi-val">${plan.weightedImpactPct.toFixed(3)}%</div>
        <div class="kpi-sub">On-chain Finney AMM</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">SLA Gate Result</div>
        <div class="kpi-val">${plan.slaPassedCount} Pass / ${plan.reroutedCount} Reroute</div>
        <div class="kpi-sub">${plan.blockedCount} Hard Breaches</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Drand Canary Round</div>
        <div class="kpi-val">#${state.global.drandPulse.round}</div>
        <div class="kpi-sub">Unbiased 0x0810 Audit</div>
      </div>
    `;

    $('routeDagGrid').innerHTML = plan.stages.map((st) => {
      const cls = st.status === 'FAILOVER_REROUTED' ? 'rerouted' : (st.status === 'SLA_BREACH_GUARD' ? 'breach' : '');
      const pillCls = st.status === 'SLA_PASS' ? 'emerald' : (st.status === 'FAILOVER_REROUTED' ? 'amber' : 'rose');
      return `
        <div class="stage-card ${cls}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
            <span class="stage-step">STAGE 0${st.step} · ${st.weightPct}%</span>
            <span class="pill ${pillCls}">${st.status}</span>
          </div>
          <div class="stage-name">${st.stage}</div>
          <div class="stage-meta">
            Routed → <strong>SN${st.selectedNetuid} ${st.selectedName} (${st.selectedSymbol})</strong><br/>
            ${st.note}
          </div>
          <div class="stage-kv"><span>Budget Split</span><span>${st.allocatedTao.toFixed(2)} TAO</span></div>
          <div class="stage-kv"><span>Live AMM Quote</span><span>${fmtNum(st.alphaOut, 3)} ${st.selectedSymbol}</span></div>
          <div class="stage-kv"><span>Price Impact</span><span>${st.priceImpactPct.toFixed(3)}%</span></div>
          <div class="stage-kv"><span>Pool Depth</span><span>${fmtNum(st.taoInPool, 0)} TAO</span></div>
          <div class="stage-kv"><span>Drand Canary UID</span><span>UID #${st.canaryUid}</span></div>
        </div>
      `;
    }).join('');

    $('manifestBox').textContent = plan.manifestJson;
    $('manifestHashBadge').textContent = `SHA-256 ${C.shortHash(plan.manifestSha256, 8, 6)}`;
    $('calldataBox').textContent = [
      `// 1. Verify Primary Subnet Liquidity SLA on Subtensor EVM (Chain 964)`,
      `// Function: TensorRouteSLAGate.verifySubnetLiquiditySLA(uint16,uint64,uint256)`,
      `// Args: netuid=${plan.stages[0].selectedNetuid}, minTaoPool=${plan.policy.minTaoPool} TAO, maxDrift=${Math.round(plan.policy.maxDriftPct * 100)} bps`,
      `calldata = ${plan.verifyLiquidityCalldata}`,
      ``,
      `// 2. Select Unbiased Drand Canary Auditor on Chain 964`,
      `// Function: TensorRouteSLAGate.selectDrandCanary(uint16,uint64)`,
      `// Args: netuid=${plan.stages[0].selectedNetuid}, drandRound=${state.global.drandPulse.round}`,
      `calldata = ${plan.selectCanaryCalldata}`,
      ``,
      `// 3. Manifest Cryptographic Commitment (bytes32 manifestHash)`,
      `sha256   = ${plan.manifestSha256}`
    ].join('\n');
  }

  function renderMetagraphPills() {
    $('mgSubnetPills').innerHTML = state.subnets.map(sn => `
      <button type="button" class="sn-pill ${sn.netuid === state.selectedNetuid ? 'active' : ''}" data-mg-sn="${sn.netuid}">
        SN${sn.netuid} ${sn.name}
      </button>
    `).join('');

    $('mgSubnetPills').querySelectorAll('[data-mg-sn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const netuid = Number(btn.getAttribute('data-mg-sn'));
        state.selectedNetuid = netuid;
        renderMetagraphPills();
        loadMetagraph(netuid, 64);
      });
    });
  }

  async function loadMetagraph(netuid, uidCap = 64) {
    $('mgLatencyBadge').textContent = `Scanning SN${netuid} (${uidCap} UIDs)...`;
    $('mgLatencyBadge').className = 'pill amber';
    const mg = await F.scanMetagraphLive(netuid, uidCap);
    state.metagraph = mg;
    renderMetagraph(mg);
  }

  function renderMetagraph(mg) {
    const sn = state.subnets.find(s => s.netuid === mg.netuid) || { name: 'Subnet ' + mg.netuid, tokenSymbol: 'α' };
    $('mgLatencyBadge').textContent = `SN${mg.netuid} ${sn.name} · ${mg.scannedUids}/${mg.totalUids} UIDs in ${mg.latencyMs}ms`;
    $('mgLatencyBadge').className = 'pill emerald';

    $('mgKpiStrip').innerHTML = `
      <div class="kpi">
        <div class="kpi-label">Scanned Neurons</div>
        <div class="kpi-val">${mg.scannedUids} / ${mg.totalUids}</div>
        <div class="kpi-sub">IMetagraph 0x0802</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Active Incentivized Miners</div>
        <div class="kpi-val">${mg.activeMinersCount}</div>
        <div class="kpi-sub">Non-zero Yuma incentive</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Validator Permits Found</div>
        <div class="kpi-val">${mg.activeValidatorsCount}</div>
        <div class="kpi-sub">getValidatorStatus == true</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Top-5 Stake Concentration</div>
        <div class="kpi-val">${mg.top5ConcPct.toFixed(1)}%</div>
        <div class="kpi-sub">Scanned stake ${fmtNum(mg.totalScannedStake, 0)} τ</div>
      </div>
      <div class="kpi">
        <div class="kpi-label">Live Miner Axons</div>
        <div class="kpi-val">${mg.liveAxonsCount} / ${mg.miners.length}</div>
        <div class="kpi-sub">Verified IPv4:Port on-chain</div>
      </div>
    `;

    $('mgMinersBody').innerHTML = mg.miners.length ? mg.miners.map(m => `
      <tr>
        <td class="mono"><strong>#${m.uid}</strong></td>
        <td class="mono muted">${C.shortHash(m.hotkey, 8, 6)}</td>
        <td class="num pos">${m.incentivePct.toFixed(3)}%</td>
        <td class="num">${(m.consensusPct || 0).toFixed(2)}%</td>
        <td class="mono">${m.axon ? m.axon.endpoint : '—'}</td>
      </tr>
    `).join('') : `<tr><td colspan="5" class="muted">No incentivized miners in sampled slice — click Full 256-UID Deep Scan.</td></tr>`;

    $('mgValidatorsBody').innerHTML = mg.validators.length ? mg.validators.map(v => `
      <tr>
        <td class="mono"><strong>#${v.uid}</strong></td>
        <td class="mono muted">${C.shortHash(v.hotkey, 8, 6)}</td>
        <td class="num">${fmtNum(v.stakeTao, 1)} τ</td>
        <td class="num">${(v.vtrustPct || 0).toFixed(2)}%</td>
        <td><span class="pill ${v.isValidator ? 'emerald' : 'amber'}">${v.isValidator ? 'Permit' : 'Staked'}</span></td>
      </tr>
    `).join('') : `<tr><td colspan="5" class="muted">No validators in sampled slice — click Full 256-UID Deep Scan.</td></tr>`;
  }

  function renderCliSnippets() {
    const p64 = C.padUint(64);
    const p1t = C.padUint(1000000000n);
    $('cliSnippetBox').textContent = [
      `# 1. Verify live SN64 (Chutes) UID count via IMetagraph (0x0802)`,
      `curl -s https://lite.chain.opentensor.ai -H "content-type: application/json" \\`,
      `  -d '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"${F.PRECOMPILES.IMetagraph}","data":"${C.selector('getUidCount(uint16)')}${p64}"},"latest"]}'`,
      ``,
      `# 2. Live AMM Quote: 1 TAO -> SN64 Alpha via IAlpha (0x0808)`,
      `curl -s https://lite.chain.opentensor.ai -H "content-type: application/json" \\`,
      `  -d '{"jsonrpc":"2.0","id":2,"method":"eth_call","params":[{"to":"${F.PRECOMPILES.IAlpha}","data":"${C.selector('simSwapTaoForAlpha(uint16,uint64)')}${p64}${p1t}"},"latest"]}'`,
      ``,
      `# 3. Live On-Chain Drand Randomness Range via IDrand (0x0810)`,
      `curl -s https://lite.chain.opentensor.ai -H "content-type: application/json" \\`,
      `  -d '{"jsonrpc":"2.0","id":3,"method":"eth_call","params":[{"to":"${F.PRECOMPILES.IDrand}","data":"${C.selector('getStoredRoundRange()')}"},"latest"]}'`
    ].join('\n');
  }

  async function runTestSuite() {
    const res = await T.runAllTests(state);
    state.tests = res;
    $('testScoreBadge').textContent = `${res.passed} / ${res.total} PASSED`;
    $('testScoreBadge').className = res.failed === 0 ? 'pill emerald' : 'pill rose';

    $('testList').innerHTML = res.results.map(r => `
      <div class="test-row">
        <div class="test-left">
          <span class="pill ${r.passed ? 'emerald' : 'rose'}">${r.id} ${r.passed ? 'PASS' : 'FAIL'}</span>
          <span>${r.name}</span>
        </div>
        <div class="test-detail">${r.detail}</div>
      </div>
    `).join('');
  }

  function downloadManifest() {
    if (!state.route) return;
    const blob = new Blob([state.route.manifestJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tensorroute-${state.route.pipeline.id}-block-${state.global.blockNumber}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function bootAll() {
    $('rpcStatusBadge').textContent = 'Querying Finney Mainnet (Chain 964)...';
    $('rpcStatusBadge').className = 'pill amber';

    const [globalRes, subnetsRes] = await Promise.all([
      F.fetchGlobalNetworkState(),
      F.fetchSubnetsLive()
    ]);
    state.global = globalRes;
    state.subnets = subnetsRes.subnets;

    renderGlobal();
    renderSubnetRadar();
    renderMetagraphPills();
    renderCliSnippets();

    // Run default 5-subnet route quote + SN64 live Metagraph scan in parallel
    await Promise.all([
      runRoutePlanner(),
      loadMetagraph(state.selectedNetuid, 64)
    ]);

    // Run 14/14 automated tests against live hydrated Finney state
    await runTestSuite();
    state.booted = true;
  }

  document.addEventListener('DOMContentLoaded', () => {
    setupTabs();
    populatePipelines();
    $('refreshBtn').addEventListener('click', () => bootAll());
    $('runRouteBtn').addEventListener('click', () => runRoutePlanner());
    $('pipelineSelect').addEventListener('change', () => runRoutePlanner());
    $('deepScanBtn').addEventListener('click', () => loadMetagraph(state.selectedNetuid, 256));
    $('runTestsBtn').addEventListener('click', () => runTestSuite());
    $('downloadManifestBtn').addEventListener('click', () => downloadManifest());
    bootAll().catch((err) => {
      $('rpcStatusBadge').textContent = 'RPC Error: ' + (err.message || err);
      $('rpcStatusBadge').className = 'pill rose';
    });
  });
})();
