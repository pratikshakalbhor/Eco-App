import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthProvider } from '@/hooks/useAuth';
import { useAuth } from '@/hooks/authContext';

// Mock axios
vi.mock('axios', () => {
  const instance = {
    get: vi.fn(),
    post: vi.fn(),
    defaults: { headers: { common: {} } },
    create: vi.fn().mockReturnThis(),
    interceptors: {
      request: { use: vi.fn() },
      response: { use: vi.fn() },
    },
  };
  return {
    default: instance,
    ...instance,
  };
});

// Mock web3Service
vi.mock('@/utils/web3Service', () => ({
  connectWallet: vi.fn().mockResolvedValue({ address: '0xtest123' }),
  signMessage: vi.fn().mockResolvedValue('0xsignature123'),
}));

function TestComponent() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="loading">{auth.loading ? 'loading' : 'done'}</span>
      <span data-testid="user">{auth.user ? auth.user.role : 'null'}</span>
      <button data-testid="login" onClick={() => auth.login()}>Login</button>
      <button data-testid="logout" onClick={() => auth.logout()}>Logout</button>
    </div>
  );
}

describe('useAuth Hook', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    const { connectWallet, signMessage } = await import('@/utils/web3Service');
    connectWallet.mockResolvedValue({ address: '0xtest123' });
    signMessage.mockResolvedValue('0xsignature123');
  });

  it('provides auth context', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue(new Error('no token'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
    });
  });

  it('starts with no user', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue(new Error('no token'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
  });

  it('logout clears user', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue(new Error('no token'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
    });

    screen.getByTestId('logout').click();
    await waitFor(() => {
      expect(axios.post).toHaveBeenCalledWith(expect.stringMatching(/\/api\/auth\/logout$/));
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
  });

  it('logs in via SIWE and sets the user from the verify response', async () => {
    const axios = (await import('axios')).default;
    const { connectWallet, signMessage } = await import('@/utils/web3Service');

    axios.get.mockResolvedValue({ data: { nonce: 'abc123' } }); // GetNonce (also answers the mount-time /api/auth/me check)

    axios.post
      .mockResolvedValueOnce({ data: { user: { id: '1', role: 'user', wallet_address: '0xtest' } } }); // VerifySignature

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
    });

    // Click login
    screen.getByTestId('login').click();

    await waitFor(() => {
      expect(connectWallet).toHaveBeenCalled();
      expect(signMessage).toHaveBeenCalled();
    });

    const signedMsg = signMessage.mock.calls[0][0];
    expect(signedMsg).toContain('wants you to sign in with your Ethereum account:');
    expect(signedMsg).toContain('URI:');
    expect(signedMsg).toContain('Chain ID:');
    expect(signedMsg).toContain('Nonce: abc123');
    expect(signedMsg).toContain('Issued At:');
    expect(signedMsg).toContain('Expiration Time:');

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('user');
    });
  });
});
