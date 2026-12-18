import React, { useCallback, useEffect, useRef, useState } from 'react';
import API_URL from "../utils/config.js";
import axios from 'axios';
import { connectWallet, signMessage } from '../utils/web3Service';
import { AuthContext } from './authContext';

// The session lives in an httpOnly cookie set by the backend. JavaScript
// never reads it; we only need withCredentials so the browser sends the
// cookie on cross-origin requests to the API.
axios.defaults.withCredentials = true;

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const loginInFlightRef = useRef(null);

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
      try {
        // 1. Connect Wallet
        const wallet = await connectWallet();
        if (!wallet) {
          throw new Error("No wallet connected. Please ensure MetaMask is installed and unlocked.");
        }

        // Normalise address to lowercase — must match backend storage
        const address = wallet.address.toLowerCase();

        // 2. Get Nonce from Backend
        const { data: { nonce } } = await axios.get(
          `${API_URL}/api/auth/nonce?address=${address}`
        );

        // 3. Sign the SIWE message — ethers.js signMessage() applies the EIP-191 prefix
        const message = buildSiweMessage(address, nonce);
        const signature = await signMessage(message);

        // 4. Verify on Backend — the session JWT comes back as an httpOnly cookie,
        // never in the response body and never in localStorage.
        const { data } = await axios.post(`${API_URL}/api/auth/verify`, {
          address,
          signature,
          message,
        });
        setUser(data.user || null);
        return data.user;
      } catch (error) {
        console.error("Login failed", error.message);
        throw error;
      } finally {
        loginInFlightRef.current = null;
      }
    })();

    loginInFlightRef.current = pendingLogin;
    return pendingLogin;
  }, []);

  const logout = useCallback(async () => {
    try {
      await axios.post(`${API_URL}/api/auth/logout`);
    } catch {
      // Best effort: clear local state even if the backend is unreachable.
    }
    setUser(null);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const { data } = await axios.get(`${API_URL}/api/auth/me`);
      setUser(data || null);
    } catch {
      setUser(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  return (
    <AuthContext.Provider value={{ user, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
