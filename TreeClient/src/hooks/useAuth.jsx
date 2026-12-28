import React, { useCallback, useEffect, useRef, useState } from 'react';
import API_URL from "../utils/config.js";
import axios from 'axios';
import { connectWallet, signMessage, getSelectedAccount, onAccountsChanged } from '../utils/web3Service';
import { AuthContext } from './authContext';

// The session lives in an httpOnly cookie set by the backend. JavaScript
// never reads it; we only need withCredentials so the browser sends the
// cookie on cross-origin requests to the API.
axios.defaults.withCredentials = true;

const AUTH_CHECK_TIMEOUT_MS = 8000;

const isTimeoutError = (error) =>
  error?.code === 'ECONNABORTED' || /timeout/i.test(error?.message || '');

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null); // null | 'timeout' | 'unauthorized' | 'unavailable'
  const loginInFlightRef = useRef(null);
  const loginActiveRef = useRef(false);
  const authRequestIdRef = useRef(0);

  useEffect(() => {
    axios.defaults.withCredentials = true;
  }, []);

  // Builds an EIP-4361 (SIWE) message matching the backend's expected shape:
  // domain, URI, chain ID, nonce, issued-at and expiration-time.
  const buildSiweMessage = (address, nonce) => {
    const domain = import.meta.env.VITE_SIWE_DOMAIN || window.location.hostname;
    const uri = window.location.origin.replace(/\/+$/, "");
    const chainId = import.meta.env.VITE_CHAIN_ID || '11155111';
    // Allow a small amount of client/server clock skew at issuance.
    const issuedAt = new Date(Date.now() - 30_000);
    const expiration = new Date(issuedAt.getTime() + 5 * 60 * 1000);
    return [
      `${domain} wants you to sign in with your Ethereum account:`,
      address,
      "",
      `URI: ${uri}`,
      "Version: 1",
      `Chain ID: ${chainId}`,
      `Nonce: ${nonce}`,
      `Issued At: ${issuedAt.toISOString()}`,
      `Expiration Time: ${expiration.toISOString()}`,
    ].join("\n");
  };

  const login = useCallback(async () => {
    if (loginInFlightRef.current) {
      return loginInFlightRef.current;
    }

    const pendingLogin = (async () => {
      // Mark login active and invalidate any in-flight session check so a slow/timeout
      // /api/auth/me response cannot overwrite the active MetaMask auth attempt.
      loginActiveRef.current = true;
      authRequestIdRef.current += 1;
      setAuthError(null);
      setLoading(false);

      let expectedAddress = null;
      let accountChanged = false;
      const unsubscribe = onAccountsChanged((accounts) => {
        const next = accounts?.[0]?.toLowerCase() || null;
        if (expectedAddress && next !== expectedAddress) {
          accountChanged = true;
        }
      });
      try {
        // 1. Connect Wallet
        const wallet = await connectWallet();
        if (!wallet) {
          throw new Error("No wallet connected. Please ensure MetaMask is installed and unlocked.");
        }

        // Normalise address to lowercase — must match backend storage
        expectedAddress = wallet.address.toLowerCase();

        // Abort if account changed during connection/permission flow.
        const current = await getSelectedAccount();
        if (accountChanged || (current && current !== expectedAddress)) {
          throw new Error("Wallet account changed during login. Please reconnect with the intended account.");
        }

        // 2. Get Nonce from Backend
        const { data: { nonce } } = await axios.get(
          `${API_URL}/api/auth/nonce?address=${expectedAddress}`
        );

        if (accountChanged) {
          throw new Error("Wallet account changed during login. Please reconnect with the intended account.");
        }

        // 3. Sign the SIWE message — ethers.js signMessage() applies the EIP-191 prefix
        const message = buildSiweMessage(expectedAddress, nonce);
        const selectedBeforeSign = await getSelectedAccount();
        if (accountChanged || (selectedBeforeSign && selectedBeforeSign !== expectedAddress)) {
          throw new Error("Wallet account changed before signing. Please reconnect with the intended account.");
        }
        const signature = await signMessage(message, expectedAddress);
        if (accountChanged) {
          throw new Error("Wallet account changed during login. Please reconnect with the intended account.");
        }

        // 4. Verify on Backend — the session JWT comes back as an httpOnly cookie,
        // never in the response body and never in localStorage.
        const { data } = await axios.post(`${API_URL}/api/auth/verify`, {
          address: expectedAddress,
          signature,
          message,
        });
        // Invalidate any in-flight initial auth check so it cannot override this login.
        authRequestIdRef.current += 1;
        setUser(data.user || null);
        setAuthError(null);
        setLoading(false);
        return data.user;
      } catch (error) {
        console.error("Login failed", error.message);
        throw error;
      } finally {
        unsubscribe?.();
        loginActiveRef.current = false;
        loginInFlightRef.current = null;
      }
    })();

    loginInFlightRef.current = pendingLogin;
    return pendingLogin;
  }, []);

  const logout = useCallback(async () => {
    // Invalidate any in-flight initial auth check so it cannot override logout.
    authRequestIdRef.current += 1;
    try {
      await axios.post(`${API_URL}/api/auth/logout`);
    } catch {
      // Best effort: clear local state even if the backend is unreachable.
    }
    setUser(null);
    setAuthError(null);
    setLoading(false);
  }, []);

  const checkAuth = useCallback(async () => {
    // Avoid background session checks during an active MetaMask/login attempt.
    if (loginActiveRef.current) return;
    const requestId = ++authRequestIdRef.current;
    try {
      const { data } = await axios.get(`${API_URL}/api/auth/me`, {
        timeout: AUTH_CHECK_TIMEOUT_MS,
      });
      // Ignore stale response if a newer auth transition happened.
      if (requestId !== authRequestIdRef.current || loginActiveRef.current) return;
      setUser(data || null);
      setAuthError(null);
    } catch (error) {
      if (requestId !== authRequestIdRef.current || loginActiveRef.current) return;
      // Keep user null on any failure (401, timeout, network, 5xx).
      // This never grants protected access and allows public pages to render.
      setUser(null);
      if (isTimeoutError(error)) {
        setAuthError('timeout');
        console.warn('Auth check timed out; session status unknown.');
      } else if (error?.response?.status === 401) {
        setAuthError('unauthorized');
      } else {
        setAuthError('unavailable');
        console.warn('Auth check failed; treating as unauthenticated.');
      }
    } finally {
      if (requestId === authRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <AuthContext.Provider value={{ user, login, logout, loading, authError }}>
      {children}
    </AuthContext.Provider>
  );
};
