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
});
