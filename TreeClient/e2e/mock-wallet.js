import crypto from 'node:crypto';
import { Wallet } from 'ethers';

const SEPOLIA_CHAIN_ID_HEX = '0xaa36a7';
const SEPOLIA_CHAIN_ID_DEC = '11155111';

function decodeSignMessage(raw) {
  if (typeof raw !== 'string') return String(raw);
  if (raw.startsWith('0x')) {
    return Buffer.from(raw.slice(2), 'hex').toString('utf8');
  }
  return raw;
}

/**
 * Installs a mocked EIP-1193 `window.ethereum` provider backed by a fresh
 * throwaway ethers Wallet generated in-memory for this test.
 */
export async function installMockWallet(page) {
  const wallet = Wallet.createRandom();
  const address = wallet.address;

  await page.exposeFunction('__ecochainMockEthRequest', async ({ method, params = [] }) => {
    switch (method) {
      case 'eth_requestAccounts':
      case 'eth_accounts':
        return [address];

      case 'eth_chainId':
        return SEPOLIA_CHAIN_ID_HEX;

      case 'net_version':
        return SEPOLIA_CHAIN_ID_DEC;

      case 'wallet_switchEthereumChain':
      case 'wallet_addEthereumChain':
        return null;

      case 'personal_sign': {
        // ethers BrowserProvider sends [messageHex, address]; handle both orders.
        const [first, second] = params;
        const msg =
          typeof first === 'string' &&
          first.toLowerCase() === address.toLowerCase()
            ? second
            : first;
        return wallet.signMessage(decodeSignMessage(msg));
      }

      case 'eth_sendTransaction':
        return `0x${crypto.randomBytes(32).toString('hex')}`;

      case 'eth_call': {
        const callData = params?.[0]?.data || '';
        // ERC-20 decimals() selector returns 18 (0x12).
        if (typeof callData === 'string' && callData.toLowerCase().startsWith('0x313ce567')) {
          return `0x${'12'.padStart(64, '0')}`;
        }
        return `0x${'0'.repeat(64)}`;
      }

      case 'eth_blockNumber':
        return '0x1';

      default:
        return null;
    }
  });

  await page.addInitScript(() => {
    const listeners = new Map();
    window.ethereum = {
      isMetaMask: true,
      request: ({ method, params }) => window.__ecochainMockEthRequest({ method, params }),
      on: (event, handler) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(handler);
      },
      removeListener: (event, handler) => {
        listeners.get(event)?.delete(handler);
      },
    };
  });

  return {
    wallet,
    address,
    lowercaseAddress: address.toLowerCase(),
  };
}
