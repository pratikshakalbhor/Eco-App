import React, { useState, useEffect, useMemo } from 'react';
import API_URL from "../utils/config.js";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  Leaf, TreePine, Award, ArrowUpRight, ArrowDownRight, Sprout,
  AlertTriangle, RefreshCcw, Info, ChevronDown,
  TrendingUp, ShieldCheck, Coins, BookOpen, CheckCircle2
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { getEcoTokenBalance, isEcoTokenFrozen, isSepoliaNetwork, switchToSepolia, burnCreditsOnChain } from '../utils/web3Service';
import { useAuth } from '../hooks/authContext';

// How carbon credits work, explained simply.
const HOW_IT_WORKS = [
  { icon: TreePine, title: 'Your trees absorb CO₂', text: 'Every verified tree captures carbon dioxide (CO₂) from the air as it grows.' },
  { icon: Award, title: 'Credits are issued', text: 'Each tonne of CO₂ your trees offset becomes 1 carbon credit (ECO token) you can use or trade.' },
  { icon: Coins, title: 'Use or sell your credits', text: 'Retire credits (burn them) to claim an offset, or sell them in the marketplace to earn.' },
];

const LEDGER_TYPE_CONFIG = {
  earned:       { label: 'Credits Earned',   color: 'text-eco-link',        bg: 'bg-eco-tint',    border: 'border-eco-border',    icon: ArrowUpRight,   dot: 'bg-eco-link' },
  penalty:      { label: 'Credits Deducted', color: 'text-eco-danger-text', bg: 'bg-red-50',      border: 'border-eco-danger/30', icon: ArrowDownRight, dot: 'bg-eco-danger' },
  compensation: { label: 'Credits Used',     color: 'text-eco-deep',        bg: 'bg-eco-lime/30', border: 'border-eco-border',    icon: Sprout,         dot: 'bg-eco-deep' },
};

