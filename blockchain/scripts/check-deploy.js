const { ethers, network: hreNetwork } = require("hardhat");
const fs = require("fs");
const path = require("path");

/**
 * Read-only verification script for a recorded deployment in
 * `deployments/<network>.json`.
 *
 * Performs zero transactions and requires no funded signer.
 *
 * Checks:
 *   1. Deployment file exists, chainId matches provider, and all three
 *      contracts have deployed bytecode.
 *   2. Wiring:
 *        - EcoChainTree.ecoToken == EcoToken
 *        - EcoChainTree.registry == ReplantationRegistry
 *        - ReplantationRegistry.treeRegistry == EcoChainTree
 *        - ReplantationRegistry.ecoToken == EcoToken
 *   3. EcoToken.MINTER_ROLE is held by EcoChainTree only.
 *   4. EcoToken.FREEZER_ROLE holders match {EcoChainTree, ReplantationRegistry, FREEZER (.env)}
 *      and EcoToken.PAUSER_ROLE holders match {PAUSER (.env)}.
 *   5. Deployer holds no roles on EcoToken, EcoChainTree, or ReplantationRegistry.
 *
 * Usage:
 *   npx hardhat run scripts/check-deploy.js --network localhost
 *   npx hardhat run scripts/check-deploy.js --network sepolia
 */

let failures = 0;

