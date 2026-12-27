import React, { useState, useMemo } from 'react';
import API_URL from "../utils/config.js";
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { 
  Check, X, ShieldCheck, TreePine, 
  Calendar, MapPin, Activity, 
  Search, Filter, Globe, History, Users,
  Calculator, Zap, Layers, ChevronRight,
  ClipboardCheck, Clock, FileSearch, Trash2,
  Sprout, Ban, CheckCircle2, Award, ExternalLink, Axe, XCircle
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { verifyTreeOnChain, reportTreeCutOnChain, confirmTreeCutOnChain } from '../utils/web3Service';
import { motion, AnimatePresence } from 'framer-motion';

const cleanImageUrl = (url) => (url && typeof url === 'string' && !url.startsWith('blob:') ? url : '/placeholder-tree.jpg');

const AUDIT_STATUSES = [
  { id: 'PENDING_VERIFICATION',  label: 'Pending Queue',  icon: Clock,         tone: 'amber' },
  { id: 'VERIFIED',              label: 'Verified Trees', icon: CheckCircle2,  tone: 'emerald' },
  { id: 'REJECTED',              label: 'Rejected / Void', icon: Ban,           tone: 'rose'    },
  { id: 'CUT_REPORTS',           label: 'Cut Reports',    icon: Axe,           tone: 'orange'  },
];

const AUDIT_TAB_ICON_TONES = {
  amber: 'text-eco-warn-text',
  emerald: 'text-eco-link',
  rose: 'text-eco-danger-text',
  orange: 'text-eco-warn-text',
};

const HERO_STAT_TONES = {
  amber: 'bg-amber-400/15 text-[#FCD34D] border border-amber-300/30',
  emerald: 'bg-eco-lime text-eco-deep border border-eco-lime',
  orange: 'bg-eco-danger/20 text-[#FDA4AF] border border-eco-danger/40',
};

export default function UnifiedVerificationHub() {
  const queryClient = useQueryClient();
  const [activeStatus, setActiveStatus] = useState('PENDING_VERIFICATION');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedAsset, setSelectedAsset] = useState(null);

  // Fetch All Trees
  const { data: trees = [], isLoading: treesLoading } = useQuery({
    queryKey: ['verification-trees'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees`); 
      return data;
    },
  });

  // Fetch Cut Reports
  const { data: cutReports = [] } = useQuery({
    queryKey: ['cut-reports'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/cut-reports?status=PENDING`);
      return data;
    },
    enabled: activeStatus === 'CUT_REPORTS'
  });

  const verifyTreeMutation = useMutation({
    mutationFn: async ({ id, status, notes, tokenId, absorptionRate, plantedAt }) => {
      // 1. If verifying, do blockchain transaction first and wait for confirmation
      let verificationTxHash;
      if (status === 'VERIFIED' && tokenId) {
        try {
          const carbonScoreInt = Math.round((absorptionRate || 18.5) * 100);
          const plantedAtSeconds = Math.floor(
            new Date(plantedAt || Date.now()).getTime() / 1000
          );
          console.log(`Verifying Tree on-chain. Token: ${tokenId}, Carbon Score (Int): ${carbonScoreInt}`);
          const result = await verifyTreeOnChain(tokenId, carbonScoreInt, plantedAtSeconds);
          verificationTxHash = result.txHash;
        } catch (err) {
          console.error("Blockchain verification failed:", err);
          throw new Error(err.message);
        }
      }

      // 2. Update backend only after the on-chain transaction is confirmed.
      //    The tx hash lets the backend verify the receipt before issuing credits.
      await axios.post(`${API_URL}/api/trees/${id}/verify`, { status, notes, tx_hash: verificationTxHash });
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['verification-trees']);
      setSelectedAsset(null);
    }
  });

  const confirmCutMutation = useMutation({
    mutationFn: async ({ treeId, approved, tokenId, ownerWallet, originalDate }) => {
      // The backend requires the confirmCut transaction hash: it decodes the
      // TreeCutConfirmed + DebtCreated + Frozen events before touching the DB.
      let confirmationTxHash = null;
      if (approved && tokenId) {
        try {
          // Calculate replacements needed on-chain: max(3, ceil(yearsLived / 2))
          const yearsLived = (Date.now() - new Date(originalDate).getTime()) / (1000 * 60 * 60 * 24 * 365);
          const replacementsNeeded = Math.max(3, Math.ceil(yearsLived / 2));

          // confirmCut only accepts a tree in CUT_REPORTED, so report first.
          console.log(`Reporting tree cut on-chain. Token: ${tokenId}`);
          await reportTreeCutOnChain(tokenId);

          console.log(`Confirming tree cut on-chain. Token: ${tokenId}, replacements: ${replacementsNeeded}`);
          const result = await confirmTreeCutOnChain(tokenId, replacementsNeeded);
          confirmationTxHash = result.txHash;

          console.log(`Replantation debt created on-chain. Token: ${tokenId}, Debtor: ${ownerWallet}, Replacements: ${replacementsNeeded}`);
        } catch (err) {
          console.error("Blockchain cut confirmation failed:", err);
          throw new Error(err.message);
        }
      }
      const endpoint = approved ? 'confirm' : 'reject';
      await axios.post(`${API_URL}/api/trees/${treeId}/cut/${endpoint}`, {
        tx_hash: confirmationTxHash,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries(['cut-reports']);
      queryClient.invalidateQueries(['verification-trees']);
      setSelectedAsset(null);
    }
  });

  const displayedItems = useMemo(() => {
    if (activeStatus === 'CUT_REPORTS') {
        return cutReports.filter(r => {
            const searchMatch = (r.tree_id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                                (r.owner_wallet || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                                (r.reason || '').toLowerCase().includes(searchTerm.toLowerCase());
            return searchMatch;
        });
    }

    return trees.filter(t => {
      const statusMatch = t.status === activeStatus;
      const searchMatch = (t.species || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                          (t.tree_id || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                          (t.owner_wallet || '').toLowerCase().includes(searchTerm.toLowerCase());
      return statusMatch && searchMatch;
    });
  }, [activeStatus, trees, cutReports, searchTerm]);

  const getStatusBadge = (status) => {
    const config = {
      PENDING_VERIFICATION: 'bg-amber-50 text-eco-warn-text border-eco-warn/40',
      VERIFIED: 'bg-eco-tint text-eco-link border-eco-border',
      REJECTED: 'bg-red-50 text-eco-danger-text border-eco-danger/30',
      CUT_REPORTED: 'bg-amber-100 text-eco-warn-text border-eco-warn/50',
      CUT_CONFIRMED: 'bg-red-100 text-eco-danger-text border-eco-danger/40',
    };
    return <Badge className={`uppercase text-[9px] font-black tracking-widest ${config[status] || config.PENDING_VERIFICATION}`}>{status.replace('_', ' ')}</Badge>;
  };

  if (treesLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-eco-tint">
        <div className="flex flex-col items-center gap-4">
          <Activity className="w-12 h-12 text-eco-deep animate-pulse" />
          <p className="text-eco-muted font-black uppercase tracking-widest text-[10px]">Synchronizing Audit Protocol...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-8">
      <div className="max-w-[1600px] mx-auto space-y-10">

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-10 rounded-[3rem] shadow-xl text-white">
           <div>
              <div className="inline-flex items-center gap-2 mb-4 bg-eco-lime text-eco-deep px-3.5 py-1.5 rounded-full">
                <ShieldCheck className="w-4 h-4 text-eco-deep" />
                <span className="text-[10px] font-black uppercase tracking-[0.2em]">Tree Lifecycle Verification</span>
              </div>
              <h1 className="text-5xl font-black text-white tracking-tight">Audit Queue</h1>
              <p className="text-eco-mint mt-2 text-lg max-w-2xl">Verify tree registrations to ensure biological integrity and secure carbon sequestration records.</p>
           </div>

           <div className="flex items-center gap-6 flex-wrap">
              <AuditSummaryStat label="Pending" value={trees.filter(t=>t.status==='PENDING_VERIFICATION').length} icon={Clock} color="amber" />
              <div className="h-12 w-px bg-white/15" />
              <AuditSummaryStat label="Verified" value={trees.filter(t=>t.status==='VERIFIED').length} icon={CheckCircle2} color="emerald" />
              <div className="h-12 w-px bg-white/15" />
              <AuditSummaryStat label="Cut Queue" value={cutReports.length} icon={Axe} color="orange" />
           </div>
        </div>

        <div className="flex flex-col xl:flex-row items-center gap-6">
            <div className="flex items-center gap-1 bg-eco-bg border border-eco-border p-1.5 rounded-[2rem] w-full xl:w-auto shadow-sm flex-wrap">
                {AUDIT_STATUSES.map(stat => (
                    <button
                        key={stat.id}
                        onClick={() => setActiveStatus(stat.id)}
                        className={`
                            flex items-center gap-2 px-6 py-2.5 rounded-[1.5rem] transition-all
                            ${activeStatus === stat.id ? 'bg-eco-deep text-eco-lime shadow-sm' : 'text-eco-muted hover:text-eco-ink'}
                        `}
                    >
                        <stat.icon className={`w-3.5 h-3.5 ${activeStatus === stat.id ? 'text-eco-lime' : AUDIT_TAB_ICON_TONES[stat.tone]}`} />
                        <span className="text-[10px] font-black uppercase tracking-wider">{stat.label}</span>
                    </button>
                ))}
            </div>

            <div className="relative flex-1 w-full xl:w-auto">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-4 h-4 text-eco-muted" />
                <Input 
                    placeholder="Search by Tree ID, Species or Wallet..."
                    className="h-16 pl-14 bg-eco-bg border-eco-border focus:bg-eco-bg focus:border-eco-deep focus:ring-2 focus:ring-eco-deep/20 rounded-[2rem] shadow-sm text-sm"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />
            </div>
        </div>

        <div className="bg-eco-bg rounded-[3rem] shadow-sm overflow-hidden border border-eco-border min-h-[500px]">
            <Table>
                <TableHeader>
                    <TableRow className="bg-eco-tint/60 hover:bg-eco-tint/60 border-b border-eco-border">
                        <TableHead className="py-8 pl-12 text-[10px] font-black uppercase tracking-[0.2em] text-eco-muted">Tree Record</TableHead>
                        <TableHead className="text-[10px] font-black uppercase tracking-[0.2em] text-eco-muted">Species & Info</TableHead>
                        <TableHead className="text-[10px] font-black uppercase tracking-[0.2em] text-eco-muted">Owner Wallet</TableHead>
                        <TableHead className="text-[10px] font-black uppercase tracking-[0.2em] text-eco-muted">Metadata</TableHead>
                        <TableHead className="text-[10px] font-black uppercase tracking-[0.2em] text-eco-muted text-right pr-12">Actions</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    <AnimatePresence mode="popLayout">
                        {displayedItems.map((item, i) => (
                            <motion.tr 
                                key={item.id}
                                initial={{ opacity: 0, y: 20 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: i * 0.03 }}
                                className="group hover:bg-eco-tint/40 transition-all border-b border-eco-border/60 last:border-0"
                            >
                                 <TableCell className="py-6 pl-12">
                                    <div className="flex items-center gap-5">
                                        <div className="relative shrink-0">
                                            <img src={cleanImageUrl(activeStatus === 'CUT_REPORTS' ? item.evidence_image_url : item.image_url)} className="w-16 h-16 rounded-2xl object-cover shadow-inner" />
                                        </div>
                                        <div>
                                            <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest mb-1">ID / Ref</p>
                                            <p className="text-xs font-mono font-black text-eco-ink">{item.tree_id || 'Pending'}</p>
                                            <div className="mt-1 flex items-center gap-2">
                                                {getStatusBadge(activeStatus === 'CUT_REPORTS' ? 'CUT_REPORTED' : item.status)}
                                            </div>
                                        </div>
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <div>
                                        {activeStatus === 'CUT_REPORTS' ? (
                                            <>
                                                <p className="text-sm font-black text-eco-ink uppercase">Reason: {item.reason}</p>
                                                <div className="flex items-center gap-1.5 text-eco-muted mt-1">
                                                    <Calendar className="w-3 h-3" />
                                                    <span className="text-[10px] font-bold uppercase truncate max-w-[150px]">Cut: {new Date(item.cut_date).toLocaleDateString()}</span>
                                                </div>
                                            </>
                                        ) : (
                                            <>
                                                <p className="text-sm font-black text-eco-ink uppercase">{item.species}</p>
                                                <div className="flex items-center gap-1.5 text-eco-muted mt-1">
                                                    <MapPin className="w-3 h-3" />
                                                    <span className="text-[10px] font-bold uppercase truncate max-w-[150px]">{item.location}</span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 bg-eco-deep rounded-lg flex items-center justify-center text-eco-lime text-[10px] font-black">
                                            {item.owner_wallet ? item.owner_wallet.slice(2, 4) : 'U'}
                                        </div>
                                        <div>
                                            <p className="text-[10px] text-eco-muted font-mono tracking-tighter">{item.owner_wallet}</p>
                                        </div>
                                    </div>
                                </TableCell>
                                <TableCell>
                                    <div className="space-y-1.5">
                                        {activeStatus === 'CUT_REPORTS' ? (
                                            <div className="flex items-center gap-2">
                                                <History className="w-3 h-3 text-eco-warn-text" />
                                                <span className="text-[10px] font-bold text-eco-muted uppercase italic">"{item.description || 'No description'}"</span>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="flex items-center gap-2">
                                                    <Calendar className="w-3 h-3 text-eco-link" />
                                                    <span className="text-[10px] font-bold text-eco-muted uppercase">Planted: <strong className="text-eco-ink">{new Date(item.planted_at).toLocaleDateString()}</strong></span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <Activity className="w-3 h-3 text-eco-link" />
                                                    <span className="text-[10px] font-bold text-eco-muted uppercase">Health: <strong className="text-eco-ink">{item.health_status}</strong></span>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </TableCell>
                                <TableCell className="pr-12 text-right">
                                    <div className="flex items-center justify-end gap-3">
                                        <Button 
                                            size="sm" 
                                            variant="outline" 
                                            className="h-10 px-5 rounded-xl border-eco-border text-eco-ink text-[10px] font-black uppercase hover:bg-eco-tint transition-all gap-2"
                                            onClick={() => setSelectedAsset(activeStatus === 'CUT_REPORTS' ? { ...item.tree, cut_report: item } : item)}
                                        >
                                            <FileSearch className="w-4 h-4" />
                                            Details
                                        </Button>
                                        
                                        {activeStatus === 'PENDING_VERIFICATION' && (
                                            <div className="flex gap-2">
                                                <button 
                                                    onClick={() => verifyTreeMutation.mutate({
                                                      id: item.id, 
                                                      status: 'VERIFIED', 
                                                      tokenId: item.blockchain_token_id,
                                                      absorptionRate: item.carbon_absorption_rate,
                                                      plantedAt: item.planted_at || item.created_at
                                                    })}
                                                    className="w-10 h-10 bg-eco-lime text-eco-deep rounded-xl flex items-center justify-center hover:bg-eco-deep hover:text-eco-lime transition-all shadow-sm"
                                                    title="Approve"
                                                >
                                                    <Check className="w-5 h-5" />
                                                </button>
                                                <button 
                                                    onClick={() => verifyTreeMutation.mutate({id: item.id, status: 'REJECTED'})}
                                                    className="w-10 h-10 bg-red-50 text-eco-danger-text border border-eco-danger/30 rounded-xl flex items-center justify-center hover:bg-eco-danger hover:text-white transition-all shadow-sm"
                                                    title="Reject"
                                                >
                                                    <X className="w-5 h-5" />
                                                </button>
                                            </div>
                                        )}

                                        {activeStatus === 'CUT_REPORTS' && (
                                            <div className="flex gap-2">
                                                <button 
                                                    onClick={() => confirmCutMutation.mutate({
                                                      treeId: item.tree_id, 
                                                      approved: true,
                                                      tokenId: item.tree?.blockchain_token_id || item.blockchain_token_id,
                                                      ownerWallet: item.owner_wallet,
                                                      originalDate: item.tree?.planted_at || item.planted_at
                                                    })}
                                                    className="w-10 h-10 bg-amber-100 text-eco-warn-text border border-eco-warn/40 rounded-xl flex items-center justify-center hover:bg-eco-deep hover:text-eco-lime transition-all shadow-sm"
                                                    title="Confirm Cut"
                                                >
                                                    <Check className="w-5 h-5" />
                                                </button>
                                                <button 
                                                    onClick={() => confirmCutMutation.mutate({treeId: item.tree_id, approved: false})}
                                                    className="w-10 h-10 bg-eco-bg text-eco-muted border border-eco-border rounded-xl flex items-center justify-center hover:bg-eco-deep hover:text-white transition-all shadow-sm"
                                                    title="Reject Report"
                                                >
                                                    <XCircle className="w-5 h-5" />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </TableCell>
                            </motion.tr>
                        ))}
                    </AnimatePresence>

                    {displayedItems.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={5} className="py-40 text-center">
                                <div className="flex flex-col items-center gap-6">
                                    <ClipboardCheck className="w-20 h-20 text-eco-muted/40" />
                                    <div>
                                        <p className="text-xl font-black text-eco-ink uppercase tracking-widest">Registry Clear</p>
                                        <p className="text-sm font-bold text-eco-muted uppercase mt-1">No trees found in this status</p>
                                    </div>
                                </div>
                            </TableCell>
                        </TableRow>
                    )}
                </TableBody>
            </Table>
        </div>

        {/* ── Asset Evidence Modal ─────────────────────────── */}
        <AnimatePresence>
          {selectedAsset && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 flex items-center justify-center bg-eco-ink/60 backdrop-blur-md p-4"
              onClick={() => setSelectedAsset(null)}
            >
              <motion.div 
                initial={{ scale: 0.9, y: 30 }}
                animate={{ scale: 1, y: 0 }}
                className="bg-eco-bg rounded-[3rem] w-full max-w-5xl max-h-[90vh] overflow-hidden shadow-2xl flex flex-col border border-eco-border"
                onClick={e => e.stopPropagation()}
              >
                 <div className="flex-1 overflow-y-auto">
                    <div className="relative h-48 bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep overflow-hidden">
                        <div className="relative z-20 p-12 flex items-end justify-between h-full">
                            <div>
                                <Badge className="bg-eco-lime text-eco-deep border-0 mb-3 px-4 py-1.5 text-[10px] font-black uppercase tracking-widest">Verification Audit</Badge>
                                <h2 className="text-4xl font-black text-white capitalize">{selectedAsset.species}</h2>
                                <p className="text-eco-mint font-mono text-xs mt-1">Registry Ref: {selectedAsset.tree_id}</p>
                            </div>
                            <button onClick={() => setSelectedAsset(null)} className="p-4 bg-white/10 backdrop-blur-md rounded-2xl text-white hover:bg-eco-lime hover:text-eco-deep transition-all border border-white/20">
                                <X className="w-6 h-6" />
                            </button>
                        </div>
                    </div>

                    <div className="p-12">
                        <div className="grid lg:grid-cols-5 gap-12">
                            <div className="lg:col-span-2 space-y-8">
                                <div className="relative rounded-[2.5rem] overflow-hidden shadow-2xl group border-4 border-white">
                                    <img src={cleanImageUrl(selectedAsset.cut_report ? selectedAsset.cut_report.evidence_image_url : selectedAsset.image_url)} className="w-full aspect-[4/5] object-cover" />
                                    {selectedAsset.cut_report && (
                                        <div className="absolute top-4 right-4 bg-amber-100 text-eco-warn-text border border-eco-warn/50 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest shadow-xl">
                                            Cut Evidence
                                        </div>
                                    )}
                                </div>
                                {selectedAsset.cut_report && (
                                    <div className="relative rounded-[2rem] overflow-hidden shadow-lg group border-2 border-eco-border opacity-80">
                                        <img src={cleanImageUrl(selectedAsset.image_url)} className="w-full aspect-video object-cover" />
                                        <div className="absolute inset-0 bg-eco-ink/50 flex items-center justify-center">
                                            <p className="text-white text-[10px] font-black uppercase tracking-widest">Original Record</p>
                                        </div>
                                    </div>
                                )}
                                <div className="mt-6 p-6 bg-eco-tint rounded-3xl border border-eco-border flex items-center gap-4">
                                    <Globe className="w-10 h-10 text-eco-link shrink-0" />
                                    <div className="min-w-0">
                                        <p className="text-[9px] font-black text-eco-muted uppercase mb-1">IPFS CID</p>
                                        <p className="text-[10px] font-mono text-eco-ink truncate">{selectedAsset.ipfs_hash || 'Pending'}</p>
                                    </div>
                                </div>
                            </div>

                            <div className="lg:col-span-3 space-y-10">
                                <div className="grid grid-cols-2 gap-6">
                                    <DetailBox label="Species" value={selectedAsset.species} icon={TreePine} />
                                    <DetailBox label="Nickname" value={selectedAsset.nickname || 'N/A'} icon={Award} />
                                    <DetailBox label="Location" value={selectedAsset.location} icon={MapPin} />
                                    <DetailBox label="Coordinates" value={`${selectedAsset.latitude}, ${selectedAsset.longitude}`} icon={Globe} />
                                    <DetailBox label="Planting Date" value={new Date(selectedAsset.planted_at).toLocaleDateString()} icon={Calendar} />
                                    <DetailBox label="Estimated Age" value={`${selectedAsset.age} Years`} icon={Clock} />
                                    <DetailBox label="Health Status" value={selectedAsset.health_status} icon={Activity} />
                                    <DetailBox label="Owner Wallet" value={selectedAsset.owner_wallet?.slice(0, 10) + '...'} icon={Users} />
                                </div>

                                {selectedAsset.status === 'PENDING_VERIFICATION' && (
                                    <div className="pt-10 border-t border-eco-border flex flex-col sm:flex-row gap-4">
                                        <Button 
                                            onClick={() => verifyTreeMutation.mutate({
                                              id: selectedAsset.id, 
                                              status: 'VERIFIED',
                                              tokenId: selectedAsset.blockchain_token_id,
                                              absorptionRate: selectedAsset.carbon_absorption_rate,
                                              plantedAt: selectedAsset.planted_at || selectedAsset.created_at
                                            })}
                                            className="flex-1 h-16 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] shadow-sm"
                                        >
                                            Approve Asset
                                        </Button>
                                        <Button 
                                            variant="destructive"
                                            className="flex-1 h-16 rounded-2xl text-[10px] font-black uppercase tracking-[0.1em] shadow-sm"
                                            onClick={() => verifyTreeMutation.mutate({id: selectedAsset.id, status: 'REJECTED'})}
                                        >
                                            Reject Asset
                                        </Button>
                                    </div>
                                )}

                                {selectedAsset.cut_report && selectedAsset.cut_report.status === 'PENDING' && (
                                    <div className="pt-10 border-t border-eco-border flex flex-col sm:flex-row gap-4">
                                        <Button 
                                            onClick={() => confirmCutMutation.mutate({
                                              treeId: selectedAsset.tree_id, 
                                              approved: true,
                                              tokenId: selectedAsset.blockchain_token_id || selectedAsset.tree?.blockchain_token_id,
                                              ownerWallet: selectedAsset.owner_wallet || selectedAsset.cut_report.owner_wallet,
                                              originalDate: selectedAsset.planted_at || selectedAsset.tree?.planted_at
                                            })}
                                            className="flex-1 h-16 bg-amber-100 hover:bg-amber-200 text-eco-warn-text border border-eco-warn/50 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] shadow-sm"
                                        >
                                            Confirm Cut
                                        </Button>
                                        <Button 
                                            variant="outline"
                                            className="flex-1 h-16 rounded-2xl text-[10px] font-black uppercase tracking-[0.1em] border-eco-border text-eco-ink hover:bg-eco-tint"
                                            onClick={() => confirmCutMutation.mutate({treeId: selectedAsset.tree_id, approved: false})}
                                        >
                                            Reject Report
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                 </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

      </div>
    </div>
  );
}

const AuditSummaryStat = ({ label, value, icon: Icon, color }) => (
    <div className="flex items-center gap-4">
        <div className={`p-3 rounded-2xl ${HERO_STAT_TONES[color] || HERO_STAT_TONES.emerald}`}>
            <Icon className="w-5 h-5" />
        </div>
        <div>
            <p className="text-[10px] font-black text-eco-mint uppercase tracking-widest leading-none mb-1">{label}</p>
            <p className="text-xl font-black text-white tabular-nums leading-none">{value}</p>
        </div>
    </div>
);

const DetailBox = ({ label, value, icon: Icon }) => (
    <div className="bg-eco-tint p-6 rounded-3xl border border-eco-border">
        <div className="flex items-center gap-2 mb-2">
            <Icon className="w-3.5 h-3.5 text-eco-link" />
            <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest">{label}</p>
        </div>
        <p className="text-sm font-black text-eco-ink truncate">{value}</p>
    </div>
);