export default function CarbonCredits() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [onSepolia, setOnSepolia] = useState(true);
  const [balances, setBalances] = useState({ eco: '0.00', frozen: false });
  const [ledgerFilter, setLedgerFilter] = useState('all');
  const [showBurn, setShowBurn] = useState(false);
  const [showOnChain, setShowOnChain] = useState(false);

  // ── Aggregated carbon stats ────────────────────────────────
  const { data, isLoading } = useQuery({
    queryKey: ['carbon-credits'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/credits`);
      return data;
    },
    staleTime: 60_000,
  });

  // ── Credit history / ledger ────────────────────────────────
  const { data: ledgerHistory = [] } = useQuery({
    queryKey: ['credit-history'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/credits/history`);
      return data;
    },
    staleTime: 60_000,
  });

  const history = ledgerHistory;

  // ── On-chain balance ───────────────────────────────────────
  useEffect(() => {
    const fetchBalances = async () => {
      if (!user?.wallet_address) return;
      const isSep = await isSepoliaNetwork();
      setOnSepolia(isSep);
      if (isSep) {
        try {
          const [eco, frozen] = await Promise.all([
            getEcoTokenBalance(user.wallet_address).catch(() => '0.00'),
            isEcoTokenFrozen(user.wallet_address).catch(() => false),
          ]);
          setBalances({ eco, frozen: Boolean(frozen) });
        } catch (err) { console.error(err); }
      }
    };
    fetchBalances();
    const interval = setInterval(fetchBalances, 15000);
    return () => clearInterval(interval);
  }, [user?.wallet_address]);

  const {
    credits_earned = 0,
    environmental_debt = 0, compensation_required = false,
    active_trees = 0, cut_trees = 0, replacement_trees = 0,
    co2_stats = {}, carbon_balance = 0, sustainability_score = 0,
  } = data || {};

  const netAvailable = Math.max(0, (Number(balances.eco) || 0)).toFixed(2);
  const ledgerBalance = Math.max(0, (Number(carbon_balance) || 0)).toFixed(2);
  const totalCO2 = (co2_stats.total_absorbed || 0).toFixed(2);
  const used = history.filter(h => h.type === 'compensation' || h.type === 'penalty').reduce((s, h) => s + Math.abs(h.amount || 0), 0);

  const filteredHistory = useMemo(() => {
    if (ledgerFilter === 'all') return history;
    return history.filter(h => h.type === ledgerFilter);
  }, [history, ledgerFilter]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-eco-tint">
        <div className="flex flex-col items-center gap-4">
          <RefreshCcw className="w-10 h-10 text-eco-deep animate-spin" />
          <p className="text-eco-muted text-sm font-medium">Loading your carbon impact...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-eco-tint py-10 px-6 lg:px-12">
      <div className="max-w-6xl mx-auto space-y-8">

        {/* Header */}
        <div className="rounded-3xl bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-8 lg:p-10 text-white shadow-xl text-center">
          <div className="inline-flex items-center gap-2 bg-eco-lime text-eco-deep text-xs font-semibold px-4 py-1.5 rounded-full mb-4">
            <Leaf className="w-3.5 h-3.5" /> Carbon Credits
          </div>
          <h1 className="text-4xl font-bold text-white">Your Carbon Impact</h1>
          <p className="text-eco-mint mt-2 max-w-2xl mx-auto">Your trees remove carbon from the air — and that work is turned into credits you control.</p>
        </div>

        {!onSepolia && (
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
            className="p-4 bg-amber-50 border border-eco-warn/50 rounded-2xl flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 text-eco-warn-text">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-semibold text-sm">Wrong network detected</p>
                <p className="text-xs opacity-90">Switch to Sepolia Testnet to see your live credit balance.</p>
              </div>
            </div>
            <Button size="sm" className="bg-eco-deep hover:bg-eco-deep-hover text-eco-lime rounded-xl shrink-0" onClick={() => switchToSepolia()}>
              Switch Network
            </Button>
          </motion.div>
        )}

        {/* Simple metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MetricCard icon={Coins} label="Available" value={netAvailable} sub="ECO credits" tone="emerald" center />
          <MetricCard icon={Award} label="Total Earned" value={credits_earned.toFixed(2)} sub="credits issued" tone="teal" />
          <MetricCard icon={BookOpen} label="Used" value={used.toFixed(2)} sub="offset or deducted" tone="sky" />
          <MetricCard icon={RefreshCcw} label="CO₂ Absorbed" value={`${totalCO2} kg`} sub="from your trees" tone="green" />
        </div>

        {/* How it works */}
        <div className="bg-eco-bg rounded-3xl p-8 border border-eco-border shadow-sm">
          <h2 className="text-lg font-bold text-eco-ink mb-6">How carbon credits work</h2>
          <div className="grid md:grid-cols-3 gap-6">
            {HOW_IT_WORKS.map((step, i) => (
              <div key={i} className="flex gap-4">
                <div className="w-11 h-11 shrink-0 rounded-2xl bg-eco-tint border border-eco-border flex items-center justify-center">
                  <step.icon className="w-5 h-5 text-eco-deep" />
                </div>
                <div>
                  <p className="font-semibold text-eco-ink text-sm">{step.title}</p>
                  <p className="text-sm text-eco-muted mt-1">{step.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Live on-chain balance card */}
        <div className="bg-gradient-to-br from-eco-deep to-eco-deep-hover rounded-3xl p-8 text-white relative overflow-hidden shadow-lg">
          <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center gap-8">
              <div>
                <p className="text-eco-mint text-sm font-medium">On-chain balance (EcoToken)</p>
                <p className="text-4xl font-bold mt-1">{netAvailable} <span className="text-lg text-eco-lime">ECO</span></p>
                <p className="text-xs text-eco-mint mt-1">Read live from <span className="font-mono">EcoToken.balanceOf()</span> · 18 decimals</p>
              </div>
              <div className="sm:border-l sm:border-eco-deep-hover sm:pl-8">
                <p className="text-eco-mint text-sm font-medium">Ledger balance (database)</p>
                <p className="text-4xl font-bold mt-1">{ledgerBalance} <span className="text-lg text-eco-lime">t</span></p>
                <p className="text-xs text-eco-mint mt-1">Credits recorded in the EcoChain ledger</p>
              </div>
            </div>
            <div className="flex flex-col items-start gap-3 shrink-0">
              {balances.frozen && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-eco-danger/20 border border-eco-danger/50 px-3 py-1 text-xs font-semibold text-[#FDA4AF]">
                  <AlertTriangle className="w-3.5 h-3.5" /> Wallet frozen — open replantation debt
                </span>
              )}
              <div className="flex items-center gap-2 text-sm text-eco-lime">
                <ShieldCheck className="w-4 h-4" /> Auditable on the blockchain
              </div>
            </div>
          </div>
        </div>

        {/* Burn / offset section */}
        <div className="bg-eco-bg rounded-3xl border border-eco-border shadow-sm">
          <button onClick={() => setShowBurn(!showBurn)}
            className="w-full flex items-center justify-between p-5 text-left">
            <span className="flex items-center gap-2 text-sm font-semibold text-eco-ink">
              <TrendingUp className="w-4 h-4 text-eco-link" /> Offset emissions with your credits
            </span>
            <ChevronDown className={`w-4 h-4 text-eco-muted transition-transform ${showBurn ? 'rotate-180' : ''}`} />
          </button>
          {showBurn && <BurnForm onDone={() => {
          queryClient.invalidateQueries({ queryKey: ['carbon-credits'] });
          queryClient.invalidateQueries({ queryKey: ['credit-history'] });
        }} />}
        </div>

        {/* Ledger history */}
        <div className="bg-eco-bg rounded-3xl p-8 border border-eco-border shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-lg font-bold text-eco-ink">Your Credit Activity</h2>
              <p className="text-sm text-eco-muted">{history.length} entries</p>
            </div>
            <div className="flex items-center gap-1.5 bg-eco-tint p-1 rounded-xl border border-eco-border">
              {['all', 'earned', 'penalty', 'compensation'].map(f => (
                <button key={f} onClick={() => setLedgerFilter(f)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-all ${ledgerFilter === f ? 'bg-eco-deep text-eco-lime shadow-sm' : 'text-eco-muted hover:text-eco-ink'}`}>
                  {f === 'all' ? 'All' : LEDGER_TYPE_CONFIG[f]?.label.replace('Credits ', '') || f}
                </button>
              ))}
            </div>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="text-center py-14">
              <BookOpen className="w-12 h-12 mx-auto text-eco-muted/50 mb-3" />
              <p className="text-sm font-medium text-eco-ink">No credit activity yet</p>
              <p className="text-xs text-eco-muted mt-1">Once your trees are verified, credits will appear here.</p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-[21px] top-2 bottom-2 w-0.5 bg-eco-border" />
              <div className="space-y-5">
                {filteredHistory.map((entry, i) => {
                  const cfg = LEDGER_TYPE_CONFIG[entry.type] || LEDGER_TYPE_CONFIG.earned;
                  const TypeIcon = cfg.icon;
                  const positive = Number(entry.amount) > 0;
                  return (
                    <motion.div key={entry.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}
                      className="flex items-start gap-5">
                      <div className={`relative z-10 w-11 h-11 rounded-full ${cfg.bg} border ${cfg.border} flex items-center justify-center shrink-0`}>
                        <TypeIcon className={`w-5 h-5 ${cfg.color}`} />
                      </div>
                      <div className="flex-1 bg-eco-bg border border-eco-border rounded-2xl px-5 py-4">
                        <div className="flex items-start justify-between gap-4 flex-wrap">
                          <div>
                            <span className="text-sm font-semibold text-eco-ink">{cfg.label}</span>
                            <span className="text-xs text-eco-muted ml-2">#{String(entry.tree_id || '').slice(0, 8)}</span>
                          </div>
                          <span className={`text-sm font-bold ${positive ? 'text-eco-link' : 'text-eco-danger-text'}`}>
                            {positive ? '+' : ''}{Number(entry.amount).toFixed(4)} tCO₂e
                          </span>
                        </div>
                        <p className="text-xs text-eco-muted mt-1">{new Date(entry.created_at).toLocaleDateString()}</p>
                        {entry.transaction_hash && (
                          <a href={`https://sepolia.etherscan.io/tx/${entry.transaction_hash}`} target="_blank" rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-eco-link hover:underline mt-1">
                            <ShieldCheck className="w-3 h-3" /> View on Etherscan
                          </a>
                        )}
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* On-chain / technical details collapsed */}
        <div className="bg-eco-bg rounded-3xl border border-eco-border shadow-sm">
          <button onClick={() => setShowOnChain(!showOnChain)}
            className="w-full flex items-center justify-between p-5 text-left">
            <span className="flex items-center gap-2 text-sm font-medium text-eco-ink">
              <Info className="w-4 h-4 text-eco-link" /> Advanced details (for developers)
            </span>
            <ChevronDown className={`w-4 h-4 text-eco-muted transition-transform ${showOnChain ? 'rotate-180' : ''}`} />
          </button>
          {showOnChain && (
            <div className="px-5 pb-5 grid sm:grid-cols-2 lg:grid-cols-4 gap-6 text-sm">
              <div><p className="text-xs text-eco-muted">Environmental Debt</p><p className="font-medium text-eco-ink">{environmental_debt.toFixed(2)} t</p></div>
              <div><p className="text-xs text-eco-muted">Active Trees</p><p className="font-medium text-eco-ink">{active_trees}</p></div>
              <div><p className="text-xs text-eco-muted">Cut Trees</p><p className="font-medium text-eco-ink">{cut_trees}</p></div>
              <div><p className="text-xs text-eco-muted">Replacements</p><p className="font-medium text-eco-ink">{replacement_trees}</p></div>
              <div className="sm:col-span-2"><p className="text-xs text-eco-muted">Sustainability Score</p><p className="font-medium text-eco-ink">{Number(sustainability_score).toFixed(0)} / 100</p></div>
              <div className="sm:col-span-2"><p className="text-xs text-eco-muted">Carbon Balance</p><p className="font-medium text-eco-ink">{Number(carbon_balance).toFixed(2)} t</p></div>
            </div>
          )}
        </div>

        {compensation_required && (
          <div className="p-5 bg-red-50 border border-eco-danger/30 rounded-2xl flex items-center gap-3 text-eco-danger-text">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <p className="text-sm"><span className="font-semibold">Action needed:</span> some trees were cut and need replanting to balance your environmental impact. <span className="underline cursor-pointer" onClick={() => window.location.hash = '/debt'}>View replantation</span></p>
          </div>
        )}

      </div>
    </div>
  );
}

function BurnForm({ onDone }) {
  const [amount, setAmount] = useState('');
  const [purpose, setPurpose] = useState('');
  const [txHash, setTxHash] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const handleBurn = async () => {
    const val = parseFloat(amount);
    if (!amount || isNaN(val) || val <= 0) { setError('Enter a valid amount'); return; }
    setLoading(true); setError(''); setResult(null);
    try {
      // If the user pasted a hash of an existing burn, verify that. Otherwise
      // perform the burn on-chain now so the retirement has real backing.
      let hash = txHash.trim();
      if (!hash) {
        const burned = await burnCreditsOnChain(val);
        hash = burned.txHash;
        setTxHash(hash);
      }

      const { data } = await axios.post(`${API_URL}/api/credits/burn`, {
        amount: val,
        purpose: purpose || 'Carbon Offset',
        tx_hash: hash,
      });
      setResult(data);
      setAmount(''); setPurpose(''); setTxHash('');
      onDone?.();
    } catch (err) {
      // Wallet/contract errors already carry a readable message; API errors
      // arrive as { error }.
      setError(err?.response?.data?.error || err?.message || 'Could not complete. Check your available balance.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="px-5 pb-6 grid lg:grid-cols-2 gap-8">
      <div className="space-y-4">
        <div>
          <p className="text-xs font-semibold text-eco-ink mb-1.5">Credits to offset (tCO₂e)</p>
          <input type="number" min="0.001" step="0.001" placeholder="0.000"
            value={amount} onChange={e => setAmount(e.target.value)}
            className="w-full h-12 px-4 bg-eco-tint border-2 border-eco-border rounded-xl text-xl font-bold text-eco-ink focus:outline-none focus:border-eco-deep" />
        </div>
        <div>
          <p className="text-xs font-semibold text-eco-ink mb-1.5">What are you offsetting? (optional)</p>
          <input type="text" placeholder="e.g. My flight, event travel..."
            value={purpose} onChange={e => setPurpose(e.target.value)}
            className="w-full h-12 px-4 bg-eco-bg border border-eco-border rounded-xl text-sm text-eco-ink focus:outline-none focus:ring-2 focus:ring-eco-deep/20 focus:border-eco-deep" />
        </div>
        <input type="text" placeholder="Existing burn tx hash (optional — leave blank to burn now)" value={txHash} onChange={e => setTxHash(e.target.value)}
          className="w-full h-12 px-4 bg-eco-bg border border-eco-border rounded-xl text-xs font-mono text-eco-ink focus:outline-none focus:ring-2 focus:ring-eco-deep/20 focus:border-eco-deep" />
        {error && <div className="p-3 bg-red-50 border border-eco-danger/30 rounded-xl text-sm font-medium text-eco-danger-text">{error}</div>}
        <button onClick={handleBurn} disabled={loading || !amount}
          className="w-full h-12 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-xl font-semibold disabled:opacity-50 flex items-center justify-center gap-2 transition-colors">
          {loading ? 'Processing...' : (txHash.trim() ? 'Retire Credits' : 'Burn & Retire Credits')}
        </button>
      </div>
      <div className="space-y-4">
        {result ? (
          <div className="bg-eco-tint border border-eco-border rounded-2xl p-6 space-y-2">
            <div className="flex items-center gap-2 text-eco-deep font-semibold"><CheckCircle2 className="w-5 h-5 text-eco-link" /> Offsetting confirmed</div>
            <p className="text-3xl font-bold text-eco-deep">{result.amount_burned} tCO₂e</p>
            <p className="text-sm text-eco-link">{result.purpose}</p>
            {result.tx_hash && (
              <a href={`${import.meta.env.VITE_EXPLORER_URL || 'https://sepolia.etherscan.io'}/tx/${result.tx_hash}`} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-eco-link hover:underline">View proof on Etherscan</a>
            )}
          </div>
        ) : (
          <div className="bg-eco-tint rounded-2xl p-6 border border-dashed border-eco-border">
            <h4 className="text-sm font-semibold text-eco-ink mb-3">What happens when you offset?</h4>
            <div className="space-y-2 text-sm text-eco-muted">
              <p>1. Enter how many credits you want to retire.</p>
              <p>2. Your wallet burns that many ECO credits on-chain (EcoToken.burn).</p>
              <p>3. The backend checks the Transfer-to-zero event in that transaction (when RPC_URL is configured) before recording the retirement.</p>
            </div>
            <div className="p-3 mt-3 bg-amber-50 border border-eco-warn/40 rounded-xl">
              <p className="text-xs font-semibold text-eco-warn-text">Please note: this is irreversible. Credits used cannot be recovered.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const MetricCard = ({ icon: Icon, label, value, sub, tone = 'emerald', center = false }) => (
  <div className={`bg-eco-bg rounded-2xl p-5 border border-eco-border shadow-sm ${center ? 'text-center' : ''}`}>
    <div className={`inline-flex w-9 h-9 rounded-xl items-center justify-center mb-3 ${tone === 'green' ? 'bg-eco-lime/40 text-eco-deep' : tone === 'sky' ? 'bg-eco-deep text-eco-lime' : tone === 'teal' ? 'bg-eco-tint text-eco-link' : 'bg-eco-tint text-eco-deep'}`}>
      <Icon className="w-4 h-4" />
    </div>
    <p className="text-xs text-eco-muted">{label}</p>
    <p className="text-2xl font-bold text-eco-ink mt-0.5">{value}</p>
    {sub && <p className="text-xs text-eco-muted mt-0.5">{sub}</p>}
  </div>
);
