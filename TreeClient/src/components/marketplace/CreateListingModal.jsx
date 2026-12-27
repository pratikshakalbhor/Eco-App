import React, { useState } from 'react';
import API_URL from "../../utils/config.js";
import { motion, AnimatePresence } from 'framer-motion';
import { X, Plus, TreePine, Info, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import axios from 'axios';
import { useQuery } from '@tanstack/react-query';
import { isPositiveNumber, isWithinRange } from '../../utils/validation';

export default function CreateListingModal({ onClose, onSuccess }) {
  const [selectedTree, setSelectedTree] = useState(null);
  const [amount, setAmount] = useState('');
  const [price, setPrice] = useState('700');
  const [duration] = useState('14');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [step, setStep] = useState('input'); // input | success

  const { data: myTrees = [], isLoading: treesLoading } = useQuery({
    queryKey: ['my-verified-trees'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/my`);
      return data?.filter(t => t.status === 'VERIFIED' && t.credits_available > 0) || [];
    }
  });

  const subtotal = (parseFloat(amount) || 0) * (parseFloat(price) || 0);
  const fee = subtotal * 0.02;
  const earnings = subtotal - fee;

  const handleCreate = async () => {
    if (!selectedTree) {
        setError("Please select a verified tree to list");
        return;
    }

    if (!isPositiveNumber(amount)) {
        setError("Sell amount must be a positive number");
        return;
    }

    if (parseFloat(amount) > selectedTree.credits_available) {
        setError("Insufficient credits available");
        return;
    }

    if (!isPositiveNumber(price)) {
        setError("Price per credit must be a positive number");
        return;
    }

    if (!isWithinRange(duration, 1, 365)) {
        setError("Listing duration must be between 1 and 365 days");
        return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
        await axios.post(`${API_URL}/api/marketplace/listings`, {
            tree_id: selectedTree.tree_id,
            credits_to_sell: parseFloat(amount),
            price_per_credit: parseFloat(price),
            duration_days: parseInt(duration, 10)
        });
        setStep('success');
        setTimeout(() => onSuccess(), 2000);
    } catch (err) {
        setError(err.response?.data?.error || "Failed to create listing");
        setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-eco-ink/60 backdrop-blur-md">
      <motion.div 
        initial={{ opacity: 0, scale: 0.9, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-eco-bg border border-eco-border w-full max-w-2xl rounded-[3rem] shadow-2xl overflow-hidden relative"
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
                        <h2 className="text-3xl font-black text-eco-ink uppercase">Listing Active!</h2>
                        <p className="text-eco-muted font-medium">Your carbon credits are now available on the global marketplace.</p>
                    </div>
                </div>
            ) : (
                <div className="space-y-8">
                    <div>
                        <div className="flex items-center gap-2 mb-2">
                            <Plus className="w-4 h-4 text-eco-link" />
                            <span className="text-[10px] font-black text-eco-link uppercase tracking-widest">Global Asset Exchange</span>
                        </div>
                        <h2 className="text-4xl font-black text-eco-ink tracking-tight leading-none">List Your Credits</h2>
                    </div>

                    <div className="space-y-6">
                        <div className="space-y-3">
                            <label className="text-[10px] font-black text-eco-muted uppercase tracking-widest">1. Select Verified Biological Asset</label>
                            <div className="grid grid-cols-1 gap-3 max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                                {treesLoading ? (
                                    <div className="h-20 flex items-center justify-center bg-eco-tint rounded-2xl">
                                        <Loader2 className="w-5 h-5 animate-spin text-eco-deep" />
                                    </div>
                                ) : myTrees.map(tree => (
                                    <button
                                        key={tree.id}
                                        onClick={() => setSelectedTree(tree)}
                                        className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${selectedTree?.id === tree.id ? 'border-eco-deep bg-eco-tint' : 'border-eco-border bg-eco-bg hover:border-eco-link/40'}`}
                                    >
                                        <div className="flex items-center gap-3 text-left">
                                            <div className="w-10 h-10 bg-eco-bg rounded-xl flex items-center justify-center text-eco-link border border-eco-border">
                                                <TreePine className="w-5 h-5" />
                                            </div>
                                            <div>
                                                <p className="text-xs font-black text-eco-ink uppercase">{tree.species}</p>
                                                <p className="text-[10px] font-mono text-eco-muted leading-none">{tree.tree_id}</p>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-xs font-black text-eco-ink">{tree.credits_available?.toFixed(3)}</p>
                                            <p className="text-[9px] font-bold text-eco-muted uppercase tracking-tight">Available Credits</p>
                                        </div>
                                    </button>
                                ))}
                                {myTrees.length === 0 && !treesLoading && (
                                    <div className="bg-amber-50 p-6 rounded-2xl border border-eco-warn/40 flex items-center gap-4">
                                        <AlertTriangle className="w-6 h-6 text-eco-warn-text shrink-0" />
                                        <p className="text-xs font-bold text-eco-warn-text">No verified trees with available credits found. Start by verifying your planted trees.</p>
                                    </div>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-6">
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-eco-muted uppercase tracking-widest">2. Sell Amount</label>
                                <div className="relative">
                                    <input 
                                        type="number"
                                        value={amount}
                                        onChange={(e) => setAmount(e.target.value)}
                                        className="h-16 w-full px-6 bg-eco-bg rounded-2xl border-2 border-eco-border focus:border-eco-deep outline-none text-xl font-black text-eco-ink tabular-nums transition-all"
                                        placeholder="0.00"
                                    />
                                    <span className="absolute right-6 top-1/2 -translate-y-1/2 text-[10px] font-black text-eco-muted uppercase tracking-widest">Credits</span>
                                </div>
                            </div>
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-eco-muted uppercase tracking-widest">3. Price / Credit (₹)</label>
                                <div className="relative">
                                    <input 
                                        type="number"
                                        value={price}
                                        onChange={(e) => setPrice(e.target.value)}
                                        className="h-16 w-full px-6 bg-eco-bg rounded-2xl border-2 border-eco-border focus:border-eco-deep outline-none text-xl font-black text-eco-ink tabular-nums transition-all"
                                        placeholder="700"
                                    />
                                    <span className="absolute right-6 top-1/2 -translate-y-1/2 text-[10px] font-black text-eco-muted uppercase tracking-widest">INR</span>
                                </div>
                            </div>
                        </div>

                        <div className="bg-eco-deep rounded-[2rem] p-8 text-white space-y-4">
                            <div className="flex justify-between items-center text-xs font-black uppercase tracking-widest text-eco-mint">
                                <span>Profit Projection</span>
                                <Info className="w-3 h-3" />
                            </div>
                            <div className="flex justify-between items-center tabular-nums">
                                <span className="text-eco-mint text-xs font-bold uppercase">Estimated Gross</span>
                                <span className="text-xl font-black">₹{subtotal.toLocaleString()}</span>
                            </div>
                            <div className="flex justify-between items-center tabular-nums text-eco-lime">
                                <span className="text-xs font-bold uppercase">Net After 2% Fee</span>
                                <div className="text-right">
                                    <span className="text-3xl font-black">₹{earnings.toLocaleString()}</span>
                                    <p className="text-[9px] font-bold text-eco-mint uppercase tracking-widest mt-1">Direct to your wallet</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {error && (
                        <div className="p-4 bg-red-50 border border-eco-danger/30 rounded-2xl text-eco-danger-text text-xs font-bold flex items-center gap-3">
                            <AlertTriangle className="w-5 h-5 flex-shrink-0" />
                            {error}
                        </div>
                    )}

                    <Button 
                        onClick={handleCreate}
                        disabled={isSubmitting || !selectedTree || !amount}
                        className="w-full h-16 rounded-2xl bg-eco-lime hover:bg-eco-lime/90 text-eco-deep font-black uppercase text-[11px] tracking-widest shadow-sm disabled:opacity-50"
                    >
                        {isSubmitting ? (
                            <Loader2 className="w-5 h-5 animate-spin mx-auto" />
                        ) : (
                            "Create Sell Listing"
                        )}
                    </Button>
                </div>
            )}
        </div>
      </motion.div>
    </div>
  );
}
