import React, { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { ShieldCheck, Wallet, Loader2, ArrowRight, Leaf, ExternalLink } from "lucide-react";
import { useAuth } from "../hooks/authContext";
import { Link, useNavigate } from "react-router-dom";
// Native button used for the primary CTA to keep styling precise.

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
  const code = err?.code;
  const nestedCode = err?.info?.error?.code ?? err?.error?.code;
  if (code === 4001 || nestedCode === 4001 || code === 'ACTION_REJECTED') {
    return "Signature request was cancelled. No changes were made.";
  }
  if (err.message?.includes("MetaMask is not detected") || err.message?.includes("No wallet connected")) {
    return err.message;
  }
  if (err.code === "ERR_NETWORK" || !err.response) {
    return "Backend server is unreachable. Please ensure the API is running at " + import.meta.env.VITE_API_URL;
  }
  const apiCode = err.response?.data?.code;
  if (apiCode && AUTH_ERROR_MESSAGES[apiCode]) {
    return AUTH_ERROR_MESSAGES[apiCode];
  }
  return err.response?.data?.error || err.message || "Failed to connect wallet. Ensure MetaMask is installed and unlocked.";
}

export default function Login() {
  const { login, user, loading, authError } = useAuth();
  const navigate = useNavigate();
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState("");
  const [retryAfter, setRetryAfter] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const connectingRef = useRef(false);
  const videoRef = useRef(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    // After session verification completes, send authenticated users to dashboard.
    if (!loading && user) {
      navigate("/dashboard", { replace: true });
    }
  }, [loading, user, navigate]);

  useEffect(() => {
    // Respect reduced motion: show poster/static frame instead of autoplay video.
    if (reduceMotion && videoRef.current) {
      videoRef.current.pause();
    }
  }, [reduceMotion]);

  useEffect(() => {
    if (retryAfter <= 0) return;
    const t = setTimeout(() => setRetryAfter((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearTimeout(t);
  }, [retryAfter]);

  const handleConnect = async () => {
    if (connectingRef.current || retryAfter > 0) return;
    connectingRef.current = true;
    setIsConnecting(true);
    setError("");
    try {
      await login();
      navigate("/dashboard");
    } catch (err) {
      console.error("Login Error:", err.response?.data?.code || err.message);
      if (err?.response?.status === 429) {
        const retryHeader = Number(err.response?.headers?.['retry-after']);
        const seconds = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.ceil(retryHeader) : 30;
        setRetryAfter(seconds);
        setError(`Too many requests. Please wait ${seconds}s before trying again.`);
      } else {
        setError(getLoginErrorMessage(err));
      }
    } finally {
      connectingRef.current = false;
      setIsConnecting(false);
    }
  };

  const backendUnavailable = !isConnecting && !loading && !user && (authError === 'timeout' || authError === 'unavailable');
  const backendUnavailableMessage =
    authError === 'timeout'
      ? "Session check timed out. You can still connect your wallet to sign in."
      : "Backend server is unavailable right now. You can still try connecting, or retry in a moment.";

  return (
    <div className="min-h-screen bg-[#F4F8F2] text-[#092F21] lg:grid lg:grid-cols-[58%_42%]">
      {/* Left: cinematic visual */}
      <section className="relative min-h-[42vh] overflow-hidden bg-[#003D29] lg:min-h-screen">
        {!videoFailed && (
          <video
            ref={videoRef}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${videoReady ? 'opacity-100' : 'opacity-0'}`}
            muted
            autoPlay={!reduceMotion}
            playsInline
            preload="metadata"
            poster="/media/ecochain-login-poster.png"
            onLoadedData={() => setVideoReady(true)}
            onError={() => setVideoFailed(true)}
            aria-hidden="true"
          >
            <source src="/media/ecochain-login.mp4" type="video/mp4" />
          </video>
        )}

        {/* Fallback / poster base */}
        <div className={`absolute inset-0 bg-[radial-gradient(ellipse_at_bottom,_#176B46_0%,_#003D29_55%,_#001f14_100%)] ${videoReady && !videoFailed ? 'opacity-0' : 'opacity-100'} transition-opacity duration-700`} aria-hidden="true">
          <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'linear-gradient(rgba(150,246,92,0.18) 1px, transparent 1px), linear-gradient(90deg, rgba(150,246,92,0.18) 1px, transparent 1px)', backgroundSize: '56px 56px' }} />
          <div className="absolute bottom-0 left-0 right-0 h-2/3 bg-[linear-gradient(to_top,rgba(0,20,12,0.55),transparent)]" />
        </div>

        {/* Overlay for readability */}
        <div className="absolute inset-0 bg-gradient-to-r from-[#003D29]/70 via-[#003D29]/35 to-[#003D29]/20" aria-hidden="true" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#001a10]/80 via-[#003D29]/10 to-[#003D29]/30" aria-hidden="true" />

        {/* Subtle technical grid */}
        <div className="pointer-events-none absolute inset-0 opacity-[0.12]" aria-hidden="true"
          style={{ backgroundImage: 'linear-gradient(rgba(220,233,223,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(220,233,223,0.35) 1px, transparent 1px)', backgroundSize: '88px 88px' }} />
        <div className="pointer-events-none absolute right-8 top-8 hidden text-[10px] font-semibold uppercase tracking-[0.28em] text-[#DCE9DF]/60 lg:block" aria-hidden="true">
          11.0150° N / 76.9663° E
        </div>

        <div className="relative z-10 flex h-full min-h-[42vh] flex-col justify-between p-6 sm:p-8 lg:min-h-screen lg:p-12">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#96F65C]/15 ring-1 ring-[#96F65C]/40 backdrop-blur-sm">
              <Leaf className="h-5 w-5 text-[#96F65C]" />
            </div>
            <div>
              <p className="text-base font-semibold tracking-tight text-[#F4F8F2]">EcoChain</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-[#96F65C]/90">Climate verification</p>
            </div>
          </div>

          <div className="max-w-xl pb-2 lg:pb-8">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#DCE9DF]/20 bg-[#003D29]/30 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#DCE9DF]/85 backdrop-blur-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-[#96F65C]" />
              Verifiable reforestation
            </p>
            <h2 className="text-3xl font-semibold leading-[1.08] tracking-tight text-[#F4F8F2] sm:text-4xl lg:text-5xl">
              Every tree has a story.
              <span className="mt-1 block text-[#96F65C]">Make it verifiable.</span>
            </h2>
            <p className="mt-5 max-w-md text-sm leading-7 text-[#DCE9DF]/82 sm:text-base">
              Plant. Verify. Track. Restore.
            </p>
            <div className="mt-8 hidden items-center gap-6 text-[11px] font-medium uppercase tracking-[0.18em] text-[#DCE9DF]/60 sm:flex">
              <span>Field record</span>
              <span className="h-px w-8 bg-[#DCE9DF]/25" />
              <span>On-chain proof</span>
              <span className="h-px w-8 bg-[#DCE9DF]/25" />
              <span>Restoration</span>
            </div>
          </div>
        </div>
      </section>

      {/* Right: auth workspace */}
      <section className="flex min-h-[58vh] flex-col justify-center bg-[#F4F8F2] px-6 py-10 sm:px-10 lg:min-h-screen lg:px-16 xl:px-20">
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="mx-auto w-full max-w-md"
        >
          <p className="mb-6 text-[11px] font-semibold uppercase tracking-[0.24em] text-[#176B46]">
            Secure workspace access
          </p>
          <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-[#092F21] sm:text-5xl">
            Grow with purpose.
          </h1>
          <p className="mt-5 max-w-sm text-base leading-7 text-[#526B5D]">
            Connect your wallet to access your environmental workspace.
          </p>

          <div className="mt-10 space-y-5">
            <button
              type="button"
              onClick={handleConnect}
              disabled={isConnecting || retryAfter > 0}
              className="group flex h-14 w-full items-center justify-center gap-3 rounded-2xl bg-[#96F65C] px-6 text-base font-semibold text-[#003D29] shadow-[0_1px_2px_rgba(0,61,41,0.06)] transition-colors duration-200 hover:bg-[#8eea57] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B46] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F4F8F2] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isConnecting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  <Wallet className="h-5 w-5" />
                  Connect MetaMask
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </>
              )}
            </button>

            <div className="flex items-center justify-between gap-4 text-xs text-[#526B5D]">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-[#176B46] opacity-30" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#176B46]" />
                </span>
                <span className="font-medium">Ethereum Sepolia</span>
              </div>
              <span className="font-mono text-[11px] tracking-wide text-[#526B5D]/80">Chain ID 11155111</span>
            </div>

            {backendUnavailable && !error && retryAfter <= 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="rounded-2xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800"
                role="status"
              >
                {backendUnavailableMessage}
              </motion.div>
            )}

            {retryAfter > 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="rounded-2xl border border-[#C3D6C8] bg-[#F4F8F2] px-4 py-3 text-sm leading-6 text-[#526B5D]"
                role="status"
              >
                Too many attempts. Please wait {retryAfter}s before trying again.
              </motion.div>
            )}

            {error && retryAfter <= 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="rounded-2xl border border-eco-danger/40 bg-red-50 px-4 py-3 text-sm leading-6 text-eco-danger-text"
                role="alert"
              >
                {error}
              </motion.div>
            )}
          </div>

          <div className="mt-10 rounded-2xl border border-[#C3D6C8] bg-[#F4F8F2] p-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#526B5D]">Authentication</p>
            <ul className="mt-4 space-y-3 text-sm text-[#092F21]">
              <li className="flex items-start gap-3">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#176B46]" />
                <span><span className="font-medium">Sign-In with Ethereum</span> <span className="text-[#526B5D]">(EIP-4361)</span></span>
              </li>
              <li className="flex items-start gap-3">
                <Wallet className="mt-0.5 h-4 w-4 shrink-0 text-[#176B46]" />
                <span><span className="font-medium">Wallet-based authentication</span> <span className="text-[#526B5D]">— no password</span></span>
              </li>
              <li className="flex items-start gap-3">
                <Leaf className="mt-0.5 h-4 w-4 shrink-0 text-[#176B46]" />
                <span><span className="font-medium">No gas fees</span> <span className="text-[#526B5D]">for signing in</span></span>
              </li>
            </ul>
          </div>

          <div className="mt-10 flex items-center justify-between gap-4 border-t border-[#C3D6C8] pt-6 text-sm">
            <Link to="/about" className="inline-flex items-center gap-2 font-medium text-[#176B46] transition-colors duration-200 hover:text-[#003D29]">
              About EcoChain
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <p className="text-[#526B5D]">
              New to Web3?{' '}
              <a href="https://metamask.io" target="_blank" rel="noreferrer" className="font-medium text-[#176B46] underline decoration-[#C3D6C8] underline-offset-4 transition-colors duration-200 hover:text-[#003D29]">
                Get MetaMask
              </a>
            </p>
          </div>

          <p className="mt-10 text-[11px] tracking-[0.08em] text-[#526B5D]/80">
            Open source · Testnet prototype
          </p>
        </motion.div>
      </section>
    </div>
  );
}
