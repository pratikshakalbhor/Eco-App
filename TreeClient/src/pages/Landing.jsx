import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/authContext';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import axios from 'axios';
import API_URL from '../utils/config.js';
import { PROOF, etherscanLink } from '../config/proof.js';
import {
  ShieldCheck,
  Trees as TreesIcon,
  Leaf,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';

gsap.registerPlugin(ScrollTrigger);

const STATS_URLS = {
  trees: `${API_URL}/api/trees/stats`,
  environment: `${API_URL}/api/environment/stats`,
};

const BEAT_CAPTIONS = [
  'Plant. Register your tree with a photo and location.',
  'A verifier checks it.',
  'Verified trees mint ECO credits on-chain (Sepolia testnet).',
  'A confirmed cut freezes your credits.',
  'Replant to unfreeze.',
];

export default function LandingPage() {
  // ───────────────────────────── hooks (unconditional) ─────────────────────────────
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();

  const curtainRef = useRef(null);
  const counterRef = useRef(null);
  const heroRef = useRef(null);
  const [showPreloader, setShowPreloader] = useState(true);
  const [heroReady, setHeroReady] = useState(false);
  const [stats, setStats] = useState(null);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Logged-in visitors go straight to the dashboard; "/" stays public for
  // logged-out visitors.
  useEffect(() => {
    if (!authLoading && user) {
      navigate('/dashboard', { replace: true });
    }
  }, [user, authLoading, navigate]);

  // ───────────────────────────── preloader ─────────────────────────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const skip =
      sessionStorage.getItem('ecochain_preloader_shown') === '1' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      navigator.webdriver === true ||
      params.has('nopreload');
    if (skip) {
      setShowPreloader(false);
      setHeroReady(true);
      return;
    }
    const start = performance.now();
    const minDuration = 600;
    const maxDuration = 3000;
    let done = false;

    const run = async () => {
      if (done) return;
      done = true;
      // Real loading milestone: web fonts ready. The SVG scene is inline and
      // ready once the component has mounted (signalled via setHeroReady).
      await document.fonts.ready;
      await new Promise((r) => setTimeout(r, Math.max(0, minDuration - (performance.now() - start))));
      const counterObj = { value: 0 };
      gsap.to(counterObj, {
        value: 100,
        duration: 0.6,
        ease: 'power2.out',
        onUpdate: () => {
          counterRef.current.innerText = Math.round(counterObj.value);
        },
      });
      await new Promise((r) => setTimeout(r, 350));
      gsap.to(curtainRef.current, {
        y: '-100%',
        duration: 0.9,
        ease: 'power2.inOut',
        onComplete: () => {
          setShowPreloader(false);
          sessionStorage.setItem('ecochain_preloader_shown', '1');
          setHeroReady(true);
        },
      });
    };

    const safetyTimer = setTimeout(() => {
      if (!done) run();
    }, maxDuration);
    run();
    return () => clearTimeout(safetyTimer);
  }, []);

  // ───────────────────────────── public stats ─────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [treesRes, envRes] = await Promise.all([
          axios.get(STATS_URLS.trees),
          axios.get(STATS_URLS.environment),
        ]);
        if (!cancelled) {
          setStats({ trees: treesRes.data, environment: envRes.data });
        }
      } catch {
        // Public backend may be cold / unreachable in dev; UI shows '—'.
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  // ───────────────────────────── hero scene ─────────────────────────────
  useEffect(() => {
    setReducedMotion(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  const initHero = useCallback(() => {
    if (!heroRef.current || typeof window === 'undefined') return;
    if (reducedMotion) {
      gsap.set('.beat', { opacity: 1, y: 0, scale: 1, strokeDashoffset: 0 });
      gsap.set('.eco-circle', { y: 0, opacity: 0.5 });
      return;
    }
    const lenis = new Lenis({ lerp: 0.1 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);

    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: heroRef.current,
        start: 'top top',
        end: '+=300%',
        pin: true,
        scrub: 1,
        anticipatePin: 1,
      },
    });

    // Beat 1 — seed appears in soil.
    tl.to('.seed', { opacity: 1, scale: 1, duration: 0.4 }, 0);

    // Beat 2 — sapling grows; photo frame and pin appear.
    tl.to('.trunk', { strokeDashoffset: 0, duration: 1 }, 0.25)
      .to('.leaves', { scale: 1, opacity: 1, duration: 0.7 }, 0.5)
      .to(['.photo-frame', '.location-pin'], { opacity: 1, y: 0, duration: 0.5 }, 0.85);

    // Beat 3 — full size; check mark appears.
    tl.to('.check-mark', { opacity: 1, scale: 1, rotation: 0, duration: 0.4 }, 1.7);

    // Beat 4 — lime ECO circles rise from the canopy.
    tl.to('.eco-circle', { y: -140, opacity: 0.55, stagger: 0.12, duration: 1 }, 2.2);

    // Beat 5 — tree cut; tokens turn red; frozen lock appears.
    tl.to('.trunk-cut', { scaleX: 0.45, duration: 0.4 }, 3.0)
      .to('.canopy', { opacity: 0.3, duration: 0.4 }, 3.0)
      .to('.eco-circle', { attr: { fill: '#d00000' }, duration: 0.3 }, 3.0)
      .to('.lock', { opacity: 1, y: 0, duration: 0.4 }, 3.2)
      .to('.frozen-label', { opacity: 1, duration: 0.3 }, 3.45);

    // Beat 6 — three saplings regrow; lock turns lime and opens.
    tl.to('.sapling', { scale: 1, opacity: 1, stagger: 0.18, duration: 0.9 }, 3.9)
      .to('.lock-shackle', { rotation: 40, y: 5, duration: 0.4 }, 4.6)
      .to('.lock', { attr: { fill: '#92FF5F' }, duration: 0.3 }, 4.6)
      .to('.opened-label', { opacity: 1, duration: 0.3 }, 4.85);

    return () => {
      ScrollTrigger.getAll().forEach((t) => t.kill());
      tl.kill();
      gsap.ticker.remove((time) => lenis.raf(time * 1000));
      lenis.destroy();
    };
  }, [reducedMotion]);

  useEffect(() => {
    if (!showPreloader && heroReady && !reducedMotion && heroRef.current) {
      initHero();
    }
  }, [showPreloader, heroReady, reducedMotion, initHero]);

  // ───────────────────────────── render ─────────────────────────────
  const stat = (key) => {
    if (!stats) return '—';
    const trees = stats.trees || {};
    const env = stats.environment || {};
    if (key === 'verifiedTrees') return trees.verified ?? '—';
    if (key === 'registeredTrees') return trees.total ?? '—';
    if (key === 'activeDebts') return trees.debts_active ?? '—';
    if (key === 'co2Absorbed') {
      const co2 = env.co2_stats || env.co2Stats || {};
      return co2.total_absorbed ?? co2.totalAbsorbed ?? '—';
    }
    return '—';
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-eco-bg flex items-center justify-center">
        <div className="text-eco-deep font-semibold tracking-widest uppercase text-sm">
          Loading EcoChain
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-eco-bg text-eco-ink selection:bg-eco-lime/30">
      {/* preloader curtain (landing page only) */}
      {showPreloader && (
        <div
          ref={curtainRef}
          className="fixed inset-0 z-50 bg-eco-deep flex flex-col items-center justify-center text-white"
        >
          <div className="text-4xl font-black tracking-tighter">
            <span ref={counterRef}>0</span>
          </div>
          <div className="mt-6 text-xs font-semibold text-eco-lime tracking-widest uppercase">
            Loading EcoChain
          </div>
          <div className="mt-8 w-48 h-1 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-eco-lime w-[50%] transition-all duration-700 ease-out"
              style={{ width: showPreloader ? '100%' : '0%' }}
            />
          </div>
        </div>
      )}

      {/* hero scroll scene */}
      <section ref={heroRef} className="relative w-full h-[100vh] bg-eco-bg overflow-hidden">
        <svg viewBox="0 0 800 700" width="100%" height="100%" className="absolute inset-0 z-0 block max-w-[800px] mx-auto">
          {/* soil */}
          <path className="beat fill-[#6b4f3d]" d="M 0 560 Q 200 540 400 560 T 800 560 V 700 H 0 Z" />
          {/* seed */}
          <ellipse className="beat seed fill-[#d00000] opacity-0 scale-0 origin-center" cx="400" cy="535" rx="14" ry="22" />
          {/* trunk */}
          <path className="beat trunk fill-none stroke-[#5c3a1f] stroke-8 stroke-linecap-round" d="M 400 535 Q 400 470 400 420" strokeDashoffset="220" />
          {/* canopy (full tree) */}
          <path className="beat canopy fill-[#2d6a4f] opacity-0 scale-0 origin-center transform origin-[400_420]" d="M 400 420 Q 320 340 400 280 T 480 340 400 420 Z" />
          {/* trunk cut (beat 5) */}
          <path className="beat trunk-cut fill-[#5c3a1f] scale-x-0 origin-[400_535]" d="M 370 535 L 430 535 L 430 560 L 370 560 Z" />
          {/* leaves */}
          <g className="beat leaves scale-0 opacity-0 origin-center transform origin-[400_420]">
            <circle cx="370" cy="400" r="26" fill="#52b788" />
            <circle cx="430" cy="390" r="22" fill="#52b788" />
            <circle cx="400" cy="360" r="24" fill="#52b788" />
          </g>
          {/* photo-frame icon */}
          <g className="beat photo-frame opacity-0 translate-y-4 origin-center transform origin-[435_395]">
            <rect x="422" y="382" w="26" h="26" fill="none" stroke="#0b1f17" strokeWidth={2} />
            <rect x="428" y="388" w="14" h="14" fill="#f7f9f7" />
          </g>
          {/* location pin */}
          <path className="beat location-pin opacity-0 translate-y-4 fill-[#0b1f17]" d="M 365 405 L 355 415 L 350 425 L 360 445 L 370 435 L 380 445 L 390 425 L 385 415 Z" />
          {/* check mark */}
          <path className="beat check-mark fill-none stroke-[#0b1f17] stroke-4 stroke-linecap-round stroke-linejoin-round opacity-0 scale-0 rotate-180 origin-center transform origin-[400_340]" d="M 388 348 L 398 358 L 412 344" />
          {/* eco circles */}
          <g className="eco-circles">
            {[0, 1, 2].map((i) => (
              <circle key={i} className="beat eco-circle fill-[#92FF5F]" cx={400 + (i - 1) * 14} cy={260} r={6 + i * 2} />
            ))}
          </g>
          {/* lock */}
          <g className="beat lock opacity-0 translate-y-8">
            <rect x="388" y="430" w="24" h="14" fill="#d00000" rx="3" />
            <path className="lock-shackle fill-none stroke-[#0b1f17] stroke-3 stroke-linecap-round" d="M 400 430 Q 400 418 412 418" />
          </g>
          {/* three saplings (beat 6) */}
          <g className="saplings">
            {[-60, 0, 60].map((dx) => (
              <g key={dx} className="beat sapling scale-0 opacity-0 origin-center transform origin-center">
                <path d={`M ${400 + dx} 535 Q ${400 + dx} 500 ${400 + dx} 480`} stroke="#5c3a1f" strokeWidth={4} fill="none" strokeLinecap="round" />
                <circle cx={400 + dx} cy="472" r="10" fill="#52b788" />
              </g>
            ))}
          </g>
        </svg>

        {/* captions */}
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-10 text-center max-w-[600px] px-6 text-2xl lg:text-3xl font-black text-white leading-tight drop-shadow-md">
          {BEAT_CAPTIONS.map((caption, i) => (
            <p
              key={i}
              className={`beat caption-opacity opacity-0 transition-opacity duration-300 ${
                reducedMotion ? 'opacity-100' : ''
              }`}
            >
              {caption}
            </p>
          ))}
        </div>
      </section>

      {/* proof section */}
      <section className="py-20 lg:py-32 bg-eco-tint">
        <div className="max-w-6xl mx-auto px-6 lg:px-12">
          <div className="text-center mb-16">
            <h2 className="text-4xl lg:text-6xl font-black text-eco-deep tracking-tight mb-6">
              Proof on Sepolia
            </h2>
            <p className="text-eco-ink/70 text-lg max-w-2xl mx-auto">
              Public testnet contracts, live chain stats, and the open-source
              repository.{' '}
              <span className="font-bold text-eco-deep">Sepolia testnet, not audited.</span>
            </p>
          </div>

          {/* bento grid: live stats */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8 mb-20 lg:mb-24">
            <StatCard
              label="Verified trees"
              value={stat('verifiedTrees')}
              icon={<ShieldCheck className="w-5 h-5" />}
            />
            <StatCard
              label="Trees registered"
              value={stat('registeredTrees')}
              icon={<TreesIcon className="w-5 h-5" />}
            />
            <StatCard
              label="CO₂ absorbed (kg)"
              value={stat('co2Absorbed')}
              icon={<Leaf className="w-5 h-5" />}
            />
            <StatCard
              label="Active replantation debts"
              value={stat('activeDebts')}
              icon={<AlertTriangle className="w-5 h-5" />}
            />
          </div>

          {/* contracts + placeholders */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8 mb-12 lg:mb-16">
            {Object.entries(PROOF.contracts).map(([key, contract]) => (
              <ContractCard key={key} contract={contract} />
            ))}
            <PlaceholderCard
              label="Backend tests"
              value={PROOF.testCounts.backend}
              note="CI run"
            />
            <PlaceholderCard
              label="Frontend tests"
              value={PROOF.testCounts.frontend}
              note="CI run"
            />
            <PlaceholderCard
              label="Contract tests"
              value={PROOF.testCounts.contracts}
              note="CI run"
            />
          </div>

          <div className="flex items-center justify-between gap-4 lg:gap-8 px-4 py-8 bg-white/60 rounded-3xl border border-eco-deep/20">
            <a
              href={PROOF.repo}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 font-semibold text-eco-deep hover:text-eco-deep-hover transition"
            >
              <ExternalLink className="w-4 h-4" /> View on GitHub
            </a>
            <span className="text-xs font-bold text-eco-deep/60 uppercase tracking-widest">
              Sepolia testnet &bull; not audited
            </span>
          </div>
        </div>
      </section>

      {/* call to action */}
      <section className="py-24 lg:py-32 bg-eco-bg">
        <div className="max-w-2xl mx-auto px-6 text-center">
          <h2 className="text-3xl lg:text-5xl font-black text-eco-deep mb-8 tracking-tight">
            Start growing on EcoChain
          </h2>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <button
              onClick={() => navigate('/explore')}
              className="flex items-center justify-center gap-2 px-8 py-4 bg-white border border-eco-deep text-eco-deep font-black rounded-3xl uppercase tracking-widest text-sm lg:text-base hover:bg-eco-deep-hover transition"
            >
              Explore the map
            </button>
            <button
              onClick={() => navigate('/login')}
              className="flex items-center justify-center gap-2 px-8 py-4 bg-eco-deep text-white font-black rounded-3xl uppercase tracking-widest text-sm lg:text-base hover:bg-eco-deep-hover transition shadow-lg hover:shadow-xl"
            >
              Launch app
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

const StatCard = ({ label, value, icon }) => (
  <div className="bg-white rounded-3xl border border-eco-deep/20 p-6 lg:p-8 shadow-sm">
    <div className="flex items-center gap-3 mb-4">
      {icon}
      <span className="text-[10px] font-black text-eco-deep/40 uppercase tracking-widest">
        {label}
      </span>
    </div>
    <div className="text-4xl lg:text-5xl font-black text-eco-ink tabular-nums">{value}</div>
  </div>
);

const ContractCard = ({ contract }) => (
  <div className="bg-white rounded-3xl border border-eco-deep/20 p-6 lg:p-8 shadow-sm">
    <div className="text-[10px] font-black text-eco-deep/40 uppercase tracking-widest mb-4">
      {contract.label}
    </div>
    <a
      href={etherscanLink(contract.address)}
      target="_blank"
      rel="noopener noreferrer"
      className="break-all text-lg font-semibold text-eco-deep hover:text-eco-deep-hover transition"
    >
      {contract.address}
    </a>
    <div className="mt-4 text-[10px] text-eco-ink/50">
      Sepolia &bull; Etherscan
    </div>
  </div>
);

const PlaceholderCard = ({ label, value, note }) => (
  <div className="bg-white rounded-3xl border border-eco-deep/20 p-6 lg:p-8 shadow-sm">
    <div className="text-[10px] font-black text-eco-deep/40 uppercase tracking-widest mb-4">
      {label}
    </div>
    <div className="text-4xl lg:text-5xl font-black text-eco-ink tabular-nums">{value}</div>
    <div className="mt-4 text-[10px] text-eco-ink/50 uppercase tracking-widest">
      {note}
    </div>
  </div>
);
