import React, { useState, useEffect } from 'react';
import API_URL from "../../utils/config.js";
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, CreditCard, ShieldCheck, Zap, 
  Activity, Info, AlertCircle, CheckCircle2 
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { fetchPaymentConfig, payWithMetaMask } from '@/utils/payment';
import axios from 'axios';

export default function BuyModal({ listing, onClose, onSuccess }) {
  const [amount, setAmount] = useState('');
  const [paymentConfig, setPaymentConfig] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState(null);
  const [step, setStep] = useState('input'); // input | paying | success

  const available = listing.credits_total - listing.credits_sold;
  const subtotal = (parseFloat(amount) || 0) * listing.price_per_credit;

  // The platform fee is deducted from the buyer's payment, not added on top
  // of it: the backend requires exactly `credits * price_per_credit` to be
  // transferred and then takes its cut from that amount.
  const feePercent = paymentConfig ? paymentConfig.platformFeePercent : 0;
  const fee = subtotal * (feePercent / 100);
  const total = subtotal;
  const sellerReceived = total - fee;

  useEffect(() => {
    let cancelled = false;

    fetchPaymentConfig()
      .then((config) => {
        if (cancelled) return;
        setPaymentConfig(config);
        setConfigError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setPaymentConfig(null);
        setConfigError(err.message || 'Could not load the payment configuration.');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const ethEquivalent = paymentConfig ? (total / paymentConfig.ethInrRate).toFixed(8) : '...';

  const handleBuy = async () => {
    if (!amount || parseFloat(amount) <= 0 || parseFloat(amount) > available) {
        setError("Invalid credit amount");
        return;
    }

    if (!paymentConfig) {
        setError(configError || "The marketplace payment configuration is not available yet. Please try again in a moment.");
        return;
    }

    setIsPaying(true);
    setError(null);
    setStep('paying');

    try {
        const paymentResult = await payWithMetaMask({
            recipient: paymentConfig.platformWallet,
            inrAmount: total,
            ethInrRate: paymentConfig.ethInrRate,
        });

        await axios.post(`${API_URL}/api/marketplace/buy`, {
            listing_id: listing.id,
            amount_to_buy: parseFloat(amount),
            tx_hash: paymentResult.txHash,
        });

        setStep('success');
        setTimeout(() => onSuccess(), 2000);
    } catch (err) {
        console.error(err);
        setError(err.message || "Payment failed");
        setIsPaying(false);
        setStep('input');
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-eco-ink/60 backdrop-blur-md">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-eco-bg border border-eco-border w-full max-w-xl rounded-[3rem] shadow-2xl overflow-hidden relative"
      >
        <button 
          onClick={onClose}
          className="absolute top-8 right-8 w-10 h-10 rounded-2xl bg-eco-tint border border-eco-border flex items-center justify-center text-eco-muted hover:bg-red-50 hover:text-eco-danger-text transition-all z-10"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-12">
            {step === 'success' ? (
                <div className="text-center py-12 space-y-6">
                    <div className="w-24 h-24 bg-eco-deep rounded-full flex items-center justify-center mx-auto">
                        <CheckCircle2 className="w-12 h-12 text-eco-lime" />
                    </div>
                    <div className="space-y-2">
                        <h2 className="text-3xl font-black text-eco-ink">Purchase Successful!</h2>
                        <p className="text-eco-muted font-medium">Your credits have been credited to your EcoChain account.</p>
                    </div>
                </div>
            ) : (
                <div className="space-y-10">
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <CreditCard className="w-4 h-4 text-eco-link" />
                            <span className="text-[10px] font-black text-eco-link uppercase tracking-widest">Verify & Purchase</span>
                        </div>
                        <h2 className="text-4xl font-black text-eco-ink tracking-tight">Buy Carbon Credits</h2>
                        <p className="text-eco-muted font-medium text-sm mt-1">Listing: <span className="text-eco-ink font-bold">{listing.species} Tree Credits</span></p>
                    </div>

                    <div className="space-y-6">
                        <div className="space-y-3">
                            <div className="flex justify-between items-end">
                                <label className="text-[10px] font-black text-eco-muted uppercase tracking-widest">Enter Amount (Credits)</label>
                                <span className="text-[10px] font-bold text-eco-link uppercase">Max: {available.toFixed(3)}</span>
                            </div>
                            <div className="relative">
                                <input 
                                    type="number"
                                    value={amount}
                                    onChange={(e) => setAmount(e.target.value)}
                                    placeholder="0.000"
                                    className="w-full h-20 px-8 bg-eco-tint rounded-3xl border-2 border-eco-border focus:border-eco-deep focus:bg-eco-bg text-3xl font-black text-eco-ink tabular-nums transition-all outline-none"
                                />
                                <div className="absolute right-8 top-1/2 -translate-y-1/2 text-eco-muted font-black uppercase text-xs tracking-widest">ECO</div>
                            </div>
                        </div>

                        <div className="bg-eco-tint rounded-[2rem] p-8 space-y-5 border border-eco-border">
                            <div className="flex justify-between items-center tabular-nums">
                                <span className="text-xs font-bold text-eco-muted uppercase">Subtotal</span>
                                <span className="text-lg font-black text-eco-ink">₹{subtotal.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between items-center tabular-nums">
                                <div className="flex items-center gap-1.5">
                                    <span className="text-xs font-bold text-eco-muted uppercase">Platform Fee</span>
                                    <Info className="w-3 h-3 text-eco-muted" title={`${feePercent}% of the subtotal, deducted from the amount you pay.`} />
                                </div>
                                <span className="text-lg font-black text-eco-ink">₹{fee.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between items-center tabular-nums">
                                <span className="text-xs font-bold text-eco-muted uppercase">Seller Receives</span>
                                <span className="text-sm font-bold text-eco-muted">₹{sellerReceived.toLocaleString()}</span>
                            </div>
                            <div className="h-px bg-eco-border" />
                            <div className="flex justify-between items-center">
                                <span className="text-xs font-black text-eco-link uppercase">Total to Pay</span>
                                <div className="text-right">
                                    <p className="text-3xl font-black text-eco-ink tabular-nums leading-none">₹{total.toLocaleString()}</p>
                                    <p className="text-xs font-bold text-eco-muted mt-2 uppercase tracking-tight">≈ {ethEquivalent} ETH</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {configError && (
                        <motion.div
                            initial={{ opacity: 0, x: -10 }}
                            animate={{ opacity: 1, x: 0 }}
                            className="bg-amber-50 p-4 rounded-2xl flex items-center gap-3 border border-eco-warn/40"
                        >
                            <AlertCircle className="w-5 h-5 text-eco-warn-text flex-shrink-0" />
                            <p className="text-xs font-bold text-eco-warn-text">{configError}</p>
                        </motion.div>
                    )}

                    {error && (
                        <motion.div 
                            initial={{ opacity: 0, x: -10 }} 
                            animate={{ opacity: 1, x: 0 }}
                            className="bg-red-50 p-4 rounded-2xl flex items-center gap-3 border border-eco-danger/30"
                        >
                            <AlertCircle className="w-5 h-5 text-eco-danger-text flex-shrink-0" />
                            <p className="text-xs font-bold text-eco-danger-text">{error}</p>
                        </motion.div>
                    )}

                    <div className="pt-2">
                        <Button
                            onClick={handleBuy}
                            disabled={isPaying || !amount || !paymentConfig}
                            className="w-full h-16 rounded-2xl bg-eco-lime hover:bg-eco-lime/90 text-eco-deep font-black uppercase text-[11px] tracking-widest shadow-sm gap-3 flex items-center transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isPaying ? (
                                <>
                                    <Activity className="w-5 h-5 animate-spin" />
                                    Confirming MetaMask...
                                </>
                            ) : (
                                <>
                                    <Zap className="w-5 h-5" />
                                    Complete Purchase
                                </>
                            )}
                        </Button>
                        <p className="text-center text-[9px] text-eco-muted font-bold uppercase tracking-widest mt-6 flex items-center justify-center gap-2">
                            <ShieldCheck className="w-3 h-3 text-eco-link" />
                            Secured by MetaMask · Platform Ledger Sync Enabled
                        </p>
                    </div>
                </div>
            )}
        </div>
      </motion.div>
    </div>
  );
}
