import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import Login from '@/pages/Login';

const mockLogin = vi.fn();
const mockNavigate = vi.fn();

// Mock useAuth
vi.mock('@/hooks/authContext', () => ({
  useAuth: () => ({
    user: null,
    loading: false,
    login: mockLogin,
    logout: vi.fn(),
  }),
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
  });

  it('renders the login page', () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getByText(/ecochain/i)).toBeInTheDocument();
  });

  it('shows MetaMask connect button', () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getByText(/connect/i)).toBeInTheDocument();
  });

  it('has EcoChain branding', () => {
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    expect(screen.getByText(/eco/i)).toBeInTheDocument();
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
      expect(mockNavigate).toHaveBeenCalledWith('/');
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
