// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./ISubtensorPrecompiles.sol";

/// @title TensorRouteSLAGate
/// @notice On-chain multi-subnet SLA verifier, dTAO AMM budget quoter, Drand canary selector,
///         and conditional escrow settlement gate for Bittensor Subtensor EVM (Chain 964).
contract TensorRouteSLAGate {
    uint256 public constant RAO_PER_TAO = 1e9;
    uint256 public constant WEI_PER_RAO = 1e9;
    uint256 public constant BPS_DENOM   = 10_000;

    struct NeuronSLAReport {
        bool passed;
        uint16 incentive;
        uint16 consensus;
        uint64 stakeRao;
        uint16 axonPort;
        bytes32 hotkey;
    }

    struct SubnetLiquidityReport {
        bool passed;
        uint64 taoInPoolRao;
        uint256 spotPriceWei;
        uint256 movingPriceWei;
        uint256 driftBps;
        uint16 swapFeeRate;
    }

    struct RouteEscrow {
        address payer;
        address recipient;
        uint16 primaryNetuid;
        uint16 minerUid;
        uint16 minIncentive;
        uint64 minTaoPoolRao;
        uint256 maxDriftBps;
        uint64 drandRound;
        uint256 amountWei;
        bytes32 manifestHash;
        bool settled;
        bool refunded;
    }

    uint256 public nextEscrowId = 1;
    uint256 private _reentrancyLock;
    mapping(uint256 => RouteEscrow) public escrows;

    modifier nonReentrant() {
        if (_reentrancyLock != 0) revert ReentrancyBlocked();
        _reentrancyLock = 1;
        _;
        _reentrancyLock = 0;
    }

    event RouteEscrowCreated(
        uint256 indexed escrowId,
        address indexed payer,
        uint16 primaryNetuid,
        uint16 minerUid,
        uint256 amountWei,
        bytes32 manifestHash
    );
    event RouteEscrowSettled(
        uint256 indexed escrowId,
        bytes32 indexed minerHotkey,
        uint16 canaryUid,
        uint256 amountWei
    );
    event RouteEscrowRefunded(uint256 indexed escrowId, string reason);

    error ZeroValue();
    error InvalidRecipient();
    error ArrayLengthMismatch();
    error DrandPulseMissing(uint64 round);
    error EmptySubnet(uint16 netuid);
    error EscrowAlreadyClosed(uint256 escrowId);
    error NotPayer();
    error TransferFailed();
    error ReentrancyBlocked();

    /// @notice Verifies a live neuron on IMetagraph (0x0802) against incentive, consensus, and axon SLA bounds.
    function verifyNeuronSLA(
        uint16 netuid,
        uint16 uid,
        uint16 minIncentive,
        uint16 minConsensus,
        bool requireAxon
    ) public view returns (NeuronSLAReport memory report) {
        IMetagraph meta = IMetagraph(IMETAGRAPH_ADDRESS);
        uint16 count = meta.getUidCount(netuid);
        if (uid >= count) {
            return report;
        }
        report.incentive = meta.getIncentive(netuid, uid);
        report.consensus = meta.getConsensus(netuid, uid);
        report.stakeRao  = meta.getStake(netuid, uid);
        report.hotkey    = meta.getHotkey(netuid, uid);
        AxonInfo memory axon = meta.getAxon(netuid, uid);
        report.axonPort  = axon.port;

        bool axonOk = !requireAxon || (axon.port > 0 && axon.ip > 0);
        report.passed = (
            report.incentive >= minIncentive &&
            report.consensus >= minConsensus &&
            axonOk &&
            report.hotkey != bytes32(0)
        );
    }

    /// @notice Verifies dTAO pool depth and spot-vs-EMA price stability via IAlpha (0x0808).
    function verifySubnetLiquiditySLA(
        uint16 netuid,
        uint64 minTaoPoolRao,
        uint256 maxSpotEmaDriftBps
    ) public view returns (SubnetLiquidityReport memory report) {
        IAlpha alpha = IAlpha(IALPHA_ADDRESS);
        report.taoInPoolRao   = alpha.getTaoInPool(netuid);
        report.spotPriceWei   = alpha.getAlphaPrice(netuid);
        report.movingPriceWei = alpha.getMovingAlphaPrice(netuid);
        (report.swapFeeRate, , , , ) = alpha.getSwapState(netuid);

        if (report.movingPriceWei > 0) {
            uint256 diff = report.spotPriceWei >= report.movingPriceWei
                ? report.spotPriceWei - report.movingPriceWei
                : report.movingPriceWei - report.spotPriceWei;
            report.driftBps = (diff * BPS_DENOM) / report.movingPriceWei;
        } else {
            report.driftBps = BPS_DENOM;
        }

        report.passed = (
            report.taoInPoolRao >= minTaoPoolRao &&
            report.driftBps <= maxSpotEmaDriftBps &&
            report.spotPriceWei > 0
        );
    }

    /// @notice Atomically quotes a multi-subnet TAO compute/stake budget across N Bittensor subnets.
    function quoteMultiSubnetBudget(
        uint16[] calldata netuids,
        uint64[] calldata taoAmountsRao
    ) external view returns (uint256[] memory alphaQuotesRao, uint256[] memory spotPricesWei) {
        if (netuids.length != taoAmountsRao.length) revert ArrayLengthMismatch();
        IAlpha alpha = IAlpha(IALPHA_ADDRESS);
        alphaQuotesRao = new uint256[](netuids.length);
        spotPricesWei  = new uint256[](netuids.length);
        for (uint256 i = 0; i < netuids.length; i++) {
            alphaQuotesRao[i] = alpha.simSwapTaoForAlpha(netuids[i], taoAmountsRao[i]);
            spotPricesWei[i]  = alpha.getAlphaPrice(netuids[i]);
        }
    }

    /// @notice Deterministically selects an unbiased canary auditor UID using on-chain Drand randomness (0x0810).
    function selectDrandCanary(
        uint16 netuid,
        uint64 drandRound
    ) public view returns (uint16 canaryUid, bytes32 pulseDigest) {
        uint16 uidCount = IMetagraph(IMETAGRAPH_ADDRESS).getUidCount(netuid);
        if (uidCount == 0) revert EmptySubnet(netuid);

        (bool exists, uint64 storedRound, bytes memory randomness, ) =
            IDrand(IDRAND_ADDRESS).getPulse(drandRound);
        if (!exists || randomness.length == 0) revert DrandPulseMissing(drandRound);

        pulseDigest = keccak256(abi.encodePacked(netuid, storedRound, randomness));
        canaryUid   = uint16(uint256(pulseDigest) % uint256(uidCount));
    }

    /// @notice Locks native EVM TAO (18 decimals) into an SLA-gated multi-subnet route escrow.
    function createEscrowedRoute(
        address recipient,
        uint16 primaryNetuid,
        uint16 minerUid,
        uint16 minIncentive,
        uint64 minTaoPoolRao,
        uint256 maxDriftBps,
        uint64 drandRound,
        bytes32 manifestHash
    ) external payable returns (uint256 escrowId) {
        if (msg.value == 0) revert ZeroValue();
        if (recipient == address(0)) revert InvalidRecipient();

        escrowId = nextEscrowId++;
        escrows[escrowId] = RouteEscrow({
            payer: msg.sender,
            recipient: recipient,
            primaryNetuid: primaryNetuid,
            minerUid: minerUid,
            minIncentive: minIncentive,
            minTaoPoolRao: minTaoPoolRao,
            maxDriftBps: maxDriftBps,
            drandRound: drandRound,
            amountWei: msg.value,
            manifestHash: manifestHash,
            settled: false,
            refunded: false
        });

        emit RouteEscrowCreated(escrowId, msg.sender, primaryNetuid, minerUid, msg.value, manifestHash);
    }

    /// @notice Releases escrowed funds ONLY if live IMetagraph, IAlpha, and IDrand SLA checks all pass.
    /// @dev Enforces explicit `nonReentrant` + CEI (no `tx.origin == msg.sender` EOA assumption, safe under EIP-7702 delegated EOAs).
    function settleVerifiedRoute(uint256 escrowId) external nonReentrant {
        RouteEscrow storage e = escrows[escrowId];
        if (e.settled || e.refunded || e.amountWei == 0) revert EscrowAlreadyClosed(escrowId);

        NeuronSLAReport memory nRep = verifyNeuronSLA(e.primaryNetuid, e.minerUid, e.minIncentive, 0, false);
        SubnetLiquidityReport memory lRep = verifySubnetLiquiditySLA(e.primaryNetuid, e.minTaoPoolRao, e.maxDriftBps);
        (uint16 canaryUid, ) = selectDrandCanary(e.primaryNetuid, e.drandRound);

        if (!nRep.passed || !lRep.passed) {
            e.refunded = true;
            (bool okRefund, ) = e.payer.call{value: e.amountWei}("");
            if (!okRefund) revert TransferFailed();
            emit RouteEscrowRefunded(escrowId, !nRep.passed ? "NEURON_SLA_BREACH" : "LIQUIDITY_SLA_BREACH");
            return;
        }

        e.settled = true;
        (bool okPay, ) = e.recipient.call{value: e.amountWei}("");
        if (!okPay) revert TransferFailed();
        emit RouteEscrowSettled(escrowId, nRep.hotkey, canaryUid, e.amountWei);
    }
}// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./ISubtensorPrecompiles.sol";

