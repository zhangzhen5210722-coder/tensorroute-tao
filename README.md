# TensorRoute — Multi-Subnet Intelligence Router & dTAO SLA Engine on Bittensor EVM

> **2026 Bittensor Global Hackathon Submission**  
> **Primary Track:** Track 3 — *Build with Bittensor Subnets* (`5–8 Distinct Subnets Integrated`)  
> **Secondary Track:** Track 2 — *Developer Tools & Infrastructure* (`Subtensor EVM Precompile SDK & Solidity SLA Gate`)

**Live Demo (Zero API Keys, Direct Finney Mainnet Chain 964):** https://zhangzhen5210722-coder.github.io/tensorroute-tao/  
**Short Pitch & GTM Deck:** [`PITCH.md`](./PITCH.md)  
**Subtensor EVM Smart Contracts:** [`contracts/TensorRouteSLAGate.sol`](./contracts/TensorRouteSLAGate.sol) · [`contracts/ISubtensorPrecompiles.sol`](./contracts/ISubtensorPrecompiles.sol)

---

## What TensorRoute Solves

Production AI applications built on Bittensor need to combine **multiple specialized subnets** (data ingestion, reasoning, TEE verification, quant signals, training, and serverless inference) while protecting users from stale miner endpoints, thin dTAO AMM liquidity, and centralized indexer trust assumptions.

**TensorRoute** eliminates centralized middleware by talking **directly from the browser and Solidity smart contracts** to **5 native Bittensor Finney EVM precompiles (Chain ID `964`, `https://lite.chain.opentensor.ai`)** across **8 distinct flagship Bittensor subnets**:

| Subtensor EVM Precompile | Fixed Address | Live Role in TensorRoute |
| :--- | :--- | :--- |
| **`IMetagraph`** | `0x0000000000000000000000000000000000000802` | Live UID counts, Yuma incentives, validator permits, TAO stake, consensus, vTrust, `bytes32` hotkeys, and IPv4 Axon `IP:Port` discovery |
| **`ISubnet`** | `0x0000000000000000000000000000000000000803` | Live global active subnet counts (`totalNetworks / subnetLimit`), owner cuts, tempos, and on-chain UTF-8 subnet token symbols |
| **`IStaking`** | `0x0000000000000000000000000000000000000805` | Live global TAO issuance, total staked TAO, and network staking ratio |
| **`IAlpha`** | `0x0000000000000000000000000000000000000808` | Live dTAO spot & EMA prices, pool TAO depth, per-block emissions, AMM swap fee bps, net TAO flow, and live `simSwapTaoForAlpha` multi-subnet budget quoting |
| **`IDrand`** | `0x0000000000000000000000000000000000000810` | Live on-chain Drand randomness beacon pulses (`getStoredRoundRange`, `getPulse`) for unbiased canary auditor UID selection |

---

## 8 Distinct Production Bittensor Subnets Integrated

Each subnet contributes a distinct commodity stage inside TensorRoute's composable workflows:

1. **SN64 — Chutes (`ش`)**: Serverless high-throughput open-model inference serving
2. **SN4 — Targon (`δ`)**: Confidential TEE hardware-attested inference & verification
3. **SN8 — Taoshi PTN (`θ`)**: Real-time proprietary quantitative trade signal scoring
4. **SN9 — IOTA Pretraining (`ι`)**: Distributed open foundation model checkpoints
5. **SN56 — Gradients (`ج`)**: Decentralized AutoML & GPU LoRA fine-tuning
6. **SN19 — Nineteen (`t`)**: Ultra-low-latency multimodal & text generation
7. **SN1 — Apex (`α`)**: Frontier chain-of-thought reasoning & disagreement arbitration
8. **SN13 — Data Universe (`ν`)**: Continuous real-time decentralized web & social data ingestion

---

## Core Capabilities

1. **8-Subnet Live Radar (`finney.js`)**: Parallel batched `eth_call` telemetry directly against Finney Mainnet (`ChainId: 964`), computing composite SLA health scores from real pool depth, Spot-vs-EMA drift, daily TAO emissions, and 1-TAO AMM price impact.
2. **Composable Multi-Subnet Router (`router.js`)**: Three production 5-to-6-subnet workflows (*Verified Financial Alpha Agent*, *Sovereign Fine-Tune & Serve Stack*, and *6-Subnet Consensus & Canary Mesh*) with live `simSwapTaoForAlpha` budget splits, fail-closed SLA rerouting, Drand (`0x0810`) canary auditor selection, and downloadable **SHA-256 attested Route Manifests**.
3. **Live Metagraph Scanner (`0x0802`)**: Parallel batch scanner discovering top active miners, live IPv4 Axon `IP:Port` endpoints, top validators, TAO stake, and Top-5 concentration metrics on any of the 8 subnets (supports quick 64-UID strided scan or full 256-UID deep scan).
4. **Subtensor EVM SLA Gate Contracts (`contracts/TensorRouteSLAGate.sol`)**: Production Solidity `^0.8.24` contract gating route escrow settlement on live `IMetagraph` neuron quality, `IAlpha` pool depth/drift bounds, and `IDrand` verifiable canary audits, with bit-exact ABI calldata encoding in the UI.
5. **14/14 Automated Verification Suite (`tests.js`)**: Runs live in the browser against Finney Mainnet to verify Keccak-256 selectors, `rao`/`wei` conversions, IPv4 Axon decoding, all 5 precompiles, all 8 subnets, swap/spot consistency, Drand determinism, fail-closed SLA rerouting, and SHA-256 manifest digests.

---

## Quick Start (Zero Build Tools Required)

```bash
git clone https://github.com/zhangzhen5210722-coder/tensorroute-tao.git
cd tensorroute-tao
# Serve with any static file server (Python, npx serve, VS Code Live Server, or GitHub Pages)
python3 -m http.server 8080
# Open http://localhost:8080
```

No API keys, no backend proxy, and no private keys are required — all reads execute directly from the browser against `https://lite.chain.opentensor.ai` (CORS `*`).

### Reproduce Live Precompile Calls via `curl`

```bash
# Live SN64 (Chutes) UID count via IMetagraph (0x0802)
curl -s https://lite.chain.opentensor.ai -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_call","params":[{"to":"0x0000000000000000000000000000000000000802","data":"0x1f1935720000000000000000000000000000000000000000000000000000000000000040"},"latest"]}'

# Live 1 TAO -> SN64 Alpha AMM Quote via IAlpha (0x0808)
curl -s https://lite.chain.opentensor.ai -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"eth_call","params":[{"to":"0x0000000000000000000000000000000000000808","data":"0x27c3f0fb0000000000000000000000000000000000000000000000000000000000000040000000000000000000000000000000000000000000000000000000003b9aca00"},"latest"]}'
```

---

## License

MIT License — see [`LICENSE`](./LICENSE). All code was built from scratch for the 2026 Bittensor Global Hackathon.
