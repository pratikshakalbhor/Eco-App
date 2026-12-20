// Public, non-secret reference data for the landing proof section.
// Replace the testCounts placeholders with numbers from the latest CI run.

export const PROOF = {
  network: 'Sepolia testnet',
  note: 'Sepolia testnet, not audited.',
  repo: 'https://github.com/pratikshakalbhor/Eco-App',
  contracts: {
    EcoToken: {
      address: '0xA28D03cB6e7360815C4bF44bD31f2e69D4645E8d',
      label: 'EcoToken',
    },
    EcoChainTree: {
      address: '0x693B6876782322f4eEA9e18674FC13b2A50a4A32',
      label: 'EcoChainTree',
    },
    ReplantationRegistry: {
      address: '0xE83Ee110B13feAFE3220e9C58E3EFa45c2567909',
      label: 'ReplantationRegistry',
    },
  },
  testCounts: {
    // TODO: replace '—' with numbers from the latest CI run.
    backend: '—',
    frontend: '—',
    contracts: '—',
  },
};

export const etherscanLink = (address) =>
  `https://sepolia.etherscan.io/address/${address}`;

export const githubLink = (repo) => repo;
