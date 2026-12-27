import React, { useState, useMemo } from 'react';
import API_URL from "../utils/config.js";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { 
  AlertTriangle, Sprout, Axe, Wind, Droplets, 
  CheckCircle2, Clock, ArrowUpRight, Plus,
  Link as LinkIcon, FileCheck, ChevronRight,
  Calculator, History, Search, TreePine, 
  AlertCircle, ShieldCheck, Activity, Leaf, Calendar
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useNavigate } from 'react-router-dom';
import { findDebtIdForOriginalTree, markReplantedOnChain } from '../utils/web3Service';

const cleanImageUrl = (url) => (url && typeof url === 'string' && !url.startsWith('blob:') ? url : '/placeholder-tree.jpg');

export default function Debt() {
  const [activeTab, setActiveTab] = useState('active'); // active | cleared
  const [isLinking, setIsLinking] = useState(null); // debt_id
  const [searchTerm, setSearchTerm] = useState('');
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data: debts = [], isLoading: debtsLoading } = useQuery({
    queryKey: ['my-debts'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/debt`);
      return Array.isArray(data) ? data : [];
    }
  });

  const { data: myTrees = [] } = useQuery({
    queryKey: ['my-verified-trees'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/my`);
      return data?.filter(t => t.status === 'VERIFIED' && !t.is_replacement) || [];
    }
  });

  const linkTreeMutation = useMutation({
    mutationFn: async ({ debtDbId, originalTreeId, replacementTreeId, replacementTokenId, ownerWallet }) => {
      // 1. Fetch original tree to get its blockchain token ID
      const { data: origTree } = await axios.get(`${API_URL}/api/trees/${originalTreeId}`);
      if (!origTree || !origTree.blockchain_token_id) {
        throw new Error("Original tree blockchain token not found");
      }
      
      const origTokenId = origTree.blockchain_token_id;

      // 2. Find the on-chain debt ID
      const onChainDebtId = await findDebtIdForOriginalTree(ownerWallet, origTokenId);
      if (!onChainDebtId) {
        throw new Error("No matching replantation debt found on-chain for tree " + originalTreeId);
      }

      // 3. Link the replacement tree on-chain through EcoChainTree. The
      //    registry only trusts the tree contract, so markReplanted is the
      //    only path; the verifier wallet must hold VERIFIER_ROLE.
      console.log(`Marking replacement token ${replacementTokenId} as replanted for tree ${origTokenId}`);
      const { txHash } = await markReplantedOnChain(replacementTokenId, origTokenId);

      // 4. Update the backend GORM database with the on-chain tx hash.
      await axios.post(`${API_URL}/api/debt/${debtDbId}/link-tree`, {
        tree_id: replacementTreeId,
        tx_hash: txHash,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['my-debts']);
      queryClient.invalidateQueries(['my-verified-trees']);
      setIsLinking(null);
    }
  });

  const filteredDebts = useMemo(() => {
    return debts.filter(d => activeTab === 'active' ? d.status !== 'CLEARED' : d.status === 'CLEARED');
  }, [debts, activeTab]);

  const availableTrees = useMemo(() => {
    return myTrees.filter(t => 
      t.species.toLowerCase().includes(searchTerm.toLowerCase()) || 
      t.tree_id.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [myTrees, searchTerm]);

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-6 lg:px-12">
      <div className="max-w-7xl mx-auto space-y-10">
        
        {/* Header */}
        <div className="rounded-[2.5rem] bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-8 lg:p-10 text-white shadow-xl flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div>
            <div className="inline-flex items-center gap-2 mb-4 bg-eco-lime text-eco-deep px-3.5 py-1.5 rounded-full">
              <Sprout className="w-4 h-4 text-eco-deep" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em]">Replantation</span>
            </div>
            <h1 className="text-4xl font-bold text-white tracking-tight">Replant & Balance</h1>
            <p className="text-eco-mint mt-2 text-lg max-w-2xl">
              When a tree is cut, we ask that you plant replacement trees to restore its environmental impact. Here you can track and complete that requirement.
            </p>
          </div>

          <div className="flex bg-eco-deep/80 border border-white/15 p-1.5 rounded-2xl shrink-0">
            <button 
              onClick={() => setActiveTab('active')}
              className={`px-8 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'active' ? 'bg-eco-lime text-eco-deep shadow-sm' : 'text-eco-mint hover:text-white'}`}
            >
              Active Debts ({debts.filter(d => d.status !== 'CLEARED').length})
            </button>
            <button 
              onClick={() => setActiveTab('cleared')}
              className={`px-8 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'cleared' ? 'bg-eco-lime text-eco-deep shadow-sm' : 'text-eco-mint hover:text-white'}`}
            >
              Cleared ({debts.filter(d => d.status === 'CLEARED').length})
            </button>
          </div>
        </div>

        {/* Debt Cards Grid */}
        <div className="grid gap-6">
          <AnimatePresence mode="popLayout">
            {filteredDebts.map((debt, index) => (
              <DebtCard 
                key={debt.id} 
                debt={debt} 
                onLink={() => setIsLinking(debt.id)}
                onPlant={() => navigate(`/planttree?debt_id=${debt.id}&is_replacement=true`)}
                onViewCert={() => navigate(`/certificate/${debt.id}`)}
                delay={index * 0.1}
              />
            ))}
          </AnimatePresence>
          {filteredDebts.length === 0 && !debtsLoading && (
            <div className="py-24 text-center bg-eco-bg rounded-3xl border border-dashed border-eco-border shadow-sm">
               {activeTab === 'active' ? (
                 <>
                   <CheckCircle2 className="w-16 h-16 text-eco-link/40 mx-auto mb-4" />
                   <p className="text-eco-ink font-semibold text-lg">No replantation needed right now</p>
                   <p className="text-eco-muted text-sm mt-1 max-w-md mx-auto">You have no pending replantation requirements. If a tree is ever reported as cut, it will appear here.</p>
                 </>
               ) : (
                 <>
                   <Calendar className="w-16 h-16 text-eco-link/40 mx-auto mb-4" />
                   <p className="text-eco-ink font-semibold text-lg">No resolved replantations yet</p>
                   <p className="text-eco-muted text-sm mt-1">Trees you've successfully replanted will appear here.</p>
                 </>
               )}
            </div>
          )}
        </div>

      </div>

      {/* Linking Modal */}
      <AnimatePresence>
        {isLinking && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-eco-ink/50 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-eco-bg border border-eco-border w-full max-w-2xl rounded-[3rem] shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="p-10 border-b border-eco-border flex justify-between items-center bg-eco-tint">
                <div>
                  <h3 className="text-2xl font-black text-eco-ink tracking-tight">Link Replacement Tree</h3>
                  <p className="text-xs font-bold text-eco-muted uppercase tracking-widest mt-1">Choose one of your verified trees</p>
                </div>
                <button onClick={() => setIsLinking(null)} className="w-12 h-12 rounded-2xl bg-eco-bg border border-eco-border flex items-center justify-center hover:bg-eco-bg transition-colors">
                  <Plus className="w-6 h-6 rotate-45 text-eco-muted" />
                </button>
              </div>

              <div className="p-10 flex-1 overflow-y-auto space-y-6">
                <div className="relative">
                  <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-eco-muted" />
                  <input 
                    type="text" 
                    placeholder="Search trees by Species or ID..." 
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full h-16 pl-14 pr-6 bg-eco-bg rounded-2xl border border-eco-border text-eco-ink font-bold placeholder:text-eco-muted focus:border-eco-deep focus:ring-2 ring-eco-deep/15 outline-none transition-all"
                  />
                </div>

                <div className="grid gap-4">
                  {availableTrees.map(tree => (
                    <button 
                      key={tree.id}
                      onClick={() => linkTreeMutation.mutate({ 
                        debtDbId: isLinking, 
                        originalTreeId: debts.find(d => d.id === isLinking)?.original_tree_id,
                        replacementTreeId: tree.tree_id,
                        replacementTokenId: tree.blockchain_token_id,
                        ownerWallet: tree.owner_wallet
                      })}
                      disabled={linkTreeMutation.isLoading}
                      className="flex items-center justify-between p-6 bg-eco-bg border border-eco-border rounded-3xl hover:border-eco-deep hover:shadow-lg transition-all text-left group"
                    >
                      <div className="flex items-center gap-4">
                        <img src={cleanImageUrl(tree.image_url)} className="w-14 h-14 rounded-2xl object-cover" />
                        <div>
                          <p className="text-sm font-black text-eco-ink uppercase">{tree.species}</p>
                          <p className="text-[10px] font-mono text-eco-muted">{tree.tree_id}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <Badge className="bg-eco-tint text-eco-link border border-eco-border uppercase text-[9px] font-black">Verified Asset</Badge>
                        <div className="w-10 h-10 rounded-xl bg-eco-tint text-eco-deep flex items-center justify-center group-hover:bg-eco-lime group-hover:text-eco-deep transition-all">
                          {linkTreeMutation.isLoading ? <Activity className="w-4 h-4 animate-spin" /> : <LinkIcon className="w-4 h-4" />}
                        </div>
                      </div>
                    </button>
                  ))}
                  {availableTrees.length === 0 && (
                    <div className="py-10 text-center text-eco-muted font-black uppercase text-xs tracking-widest">
                      No matching verified trees found.
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

const DebtCard = ({ debt, onLink, onPlant, onViewCert, delay }) => {
  const isCleared = debt.status === 'CLEARED';
  const progress = (debt.trees_verified / debt.trees_needed) * 100;
  
  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay }}
      className={`bg-eco-bg rounded-[3rem] border border-eco-border shadow-sm overflow-hidden group hover:shadow-xl transition-all ${isCleared ? 'opacity-85' : ''}`}
    >
      <div className={`h-2 w-full ${isCleared ? 'bg-eco-link' : 'bg-eco-danger'}`} />
      
      <div className="p-10 space-y-8">
        {/* Header Section */}
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Badge className={`uppercase text-[10px] font-black tracking-widest px-4 py-1.5 ${isCleared ? 'bg-eco-tint text-eco-link border border-eco-border' : 'bg-red-50 text-eco-danger-text border border-eco-danger/30'}`}>
                {isCleared ? 'Completed' : 'Needs replanting'}
              </Badge>
              <span className="text-xs font-mono font-bold text-eco-muted">Original tree: {debt.original_tree_id}</span>
            </div>
            <h3 className="text-3xl font-black text-eco-ink tracking-tight">Replant · {debt.original_tree_id}</h3>
            <div className="flex flex-wrap gap-4">
               <div className="flex items-center gap-2 text-[10px] font-black text-eco-muted uppercase tracking-widest">
                 <Calendar className="w-3.5 h-3.5" />
                 Reported: {new Date(debt.created_at).toLocaleDateString()}
               </div>
               {isCleared && (
                 <div className="flex items-center gap-2 text-[10px] font-black text-eco-link uppercase tracking-widest">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Resolved: {new Date(debt.cleared_at).toLocaleDateString()}
                 </div>
               )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest">Resolution Progress</p>
            <div className="flex items-baseline gap-2">
              <span className="text-5xl font-black text-eco-ink tracking-tighter">{debt.trees_verified}</span>
              <span className="text-lg font-black text-eco-muted">/ {debt.trees_needed}</span>
            </div>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="space-y-3">
          <div className="flex justify-between items-end">
            <div className="flex gap-1.5">
              {[...Array(debt.trees_needed)].map((_, i) => (
                <div key={i} className={`w-4 h-4 rounded-md ${i < debt.trees_verified ? 'bg-eco-link' : i < debt.trees_planted ? 'bg-eco-warn animate-pulse' : 'bg-eco-border'}`} />
              ))}
            </div>
            <span className="text-[10px] font-black text-eco-muted uppercase">Verification Progress ({Math.round(progress)}%)</span>
          </div>
          <div className="h-4 bg-eco-tint rounded-2xl overflow-hidden border border-eco-border relative">
            <motion.div 
              initial={{ width: 0 }}
              animate={{ width: `${progress}%` }}
              className={`h-full ${isCleared ? 'bg-eco-link' : 'bg-eco-danger'} relative z-10`}
            />
            <div className="absolute inset-0 bg-eco-border/20" style={{ backgroundImage: 'linear-gradient(45deg, rgba(255,255,255,.15) 25%, transparent 25%, transparent 50%, rgba(255,255,255,.15) 50%, rgba(255,255,255,.15) 75%, transparent 75%, transparent)', backgroundSize: '1rem 1rem' }} />
          </div>
        </div>

        {/* Replacement Trees List */}
        {debt.replacement_trees?.length > 0 && (
          <div className="space-y-4">
             <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest">Replacement Inventory</p>
             <div className="flex flex-wrap gap-3">
                {debt.replacement_trees.map((rt) => (
                  <div key={rt.id} className="flex items-center gap-2 bg-eco-tint px-4 py-2 rounded-xl border border-eco-border">
                    <Leaf className="w-3 h-3 text-eco-link" />
                    <span className="text-[10px] font-mono font-black text-eco-ink">{rt.tree_id}</span>
                  </div>
                ))}
             </div>
          </div>
        )}

        {/* Action Bar */}
        <div className="pt-8 border-t border-eco-border flex flex-col sm:flex-row items-center justify-between gap-6">
           <div className="flex items-center gap-6">
              <ImpactStat icon={Wind} label="CO2 Restored" value={`${Math.round(debt.environmental_loss?.co2_lost_kg || 0)}kg`} color="sky" />
              <div className="w-px h-8 bg-eco-border" />
              <ImpactStat icon={Droplets} label="O2 Restored" value={`${Math.round(debt.environmental_loss?.oxygen_lost_kg || 0)}kg`} color="emerald" />
           </div>

           <div className="flex items-center gap-4 w-full sm:w-auto">
              {isCleared ? (
                <Button 
                  onClick={onViewCert}
                  className="w-full sm:w-auto h-14 px-10 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-sm flex items-center gap-2"
                >
                  <FileCheck className="w-4 h-4" />
                  View Certificate
                </Button>
              ) : (
                <>
                  <Button 
                    variant="outline"
                    onClick={onLink}
                    className="flex-1 sm:flex-none h-14 px-8 border-eco-border text-eco-ink rounded-2xl font-black uppercase text-[10px] tracking-widest hover:bg-eco-tint transition-all flex items-center gap-2"
                  >
                    <LinkIcon className="w-4 h-4" />
                    Link Existing
                  </Button>
                  <Button 
                    onClick={onPlant}
                    className="flex-1 sm:flex-none h-14 px-10 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-sm flex items-center gap-2"
                  >
                    <Sprout className="w-4 h-4" />
                    Plant New
                  </Button>
                </>
              )}
           </div>
        </div>
      </div>
    </motion.div>
  );
};

const IMPACT_TONES = {
  sky: 'bg-eco-tint text-eco-deep border border-eco-border',
  emerald: 'bg-eco-tint text-eco-link border border-eco-border',
};

const ImpactStat = ({ icon: Icon, label, value, color }) => (
  <div className="flex items-center gap-3">
    <div className={`p-2 rounded-lg ${IMPACT_TONES[color] || IMPACT_TONES.emerald}`}>
      <Icon className="w-4 h-4" />
    </div>
    <div>
      <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest leading-none mb-1">{label}</p>
      <p className="text-sm font-black text-eco-ink leading-none">{value}</p>
    </div>
  </div>
);