function check(name, condition, detail = "") {
    if (condition) {
        console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
    } else {
        failures++;
        console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ""}`);
    }
}

function norm(address) {
    return ethers.getAddress(address);
}

function sameAddress(a, b) {
    if (!a || !b || !ethers.isAddress(a) || !ethers.isAddress(b)) {
        return false;
    }
    return norm(a) === norm(b);
}

function sortedUnique(addresses) {
    return Array.from(new Set(addresses.map(norm))).sort();
}

function setsEqual(actual, expected) {
    const a = sortedUnique(actual);
    const e = sortedUnique(expected);
    if (a.length !== e.length) {
        return false;
    }
    return a.every((addr, idx) => addr === e[idx]);
}

function resolveEnvAddress(envName, fallbackEnvName) {
    const raw = process.env[envName] || (fallbackEnvName ? process.env[fallbackEnvName] : "");
    if (!raw || !ethers.isAddress(raw) || raw === ethers.ZeroAddress) {
        return null;
    }
    return norm(raw);
}

async function findScanStartBlock(deployedAt, latestBlockNumber) {
    if (process.env.FROM_BLOCK !== undefined && process.env.FROM_BLOCK !== "") {
        const parsed = Number.parseInt(process.env.FROM_BLOCK, 10);
        if (!Number.isNaN(parsed) && parsed >= 0) {
            return Math.min(parsed, latestBlockNumber);
        }
    }

    if (latestBlockNumber <= 5000 || !deployedAt) {
        return 0;
    }

    const deployedSec = Math.floor(Date.parse(deployedAt) / 1000);
    if (Number.isNaN(deployedSec) || deployedSec <= 0) {
        return 0;
    }

    // Look back 1 hour before recorded deployment timestamp so clock skew is covered.
    const targetSec = Math.max(0, deployedSec - 3600);
    let lo = 0;
    let hi = latestBlockNumber;
    while (lo < hi) {
        const mid = Math.floor((lo + hi + 1) / 2);
        const block = await ethers.provider.getBlock(mid);
        if (block && block.timestamp <= targetSec) {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    return lo;
}

async function queryFilterChunked(contract, filter, fromBlock, toBlock, chunkSize = 50000) {
    if (fromBlock > toBlock) {
        return [];
    }
    const span = toBlock - fromBlock;
    if (span <= chunkSize) {
        try {
            return await contract.queryFilter(filter, fromBlock, toBlock);
        } catch (err) {
            if (span <= 1000) {
                throw err;
            }
            const smallerChunk = Math.max(1000, Math.floor(span / 4));
            return queryFilterChunked(contract, filter, fromBlock, toBlock, smallerChunk);
        }
    }

    const events = [];
    for (let start = fromBlock; start <= toBlock; start += chunkSize) {
        const end = Math.min(toBlock, start + chunkSize - 1);
        const part = await queryFilterChunked(contract, filter, start, end, chunkSize);
        events.push(...part);
    }
    return events;
}

function compareEvents(a, b) {
    if (a.blockNumber !== b.blockNumber) {
        return a.blockNumber - b.blockNumber;
    }
    const txA = a.transactionIndex ?? 0;
    const txB = b.transactionIndex ?? 0;
    if (txA !== txB) {
        return txA - txB;
    }
    return (a.index ?? 0) - (b.index ?? 0);
}

async function getActiveRoleHolders(contract, role, fromBlock, toBlock) {
    const granted = await queryFilterChunked(
        contract,
        contract.filters.RoleGranted(role),
        fromBlock,
        toBlock
    );
    const revoked = await queryFilterChunked(
        contract,
        contract.filters.RoleRevoked(role),
        fromBlock,
        toBlock
    );

    const timeline = [
        ...granted.map((e) => ({ type: "grant", event: e })),
        ...revoked.map((e) => ({ type: "revoke", event: e })),
    ].sort((a, b) => compareEvents(a.event, b.event));

    const active = new Set();
    for (const item of timeline) {
        const account = norm(item.event.args.account);
        if (item.type === "grant") {
            active.add(account);
        } else {
            active.delete(account);
        }
    }

    const verified = [];
    for (const account of active) {
        if (await contract.hasRole(role, account)) {
            verified.push(account);
        }
    }
    return sortedUnique(verified);
}

async function main() {
    const targetNetwork = process.env.DEPLOYMENT_NETWORK || hreNetwork.name;
    const deploymentPath = process.env.DEPLOYMENT_FILE
        ? path.resolve(process.env.DEPLOYMENT_FILE)
        : path.join(__dirname, "..", "deployments", `${targetNetwork}.json`);

    console.log(`\nChecking deployment record: ${path.relative(process.cwd(), deploymentPath)}`);

    if (!fs.existsSync(deploymentPath)) {
        throw new Error(`Deployment file not found: ${deploymentPath}`);
    }

    const record = JSON.parse(fs.readFileSync(deploymentPath, "utf8"));
    const contracts = record.contracts || {};
    const ecoTokenAddr = contracts.EcoToken;
    const ecoChainTreeAddr = contracts.EcoChainTree;
    const registryAddr = contracts.ReplantationRegistry;
    const deployerAddr = record.deployer;

    const hasAllAddresses =
        ethers.isAddress(ecoTokenAddr) &&
        ecoTokenAddr !== ethers.ZeroAddress &&
        ethers.isAddress(ecoChainTreeAddr) &&
        ecoChainTreeAddr !== ethers.ZeroAddress &&
        ethers.isAddress(registryAddr) &&
        registryAddr !== ethers.ZeroAddress;
    check(
        "deployment JSON contains valid EcoToken, EcoChainTree, ReplantationRegistry addresses",
        hasAllAddresses,
        hasAllAddresses
            ? `EcoToken=${ecoTokenAddr}, EcoChainTree=${ecoChainTreeAddr}, ReplantationRegistry=${registryAddr}`
            : `got EcoToken=${ecoTokenAddr}, EcoChainTree=${ecoChainTreeAddr}, ReplantationRegistry=${registryAddr}`
    );

    if (!hasAllAddresses) {
        process.exit(1);
    }

    const providerNetwork = await ethers.provider.getNetwork();
    const chainId = providerNetwork.chainId.toString();
    check(
        "connected chainId matches deployment record",
        !record.chainId || String(record.chainId) === chainId,
        `provider=${chainId}, record=${record.chainId}`
    );

    const [tokenCode, treeCode, registryCode] = await Promise.all([
        ethers.provider.getCode(ecoTokenAddr),
        ethers.provider.getCode(ecoChainTreeAddr),
        ethers.provider.getCode(registryAddr),
    ]);
    check("EcoToken has deployed bytecode", tokenCode !== "0x", ecoTokenAddr);
    check("EcoChainTree has deployed bytecode", treeCode !== "0x", ecoChainTreeAddr);
    check("ReplantationRegistry has deployed bytecode", registryCode !== "0x", registryAddr);

    if (tokenCode === "0x" || treeCode === "0x" || registryCode === "0x") {
        process.exit(1);
    }

    const ecoToken = await ethers.getContractAt("EcoToken", ecoTokenAddr);
    const ecoChainTree = await ethers.getContractAt("EcoChainTree", ecoChainTreeAddr);
    const registry = await ethers.getContractAt("ReplantationRegistry", registryAddr);

    // ── Wiring checks ──────────────────────────────────────────────────────
    const treeEcoToken = await ecoChainTree.ecoToken();
    check(
        "EcoChainTree.ecoToken == EcoToken",
        sameAddress(treeEcoToken, ecoTokenAddr),
        `on-chain=${treeEcoToken}`
    );

    const treeRegistry = await ecoChainTree.registry();
    check(
        "EcoChainTree.registry == ReplantationRegistry",
        sameAddress(treeRegistry, registryAddr),
        `on-chain=${treeRegistry}`
    );

    const registryTree = await registry.treeRegistry();
    check(
        "ReplantationRegistry.treeRegistry == EcoChainTree",
        sameAddress(registryTree, ecoChainTreeAddr),
        `on-chain=${registryTree}`
    );

    const registryEcoToken = await registry.ecoToken();
    check(
        "ReplantationRegistry.ecoToken == EcoToken",
        sameAddress(registryEcoToken, ecoTokenAddr),
        `on-chain=${registryEcoToken}`
    );

    // ── Role checks ────────────────────────────────────────────────────────
    const latestBlockNumber = await ethers.provider.getBlockNumber();
    const startBlock = await findScanStartBlock(record.deployedAt, latestBlockNumber);

    const [DEFAULT_ADMIN_ROLE, MINTER_ROLE, FREEZER_ROLE, PAUSER_ROLE, VERIFIER_ROLE] =
        await Promise.all([
            ecoToken.DEFAULT_ADMIN_ROLE(),
            ecoToken.MINTER_ROLE(),
            ecoToken.FREEZER_ROLE(),
            ecoToken.PAUSER_ROLE(),
            ecoChainTree.VERIFIER_ROLE(),
        ]);

    // 1. EcoToken MINTER_ROLE held by EcoChainTree only
    let minterHolders = null;
    try {
        minterHolders = await getActiveRoleHolders(ecoToken, MINTER_ROLE, startBlock, latestBlockNumber);
    } catch (err) {
        check("EcoToken MINTER_ROLE log scan succeeded", false, err.message);
    }
    if (minterHolders !== null) {
        check(
            "EcoToken MINTER_ROLE is held by EcoChainTree only",
            setsEqual(minterHolders, [ecoChainTreeAddr]),
            `holders=[${minterHolders.join(", ")}]`
        );
    }

    // 2. FREEZER_ROLE and PAUSER_ROLE holders match .env values
    const envFreezer = resolveEnvAddress("FREEZER", "ADMIN");
    if (!envFreezer) {
        check(
            "EcoToken FREEZER_ROLE holders match .env FREEZER (or ADMIN fallback)",
            false,
            "FREEZER (and ADMIN fallback) is missing or invalid in environment/.env"
        );
    } else {
        const expectedFreezers = sortedUnique([ecoChainTreeAddr, registryAddr, envFreezer]);
        let freezerHolders = null;
        try {
            freezerHolders = await getActiveRoleHolders(
                ecoToken,
                FREEZER_ROLE,
                startBlock,
                latestBlockNumber
            );
        } catch (err) {
            check("EcoToken FREEZER_ROLE log scan succeeded", false, err.message);
        }
        if (freezerHolders !== null) {
            check(
                "EcoToken FREEZER_ROLE holders match EcoChainTree, ReplantationRegistry, and .env FREEZER",
                setsEqual(freezerHolders, expectedFreezers),
                `actual=[${freezerHolders.join(", ")}], expected=[${expectedFreezers.join(", ")}]`
            );
        }
    }

    const envPauser = resolveEnvAddress("PAUSER", "ADMIN");
    if (!envPauser) {
        check(
            "EcoToken PAUSER_ROLE holders match .env PAUSER (or ADMIN fallback)",
            false,
            "PAUSER (and ADMIN fallback) is missing or invalid in environment/.env"
        );
    } else {
        const expectedPausers = [envPauser];
        let pauserHolders = null;
        try {
            pauserHolders = await getActiveRoleHolders(
                ecoToken,
                PAUSER_ROLE,
                startBlock,
                latestBlockNumber
            );
        } catch (err) {
            check("EcoToken PAUSER_ROLE log scan succeeded", false, err.message);
        }
        if (pauserHolders !== null) {
            check(
                "EcoToken PAUSER_ROLE holders match .env PAUSER",
                setsEqual(pauserHolders, expectedPausers),
                `actual=[${pauserHolders.join(", ")}], expected=[${expectedPausers.join(", ")}]`
            );
        }
    }

    // 3. Deployer holds no roles across all three contracts
    if (!deployerAddr || !ethers.isAddress(deployerAddr)) {
        check("deployer address present in deployment JSON", false, `got ${deployerAddr}`);
    } else {
        const deployerRoleChecks = [
            ["EcoToken.DEFAULT_ADMIN_ROLE", ecoToken.hasRole(DEFAULT_ADMIN_ROLE, deployerAddr)],
            ["EcoToken.MINTER_ROLE", ecoToken.hasRole(MINTER_ROLE, deployerAddr)],
            ["EcoToken.PAUSER_ROLE", ecoToken.hasRole(PAUSER_ROLE, deployerAddr)],
            ["EcoToken.FREEZER_ROLE", ecoToken.hasRole(FREEZER_ROLE, deployerAddr)],
            ["EcoChainTree.DEFAULT_ADMIN_ROLE", ecoChainTree.hasRole(DEFAULT_ADMIN_ROLE, deployerAddr)],
            ["EcoChainTree.VERIFIER_ROLE", ecoChainTree.hasRole(VERIFIER_ROLE, deployerAddr)],
            ["ReplantationRegistry.DEFAULT_ADMIN_ROLE", registry.hasRole(DEFAULT_ADMIN_ROLE, deployerAddr)],
        ];
        const results = await Promise.all(deployerRoleChecks.map(([, p]) => p));
        const heldByDeployer = deployerRoleChecks
            .filter((_, idx) => results[idx])
            .map(([label]) => label);
        check(
            "deployer holds no roles",
            heldByDeployer.length === 0,
            heldByDeployer.length === 0
                ? `deployer=${deployerAddr}`
                : `deployer ${deployerAddr} still holds: ${heldByDeployer.join(", ")}`
        );
    }

    console.log("");
    if (failures > 0) {
        console.error(`${failures} check(s) failed.`);
        process.exit(1);
    }
    console.log("All deployment checks passed.");
}

main()
    .then(() => process.exit(0))
    .catch((error) => {
        console.error(error);
        process.exit(1);
    });
