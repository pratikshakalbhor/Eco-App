import React, { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ShieldCheck, Wallet, Loader2, ArrowRight, TreePine } from "lucide-react";
import { useAuth } from "../hooks/authContext";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";

const AUTH_ERROR_MESSAGES = {
  domain_mismatch: "Sign-in domain does not match server configuration. Check VITE_SIWE_DOMAIN / SIWE_DOMAIN.",
  chain_id_mismatch: "Wrong blockchain network selected for sign-in. Switch to the configured network and try again.",
  uri_mismatch: "Sign-in API URL does not match server configuration. Check VITE_API_URL / SIWE_URI.",
  message_expired: "Sign-in request expired. Please connect again and sign within 5 minutes.",
  nonce_invalid_or_expired: "Sign-in challenge expired or was already used. Please try connecting again.",
  signature_invalid: "Wallet signature could not be verified. Please try signing again.",
  address_mismatch: "Wallet address mismatch. Keep the same MetaMask account active while signing in.",
  message_invalid: "Sign-in message format was rejected by the server.",
};

function getLoginErrorMessage(err) {
  if (err.message?.includes("MetaMask is not detected") || err.message?.includes("No wallet connected")) {
    return err.message;
  }
  if (err.code === "ERR_NETWORK" || !err.response) {
    return "Backend server is unreachable. Please ensure the API is running at " + import.meta.env.VITE_API_URL;
  }
  const code = err.response?.data?.code;
  if (code && AUTH_ERROR_MESSAGES[code]) {
    return AUTH_ERROR_MESSAGES[code];
  }
  return err.response?.data?.error || err.message || "Failed to connect wallet. Ensure MetaMask is installed and unlocked.";
}

export default function Login() {
  const { login, user, loading, authError } = useAuth();
  const navigate = useNavigate();
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState("");
  const connectingRef = useRef(false);

  useEffect(() => {
    // After session verification completes, send authenticated users to dashboard.
    if (!loading && user) {
      navigate("/dashboard", { replace: true });
    }
  }, [loading, user, navigate]);

  const handleConnect = async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setIsConnecting(true);
    setError("");
    try {
      await login();
      navigate("/dashboard");
    } catch (err) {
      console.error("Login Error:", err.response?.data?.code || err.message);
      setError(getLoginErrorMessage(err));
    } finally {
      connectingRef.current = false;
      setIsConnecting(false);
    }
  };

  const backendUnavailable = !loading && !user && (authError === 'timeout' || authError === 'unavailable');

  return (
    <div className="min-h-screen flex items-center justify-center px-4 bg-eco-deep text-white overflow-hidden relative">
      {/* Background Gradients */}
      <div className="absolute top-0 left-0 w-full h-full">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-eco-deep-hover/50 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-eco-lime/10 blur-[120px] rounded-full" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-md p-8 bg-eco-bg text-eco-ink border border-eco-border rounded-[2.5rem] shadow-2xl"
      >
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-eco-deep rounded-3xl mb-6 ring-2 ring-eco-lime/60 shadow-lg">
            <TreePine className="w-10 h-10 text-eco-lime" />
          </div>
          <h1 className="text-4xl font-bold tracking-tight text-eco-deep mb-3">EcoChain</h1>
          <p className="text-eco-muted text-lg">Tree Plantation & Carbon Credit Accountability</p>
        </div>

        <div className="space-y-4">
          <Button
            onClick={handleConnect}
            disabled={isConnecting}
            className="w-full h-16 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep font-bold text-lg rounded-2xl transition-all flex items-center justify-center gap-3 active:scale-[0.98]"
          >
            {isConnecting ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : (
              <>
                <Wallet className="w-6 h-6" />
                Connect MetaMask
              </>
            )}
          </Button>

          {backendUnavailable && !error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-4 bg-amber-50 border border-amber-300/60 rounded-xl text-amber-800 text-sm text-center"
            >
              Backend server is unavailable right now. You can still try connecting, or retry in a moment.
            </motion.div>
          )}

          {error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-4 bg-red-50 border border-eco-danger/40 rounded-xl text-eco-danger-text text-sm text-center"
            >
              {error}
            </motion.div>
          )}

          <div className="pt-6 flex items-center justify-center gap-6 text-eco-muted">
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold">
              <ShieldCheck className="w-4 h-4 text-eco-link" /> Secure
            </div>
            <div className="h-4 w-[1px] bg-eco-border" />
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold">
              <ArrowRight className="w-4 h-4 text-eco-link" /> Web3 Native
            </div>
          </div>
        </div>

        <p className="mt-10 text-center text-sm text-eco-muted">
          New to Web3? <a href="https://metamask.io" target="_blank" className="text-eco-link font-semibold hover:underline">Get MetaMask</a>
        </p>
      </motion.div>
    </div>
  );
}