/// @title TensorRouteSLAGate
/// @notice On-chain multi-subnet SLA verifier, dTAO AMM budget quoter, Drand canary selector,
///         and conditional escrow settlement gate for Bittensor Subtensor EVM (Chain 964).
contract TensorRouteSLAGate {
    uint256 public constant RAO_PER_TAO = 1e9;
    uint256 public constant WEI_PER_RAO = 1e9;
    uint256 public constant BPS_DENOM   = 10_000;

    struct NeuronSLAReport {
        bool passed;
        uint16 incentive;
        uint16 consensus;
        uint64 stakeRao;
        uint16 axonPort;
        bytes32 hotkey;
    }

    struct SubnetLiquidityReport {
        bool passed;
        uint64 taoInPoolRao;
        uint256 spotPriceWei;
        uint256 movingPriceWei;
        uint256 driftBps;
        uint16 swapFeeRate;
    }

    struct RouteEscrow {
        address payer;
        address recipient;
        uint16 primaryNetuid;
        uint16 minerUid;
        uint16 minIncentive;
        uint64 minTaoPoolRao;
        uint256 maxDriftBps;
        uint64 drandRound;
        uint256 amountWei;
        bytes32 manifestHash;
        bool settled;
        bool refunded;
    }

    uint256 public nextEscrowId = 1;
    mapping(uint256 => RouteEscrow) public escrows;

    event RouteEscrowCreated(
        uint256 indexed escrowId,
        address indexed payer,
        uint16 primaryNetuid,
        uint16 minerUid,
        uint256 amountWei,
        bytes32 manifestHash
    );
    event RouteEscrowSettled(
        uint256 indexed escrowId,
        bytes32 indexed minerHotkey,
        uint16 canaryUid,
        uint256 amountWei
    );
    event RouteEscrowRefunded(uint256 indexed escrowId, string reason);

    error ZeroValue();
    error InvalidRecipient();
    error ArrayLengthMismatch();
    error DrandPulseMissing(uint64 round);
    error EmptySubnet(uint16 netuid);
    error EscrowAlreadyClosed(uint256 escrowId);
    error NotPayer();
    error TransferFailed();

    /// @notice Verifies a live neuron on IMetagraph (0x0802) against incentive, consensus, and axon SLA bounds.
    function verifyNeuronSLA(
        uint16 netuid,
        uint16 uid,
        uint16 minIncentive,
        uint16 minConsensus,
        bool requireAxon
    ) public view returns (NeuronSLAReport memory report) {
        IMetagraph meta = IMetagraph(IMETAGRAPH_ADDRESS);
        uint16 count = meta.getUidCount(netuid);
        if (uid >= count) {
            return report;
        }
        report.incentive = meta.getIncentive(netuid, uid);
        report.consensus = meta.getConsensus(netuid, uid);
        report.stakeRao  = meta.getStake(netuid, uid);
        report.hotkey    = meta.getHotkey(netuid, uid);
        AxonInfo memory axon = meta.getAxon(netuid, uid);
        report.axonPort  = axon.port;

        bool axonOk = !requireAxon || (axon.port > 0 && axon.ip > 0);
        report.passed = (
            report.incentive >= minIncentive &&
            report.consensus >= minConsensus &&
            axonOk &&
            report.hotkey != bytes32(0)
        );
    }

    /// @notice Verifies dTAO pool depth and spot-vs-EMA price stability via IAlpha (0x0808).
    function verifySubnetLiquiditySLA(
        uint16 netuid,
        uint64 minTaoPoolRao,
        uint256 maxSpotEmaDriftBps
    ) public view returns (SubnetLiquidityReport memory report) {
        IAlpha alpha = IAlpha(IALPHA_ADDRESS);
        report.taoInPoolRao   = alpha.getTaoInPool(netuid);
        report.spotPriceWei   = alpha.getAlphaPrice(netuid);
        report.movingPriceWei = alpha.getMovingAlphaPrice(netuid);
        (report.swapFeeRate, , , , ) = alpha.getSwapState(netuid);

        if (report.movingPriceWei > 0) {
            uint256 diff = report.spotPriceWei >= report.movingPriceWei
                ? report.spotPriceWei - report.movingPriceWei
                : report.movingPriceWei - report.spotPriceWei;
            report.driftBps = (diff * BPS_DENOM) / report.movingPriceWei;
        } else {
            report.driftBps = BPS_DENOM;
        }

        report.passed = (
            report.taoInPoolRao >= minTaoPoolRao &&
            report.driftBps <= maxSpotEmaDriftBps &&
            report.spotPriceWei > 0
        );
    }

    /// @notice Atomically quotes a multi-subnet TAO compute/stake budget across N Bittensor subnets.
    function quoteMultiSubnetBudget(
        uint16[] calldata netuids,
        uint64[] calldata taoAmountsRao
    ) external view returns (uint256[] memory alphaQuotesRao, uint256[] memory spotPricesWei) {
        if (netuids.length != taoAmountsRao.length) revert ArrayLengthMismatch();
        IAlpha alpha = IAlpha(IALPHA_ADDRESS);
        alphaQuotesRao = new uint256[](netuids.length);
        spotPricesWei  = new uint256[](netuids.length);
        for (uint256 i = 0; i < netuids.length; i++) {
            alphaQuotesRao[i] = alpha.simSwapTaoForAlpha(netuids[i], taoAmountsRao[i]);
            spotPricesWei[i]  = alpha.getAlphaPrice(netuids[i]);
        }
    }

    /// @notice Deterministically selects an unbiased canary auditor UID using on-chain Drand randomness (0x0810).
    function selectDrandCanary(
        uint16 netuid,
        uint64 drandRound
    ) public view returns (uint16 canaryUid, bytes32 pulseDigest) {
        uint16 uidCount = IMetagraph(IMETAGRAPH_ADDRESS).getUidCount(netuid);
        if (uidCount == 0) revert EmptySubnet(netuid);

        (bool exists, uint64 storedRound, bytes memory randomness, ) =
            IDrand(IDRAND_ADDRESS).getPulse(drandRound);
        if (!exists || randomness.length == 0) revert DrandPulseMissing(drandRound);

        pulseDigest = keccak256(abi.encodePacked(netuid, storedRound, randomness));
        canaryUid   = uint16(uint256(pulseDigest) % uint256(uidCount));
    }

    /// @notice Locks native EVM TAO (18 decimals) into an SLA-gated multi-subnet route escrow.
    function createEscrowedRoute(
        address recipient,
        uint16 primaryNetuid,
        uint16 minerUid,
        uint16 minIncentive,
        uint64 minTaoPoolRao,
        uint256 maxDriftBps,
        uint64 drandRound,
        bytes32 manifestHash
    ) external payable returns (uint256 escrowId) {
        if (msg.value == 0) revert ZeroValue();
        if (recipient == address(0)) revert InvalidRecipient();

        escrowId = nextEscrowId++;
        escrows[escrowId] = RouteEscrow({
            payer: msg.sender,
            recipient: recipient,
            primaryNetuid: primaryNetuid,
            minerUid: minerUid,
            minIncentive: minIncentive,
            minTaoPoolRao: minTaoPoolRao,
            maxDriftBps: maxDriftBps,
            drandRound: drandRound,
            amountWei: msg.value,
            manifestHash: manifestHash,
            settled: false,
            refunded: false
        });

        emit RouteEscrowCreated(escrowId, msg.sender, primaryNetuid, minerUid, msg.value, manifestHash);
    }

    /// @notice Releases escrowed funds ONLY if live IMetagraph, IAlpha, and IDrand SLA checks all pass.
    function settleVerifiedRoute(uint256 escrowId) external {
        RouteEscrow storage e = escrows[escrowId];
        if (e.settled || e.refunded || e.amountWei == 0) revert EscrowAlreadyClosed(escrowId);

        NeuronSLAReport memory nRep = verifyNeuronSLA(e.primaryNetuid, e.minerUid, e.minIncentive, 0, false);
        SubnetLiquidityReport memory lRep = verifySubnetLiquiditySLA(e.primaryNetuid, e.minTaoPoolRao, e.maxDriftBps);
        (uint16 canaryUid, ) = selectDrandCanary(e.primaryNetuid, e.drandRound);

        if (!nRep.passed || !lRep.passed) {
            e.refunded = true;
            (bool okRefund, ) = e.payer.call{value: e.amountWei}("");
            if (!okRefund) revert TransferFailed();
            emit RouteEscrowRefunded(escrowId, !nRep.passed ? "NEURON_SLA_BREACH" : "LIQUIDITY_SLA_BREACH");
            return;
        }

        e.settled = true;
        (bool okPay, ) = e.recipient.call{value: e.amountWei}("");
        if (!okPay) revert TransferFailed();
        emit RouteEscrowSettled(escrowId, nRep.hotkey, canaryUid, e.amountWei);
    }
}
