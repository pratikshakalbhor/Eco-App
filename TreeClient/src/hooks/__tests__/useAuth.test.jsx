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
  getSelectedAccount: vi.fn().mockResolvedValue('0xtest123'),
  onAccountsChanged: vi.fn(() => () => {}),
}));

function TestComponent() {
  const auth = useAuth();
  return (
    <div>
      <span data-testid="loading">{auth.loading ? 'loading' : 'done'}</span>
      <span data-testid="user">{auth.user ? auth.user.role : 'null'}</span>
      <button data-testid="login" onClick={() => auth.login().catch(() => {})}>Login</button>
      <button data-testid="logout" onClick={() => auth.logout()}>Logout</button>
    </div>
  );
}

function ProtectedLike() {
  const { user, loading } = useAuth();
  if (loading) return <div data-testid="protected-state">loading</div>;
  if (!user) return <div data-testid="protected-state">blocked</div>;
  return <div data-testid="protected-state">allowed</div>;
}

describe('useAuth Hook', () => {
  beforeEach(async () => {
    vi.resetAllMocks();
    const { connectWallet, signMessage, getSelectedAccount, onAccountsChanged } = await import('@/utils/web3Service');
    connectWallet.mockResolvedValue({ address: '0xtest123' });
    signMessage.mockResolvedValue('0xsignature123');
    getSelectedAccount.mockResolvedValue('0xtest123');
    onAccountsChanged.mockImplementation(() => () => {});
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
    const expectedOrigin = window.location.origin.replace(/\/+$/, '');
    expect(signedMsg).toContain('wants you to sign in with your Ethereum account:');
    expect(signedMsg).toContain(`URI: ${expectedOrigin}\n`);
    expect(signedMsg).not.toContain(`URI: ${expectedOrigin}/`);
    expect(signedMsg).toContain('Chain ID:');
    expect(signedMsg).toContain('Nonce: abc123');
    expect(signedMsg).toContain('Issued At:');
    expect(signedMsg).toContain('Expiration Time:');

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('user');
    });
  });

  it('sends only one nonce request on click under StrictMode and when login is triggered concurrently', async () => {
    const axios = (await import('axios')).default;
    const { connectWallet, getSelectedAccount } = await import('@/utils/web3Service');

    let resolveWallet;
    connectWallet.mockImplementation(
      () => new Promise((resolve) => {
        resolveWallet = () => resolve({ address: '0xAbCd123456789012345678901234567890123456' });
      })
    );
    getSelectedAccount.mockResolvedValue('0xabcd123456789012345678901234567890123456');

    axios.get.mockImplementation((url) => {
      if (url.includes('/api/auth/me')) {
        return Promise.reject(new Error('not signed in'));
      }
      if (url.includes('/api/auth/nonce')) {
        return Promise.resolve({ data: { nonce: 'nonce-once' } });
      }
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
    axios.post.mockResolvedValue({
      data: { user: { id: '1', role: 'user', wallet_address: '0xabcd123456789012345678901234567890123456' } },
    });

    render(
      <React.StrictMode>
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      </React.StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
    });

    const nonceCallsBeforeClick = axios.get.mock.calls.filter(([url]) =>
      url.includes('/api/auth/nonce')
    );
    expect(nonceCallsBeforeClick).toHaveLength(0);

    // Two concurrent clicks before connectWallet resolves must coalesce into one nonce request.
    screen.getByTestId('login').click();
    screen.getByTestId('login').click();

    await waitFor(() => {
      expect(connectWallet).toHaveBeenCalledTimes(1);
    });
    resolveWallet();

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('user');
    });

    const nonceCalls = axios.get.mock.calls.filter(([url]) =>
      url.includes('/api/auth/nonce')
    );
    const verifyCalls = axios.post.mock.calls.filter(([url]) =>
      url.includes('/api/auth/verify')
    );
    expect(nonceCalls).toHaveLength(1);
    expect(verifyCalls).toHaveLength(1);
  });

  it('authenticates when /api/auth/me succeeds and uses an 8s timeout', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockResolvedValue({ data: { id: 'u1', role: 'user', wallet_address: '0xtest' } });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
      expect(screen.getByTestId('user')).toHaveTextContent('user');
    });

    expect(axios.get).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/auth\/me$/),
      expect.objectContaining({ timeout: 8000 })
    );
  });

  it('treats HTTP 401 as unauthenticated and clears loading', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue({ response: { status: 401 }, message: 'Unauthorized' });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
  });

  it('clears loading on backend timeout and does not authenticate', async () => {
    const axios = (await import('axios')).default;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    axios.get.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 8000ms exceeded' });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('clears loading on network failure and does not authenticate', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue(new Error('Network Error'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
  });

  it('keeps protected routes blocked when auth check cannot be verified', async () => {
    const axios = (await import('axios')).default;
    axios.get.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 8000ms exceeded' });

    render(
      <AuthProvider>
        <ProtectedLike />
      </AuthProvider>
    );

    // While checking, protected content must not be allowed.
    expect(screen.getByTestId('protected-state')).toHaveTextContent('loading');

    await waitFor(() => {
      expect(screen.getByTestId('protected-state')).toHaveTextContent('blocked');
    });
  });

  it('ignores stale auth-check success that resolves after logout', async () => {
    const axios = (await import('axios')).default;
    let resolveMe;
    axios.get.mockImplementation((url) => {
      if (url.includes('/api/auth/me')) {
        return new Promise((resolve) => { resolveMe = resolve; });
      }
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
    axios.post.mockResolvedValue({});

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Still loading (auth check pending)
    expect(screen.getByTestId('loading')).toHaveTextContent('loading');

    // Logout while check is in flight.
    screen.getByTestId('logout').click();
    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('null');
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
    });

    // Stale /me response arrives late; must not re-authenticate.
    resolveMe({ data: { id: 'stale', role: 'admin', wallet_address: '0xstale' } });
    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('null');
    });
  });

  it('aborts login when selected account differs before signing', async () => {
    const axios = (await import('axios')).default;
    const { getSelectedAccount, signMessage } = await import('@/utils/web3Service');

    axios.get.mockImplementation((url) => {
      if (url.includes('/api/auth/me')) return Promise.reject({ response: { status: 401 } });
      if (url.includes('/api/auth/nonce')) return Promise.resolve({ data: { nonce: 'nonce-1' } });
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
    // Account switches after connect/nonce, before sign.
    getSelectedAccount.mockResolvedValue('0xdifferentaccount');

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('done'));
    screen.getByTestId('login').click();

    await waitFor(() => {
      expect(signMessage).not.toHaveBeenCalled();
    });
    const verifyCalls = axios.post.mock.calls.filter(([url]) => url.includes('/api/auth/verify'));
    expect(verifyCalls).toHaveLength(0);
    expect(screen.getByTestId('user')).toHaveTextContent('null');
  });

  it('passes the connected address to signMessage to prevent account mismatch', async () => {
    const axios = (await import('axios')).default;
    const { connectWallet, signMessage, getSelectedAccount } = await import('@/utils/web3Service');
    const expected = '0xabcd123456789012345678901234567890123456';
    connectWallet.mockResolvedValue({ address: '0xAbCd123456789012345678901234567890123456' });
    getSelectedAccount.mockResolvedValue(expected);

    axios.get.mockImplementation((url) => {
      if (url.includes('/api/auth/me')) return Promise.reject({ response: { status: 401 } });
      if (url.includes('/api/auth/nonce')) return Promise.resolve({ data: { nonce: 'nonce-2' } });
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
    axios.post.mockResolvedValue({
      data: { user: { id: '1', role: 'user', wallet_address: expected } },
    });

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('done'));
    screen.getByTestId('login').click();

    await waitFor(() => {
      expect(signMessage).toHaveBeenCalled();
    });
    const [, signedAddress] = signMessage.mock.calls[0];
    expect(signedAddress).toBe(expected);
  });

  it('does not let a session-timeout auth check overwrite an active login', async () => {
    const axios = (await import('axios')).default;
    const { connectWallet, signMessage, getSelectedAccount } = await import('@/utils/web3Service');

    function AuthState() {
      const auth = useAuth();
      return (
        <div>
          <span data-testid="loading">{auth.loading ? 'loading' : 'done'}</span>
          <span data-testid="user">{auth.user ? auth.user.role : 'null'}</span>
          <span data-testid="authError">{auth.authError || 'none'}</span>
          <button data-testid="login" onClick={() => auth.login().catch(() => {})}>Login</button>
        </div>
      );
    }

    let rejectMe;
    const mePromise = new Promise((_, reject) => { rejectMe = reject; });
    connectWallet.mockResolvedValue({ address: '0xAbCd123456789012345678901234567890123456' });
    getSelectedAccount.mockResolvedValue('0xabcd123456789012345678901234567890123456');
    signMessage.mockResolvedValue('0xsig');

    axios.get.mockImplementation((url) => {
      if (url.includes('/api/auth/me')) return mePromise;
      if (url.includes('/api/auth/nonce')) return Promise.resolve({ data: { nonce: 'nonce-login' } });
      return Promise.reject(new Error(`unexpected url: ${url}`));
    });
    axios.post.mockResolvedValue({
      data: { user: { id: '1', role: 'user', wallet_address: '0xabcd123456789012345678901234567890123456' } },
    });

    render(
      <AuthProvider>
        <AuthState />
      </AuthProvider>
    );

    // Initial session check is still pending.
    expect(screen.getByTestId('loading')).toHaveTextContent('loading');

    // Start login while /me is pending.
    screen.getByTestId('login').click();

    await waitFor(() => {
      expect(connectWallet).toHaveBeenCalled();
      expect(screen.getByTestId('authError')).toHaveTextContent('none');
    });

    // Stale session check times out during active login; must not surface backend-unavailable state.
    rejectMe({ code: 'ECONNABORTED', message: 'timeout of 8000ms exceeded' });

    await waitFor(() => {
      expect(screen.getByTestId('user')).toHaveTextContent('user');
      expect(screen.getByTestId('loading')).toHaveTextContent('done');
      expect(screen.getByTestId('authError')).toHaveTextContent('none');
    });
  });
});
