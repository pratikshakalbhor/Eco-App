import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import LandingPage from '@/pages/Landing';

// Mock GSAP / Lenis / ScrollTrigger so jsdom does not try to animate or
// measure a pinned scroll scene.
vi.mock('gsap', () => ({
  gsap: {
    registerPlugin: vi.fn(),
    to: vi.fn(),
    set: vi.fn(),
    timeline: vi.fn().mockReturnValue({ add: vi.fn().mockReturnThis(), to: vi.fn().mockReturnThis() }),
    ticker: { add: vi.fn(), remove: vi.fn(), lagSmoothing: vi.fn() },
  },
}));
vi.mock('gsap/ScrollTrigger', () => ({
  ScrollTrigger: { getAll: vi.fn().mockReturnValue([]) },
}));
vi.mock('lenis', () => ({
  default: class {
    constructor() {
      this.on = vi.fn();
      this.raf = vi.fn();
      this.destroy = vi.fn();
    }
  },
}));

// Proof config is public reference data; keep it light.
vi.mock('@/config/proof.js', () => ({
  PROOF: {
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
    testCounts: { backend: '—', frontend: '—', contracts: '—' },
  },
  etherscanLink: vi.fn((address) => `https://sepolia.etherscan.io/address/${address}`),
}));

// Auth: logged-out visitor (no session).
vi.mock('@/hooks/authContext', () => {
  const ctx = React.createContext(null);
  return {
    AuthContext: ctx,
    useAuth: vi.fn(() => ({ user: null, login: vi.fn(), logout: vi.fn(), loading: false })),
  };
});

vi.mock('axios', () => {
  const instance = {
    get: vi.fn(),
    defaults: { headers: { common: {} } },
    create: vi.fn().mockReturnThis(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  };
  return { default: instance, ...instance };
});

function renderLanding() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <LandingPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Landing page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Skip the preloader so the page content renders immediately in tests.
    sessionStorage.setItem('ecochain_preloader_shown', '1');
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  it('renders both call-to-action buttons', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockResolvedValue({ data: { verified: 3, total: 7, debts_active: 1 } });

    renderLanding();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Explore the map/i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Launch app/i })).toBeInTheDocument();
  });

  it('shows live public stats without a wallet', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockResolvedValue({ data: { verified: 5, total: 12, debts_active: 2 } });

    renderLanding();

    await waitFor(() => {
      expect(screen.getByText('5')).toBeInTheDocument();
    });
  });
});
