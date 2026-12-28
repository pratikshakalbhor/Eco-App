import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import Login from '@/pages/Login';

const mockLogin = vi.fn();
const mockNavigate = vi.fn();
let mockAuthState;

vi.mock('@/hooks/authContext', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('react-router-dom', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

describe('Login Page', () => {
  beforeEach(() => {
    mockLogin.mockReset();
    mockNavigate.mockReset();
    mockAuthState = {
      user: null,
      loading: false,
      authError: null,
      login: mockLogin,
      logout: vi.fn(),
    };
  });

  it('renders the login page', () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getAllByText(/ecochain/i).length).toBeGreaterThan(0);
  });

  it('shows MetaMask connect button', () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getByText(/connect metamask/i)).toBeInTheDocument();
  });

  it('renders login form immediately even while auth check is loading', () => {
    mockAuthState.loading = true;
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getByRole('button', { name: /connect metamask/i })).toBeInTheDocument();
    expect(screen.queryByText(/loading ecochain/i)).not.toBeInTheDocument();
  });

  it('redirects authenticated users to dashboard after session verification', async () => {
    mockAuthState.user = { id: '1', role: 'user' };
    mockAuthState.loading = false;

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/dashboard', { replace: true });
    });
  });

  it('shows a session-timeout message when backend session check times out', () => {
    mockAuthState.loading = false;
    mockAuthState.user = null;
    mockAuthState.authError = 'timeout';

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    expect(screen.getByText(/session check timed out/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect metamask/i })).toBeInTheDocument();
  });

  it('shows clear connection error when backend is unavailable', () => {
    mockAuthState.loading = false;
    mockAuthState.user = null;
    mockAuthState.authError = 'unavailable';

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    expect(screen.getByText(/backend server is unavailable/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect metamask/i })).toBeInTheDocument();
  });

  it('hides session-check alert while MetaMask connection is in progress', async () => {
    mockAuthState.loading = false;
    mockAuthState.user = null;
    mockAuthState.authError = 'timeout';
    let resolveLogin;
    mockLogin.mockImplementation(() => new Promise((resolve) => { resolveLogin = resolve; }));

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    expect(screen.getByText(/session check timed out/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /connect metamask/i }));

    await waitFor(() => {
      expect(screen.queryByText(/session check timed out/i)).not.toBeInTheDocument();
      expect(screen.getByRole('button')).toBeDisabled();
    });

    resolveLogin();
  });


  it('invokes login once even on rapid double-click under StrictMode', async () => {
    let resolveLogin;
    mockLogin.mockImplementation(
      () => new Promise((resolve) => {
        resolveLogin = resolve;
      })
    );

    render(
      <React.StrictMode>
        <MemoryRouter>
          <Login />
        </MemoryRouter>
      </React.StrictMode>
    );

    const button = screen.getByRole('button', { name: /connect metamask/i });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(mockLogin).toHaveBeenCalledTimes(1);

    resolveLogin({ id: '1', role: 'user' });
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('/dashboard');
    });
  });

  it.each([
    ['domain_mismatch', /domain does not match/i],
    ['chain_id_mismatch', /wrong blockchain network/i],
    ['uri_mismatch', /api url does not match/i],
    ['message_expired', /request expired/i],
    ['nonce_invalid_or_expired', /challenge expired or was already used/i],
    ['signature_invalid', /signature could not be verified/i],
    ['address_mismatch', /address mismatch/i],
  ])('displays a readable error message for %s', async (code, expectedPattern) => {
    mockLogin.mockRejectedValueOnce({
      response: {
        status: 401,
        data: { code, error: 'backend message' },
      },
    });

    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /connect metamask/i }));

    await waitFor(() => {
      expect(screen.getByText(expectedPattern)).toBeInTheDocument();
    });
  });
});
