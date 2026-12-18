import React, { useRef, useState } from "react";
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
  const { login } = useAuth();
  const navigate = useNavigate();
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState("");
  const connectingRef = useRef(false);

  const handleConnect = async () => {
    if (connectingRef.current) return;
    connectingRef.current = true;
    setIsConnecting(true);
    setError("");
    try {
      await login();
      navigate("/");
    } catch (err) {
      console.error("Login Error:", err.response?.data?.code || err.message);
      setError(getLoginErrorMessage(err));
    } finally {
      connectingRef.current = false;
      setIsConnecting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a] text-white overflow-hidden relative">
      {/* Background Gradients */}
      <div className="absolute top-0 left-0 w-full h-full">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-emerald-900/20 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-green-900/20 blur-[120px] rounded-full" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-md p-8 bg-white/5 border border-white/10 backdrop-blur-xl rounded-[2.5rem] shadow-2xl"
      >
        <div className="text-center mb-10">
          <div className="inline-flex items-center justify-center w-20 h-20 bg-emerald-500/10 rounded-3xl mb-6 border border-emerald-500/20">
            <TreePine className="w-10 h-10 text-emerald-400" />
          </div>
          <h1 className="text-4xl font-bold tracking-tight mb-3">EcoChain</h1>
          <p className="text-gray-400 text-lg">Tree Plantation & Carbon Credit Accountability</p>
        </div>

        <div className="space-y-4">
          <Button
            onClick={handleConnect}
            disabled={isConnecting}
            className="w-full h-16 bg-emerald-500 hover:bg-emerald-600 text-black font-bold text-lg rounded-2xl transition-all flex items-center justify-center gap-3 active:scale-[0.98]"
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

          {error && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm text-center"
            >
              {error}
            </motion.div>
          )}

          <div className="pt-6 flex items-center justify-center gap-6 text-gray-500">
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold">
              <ShieldCheck className="w-4 h-4" /> Secure
            </div>
            <div className="h-4 w-[1px] bg-white/10" />
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest font-semibold">
              <ArrowRight className="w-4 h-4" /> Web3 Native
            </div>
          </div>
        </div>

        <p className="mt-10 text-center text-sm text-gray-500">
          New to Web3? <a href="https://metamask.io" target="_blank" className="text-emerald-400 hover:underline">Get MetaMask</a>
        </p>
      </motion.div>
    </div>
  );
}
