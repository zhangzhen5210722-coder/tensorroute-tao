// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Official Bittensor Subtensor EVM Precompile Interfaces (Finney Chain 964)
/// @notice Exact signatures and fixed addresses from RaoFoundation/subtensor precompiles/src/solidity

address constant IMETAGRAPH_ADDRESS = 0x0000000000000000000000000000000000000802;
address constant ISUBNET_ADDRESS    = 0x0000000000000000000000000000000000000803;
address constant ISTAKING_ADDRESS   = 0x0000000000000000000000000000000000000805;
address constant IALPHA_ADDRESS     = 0x0000000000000000000000000000000000000808;
address constant IDRAND_ADDRESS     = 0x0000000000000000000000000000000000000810;

struct AxonInfo {
    uint64 block;
    uint32 version;
    uint128 ip;
    uint16 port;
    uint8 ip_type;
    uint8 protocol;
}

interface IMetagraph {
    function getUidCount(uint16 netuid) external view returns (uint16);
    function getStake(uint16 netuid, uint16 uid) external view returns (uint64);
    function getConsensus(uint16 netuid, uint16 uid) external view returns (uint16);
    function getIncentive(uint16 netuid, uint16 uid) external view returns (uint16);
    function getDividends(uint16 netuid, uint16 uid) external view returns (uint16);
    function getEmission(uint16 netuid, uint16 uid) external view returns (uint64);
    function getVtrust(uint16 netuid, uint16 uid) external view returns (uint16);
    function getValidatorStatus(uint16 netuid, uint16 uid) external view returns (bool);
    function getLastUpdate(uint16 netuid, uint16 uid) external view returns (uint64);
    function getIsActive(uint16 netuid, uint16 uid) external view returns (bool);
    function getAxon(uint16 netuid, uint16 uid) external view returns (AxonInfo memory);
    function getHotkey(uint16 netuid, uint16 uid) external view returns (bytes32);
    function getColdkey(uint16 netuid, uint16 uid) external view returns (bytes32);
}

interface ISubnet {
    function getSubnetMetadata(uint16 netuid)
        external
        view
        returns (
            bytes memory tokenSymbol,
            bytes32 owner,
            bytes32 ownerHotkey,
            uint16 tempo,
            uint8 recycleOrBurn
        );

    function getGlobalNetworkLimits()
        external
        view
        returns (
            uint16 minActivityCutoff,
            uint16 adminFreezeWindow,
            uint16 ownerHyperparamRateLimit,
            uint64 dissolveScheduleDuration,
            uint16 subnetLimit,
            uint16 totalNetworks,
            uint64 networkImmunityPeriod,
            uint64 startCallDelay,
            uint64 minNetworkLockCost,
            uint64 lastNetworkLockCost,
            uint64 networkLockReductionInterval,
            uint16 subnetOwnerCut
        );

    function getMinBurn(uint16 netuid) external view returns (uint64);
}

interface IStaking {
    function getStakeAccounting() external view returns (uint64 totalIssuance, uint64 totalStake);
}

interface IAlpha {
    function getAlphaPrice(uint16 netuid) external view returns (uint256);
    function getMovingAlphaPrice(uint16 netuid) external view returns (uint256);
    function getTaoInPool(uint16 netuid) external view returns (uint64);
    function getAlphaInPool(uint16 netuid) external view returns (uint64);
    function getAlphaIssuance(uint16 netuid) external view returns (uint64);
    function simSwapTaoForAlpha(uint16 netuid, uint64 tao) external view returns (uint256);
    function simSwapAlphaForTao(uint16 netuid, uint64 alpha) external view returns (uint256);
    function getSubnetVolume(uint16 netuid) external view returns (uint256);
    function getTaoInEmission(uint16 netuid) external view returns (uint256);
    function getSumAlphaPrice() external view returns (uint256);
    function getSubnetFlowState(uint16 netuid)
        external
        view
        returns (
            int64 taoFlow,
            bool hasTaoFlowEma,
            uint64 taoFlowEmaBlock,
            int128 taoFlowEma,
            int64 protocolFlow,
            bool hasProtocolFlowEma,
            uint64 protocolFlowEmaBlock,
            int128 protocolFlowEma
        );
    function getSwapState(uint16 netuid)
        external
        view
        returns (
            uint16 feeRate,
            bool initialized,
            uint64 quoteWeight,
            uint64 taoReservoir,
            uint64 alphaReservoir
        );
}

interface IDrand {
    function getStoredRoundRange() external view returns (uint64 oldest, uint64 latest);
    function getPulse(uint64 round)
        external
        view
        returns (bool exists, uint64 storedRound, bytes memory randomness, bytes memory signature);
}
