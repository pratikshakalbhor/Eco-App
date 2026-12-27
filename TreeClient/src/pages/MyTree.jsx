import React, { useState, useMemo } from 'react';
import API_URL from "../utils/config.js";
import { useQuery } from '@tanstack/react-query';
import {
  TreePine, Search, Plus, ShieldCheck, Clock, AlertCircle, MapPin, Sprout
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { cleanImageUrl } from '../utils/imageUtils';

// Simple, beginner-friendly statuses.
const STATUS_CONFIG = {
  PENDING_VERIFICATION: { text: 'Awaiting Verification', dot: 'bg-eco-warn', icon: Clock, ring: 'text-eco-warn-text bg-amber-50 border-eco-warn/40' },
  VERIFIED:             { text: 'Verified',             dot: 'bg-eco-link', icon: ShieldCheck, ring: 'text-eco-link bg-eco-tint border-eco-border' },
  REJECTED:             { text: 'Needs Attention',      dot: 'bg-eco-danger', icon: AlertCircle, ring: 'text-eco-danger-text bg-red-50 border-eco-danger/30' },
  CUT_REPORTED:         { text: 'Needs Attention',      dot: 'bg-eco-warn', icon: AlertCircle, ring: 'text-eco-warn-text bg-amber-50 border-eco-warn/50' },
  CUT_CONFIRMED:        { text: 'Needs Attention',      dot: 'bg-eco-danger', icon: AlertCircle, ring: 'text-eco-danger-text bg-red-100 border-eco-danger/40' },
};

export default function RedesignedMyTrees() {
  const navigate = useNavigate();
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('all');

  const { data: trees = [], isLoading } = useQuery({
    queryKey: ['my-trees'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/my`);
      return Array.isArray(data) ? data : [];
    },
  });

  const stats = useMemo(() => {
    const verified = trees.filter(t => t.status === 'VERIFIED').length;
    const pending = trees.filter(t => t.status === 'PENDING_VERIFICATION').length;
    const attention = trees.filter(t => ['CUT_REPORTED', 'CUT_CONFIRMED', 'REJECTED'].includes(t.status)).length;
    return { total: trees.length, verified, pending, attention };
  }, [trees]);

  const filteredTrees = useMemo(() => {
    return trees
      .filter(t => {
        const matchesSearch = (t.species || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                             (t.location || '').toLowerCase().includes(searchTerm.toLowerCase());
        const matchesFilter = activeFilter === 'all' || t.status === activeFilter;
        return matchesSearch && matchesFilter;
      })
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [trees, searchTerm, activeFilter]);

  return (
    <div className="min-h-screen bg-eco-tint py-10 px-6 lg:px-12">
      <div className="max-w-6xl mx-auto space-y-8">

        <div className="rounded-3xl bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-8 text-white shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <span className="inline-block px-3 py-1 rounded-full bg-eco-lime text-eco-deep text-xs font-semibold mb-3">
              Forest Registry
            </span>
            <h1 className="text-3xl font-bold text-white">My Trees</h1>
            <p className="text-eco-mint mt-1">Track and manage all the trees you've registered.</p>
          </div>
          <Button
            onClick={() => navigate('/planttree')}
            className="h-12 px-6 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-xl font-semibold gap-2 shadow-sm shrink-0"
          >
            <Plus className="w-5 h-5" /> Plant a Tree
          </Button>
        </div>

        {/* Simple summary */}
        <div className="grid grid-cols-3 gap-4 max-w-md">
          <SummaryStat label="All" value={stats.total} tone="text-eco-ink" />
          <SummaryStat label="Verified" value={stats.verified} tone="text-eco-link" />
          <SummaryStat label="Need attention" value={stats.attention} tone="text-eco-danger-text" />
        </div>

        {/* Controls */}
        <div className="flex flex-col md:flex-row items-center justify-between gap-4 bg-eco-bg p-4 rounded-2xl shadow-sm border border-eco-border">
          <div className="relative flex-1 max-w-md w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-eco-muted" />
            <Input
              placeholder="Search by species or location..."
              className="pl-12 h-12 bg-eco-bg border-eco-border focus:border-eco-deep rounded-xl"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2 bg-eco-tint p-1 rounded-xl border border-eco-border flex-wrap">
            {['all', 'PENDING_VERIFICATION', 'VERIFIED', 'REJECTED', 'CUT_CONFIRMED'].map(f => (
              <button
                key={f}
                onClick={() => setActiveFilter(f)}
                className={`px-4 py-2 rounded-lg text-xs font-medium transition-all ${activeFilter === f ? 'bg-eco-deep text-eco-lime shadow-sm' : 'text-eco-muted hover:text-eco-ink'}`}
              >
                {f === 'all' ? 'All' : f === 'CUT_CONFIRMED' ? 'Needs attention' : f.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="bg-eco-bg rounded-2xl h-80 animate-pulse border border-eco-border" />
            ))}
          </div>
        ) : filteredTrees.length === 0 ? (
          <div className="bg-eco-bg rounded-3xl p-16 text-center border border-eco-border shadow-sm">
            <div className="w-20 h-20 bg-eco-tint border border-eco-border rounded-full flex items-center justify-center mx-auto mb-5">
              <TreePine className="w-10 h-10 text-eco-deep" />
            </div>
            <h2 className="text-2xl font-bold text-eco-ink mb-2">
              {trees.length === 0 ? "You haven't registered a tree yet" : "No trees found"}
            </h2>
            <p className="text-eco-muted mb-6 max-w-md mx-auto">
              {trees.length === 0
                ? "Start by registering your first planted tree. Once submitted, you can track its verification and environmental impact here."
                : "Try a different search or filter."}
            </p>
            {trees.length === 0 && (
              <Button
                onClick={() => navigate('/planttree')}
                className="rounded-xl bg-eco-lime hover:bg-eco-lime/90 text-eco-deep h-12 px-8 font-semibold"
              >
                Plant Your First Tree
              </Button>
            )}
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredTrees.map((tree, i) => (
              <TreeCard key={tree.id} tree={tree} index={i} onClick={() => navigate(`/tree/${tree.tree_id || tree.id}`)} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const SummaryStat = ({ label, value, tone }) => (
  <div className="bg-eco-bg rounded-2xl p-4 shadow-sm border border-eco-border">
    <p className={`text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
    <p className="text-xs text-eco-muted">{label}</p>
  </div>
);

const TreeCard = ({ tree, onClick }) => {
  const status = STATUS_CONFIG[tree.status] || STATUS_CONFIG.PENDING_VERIFICATION;
  return (
    <button
      onClick={onClick}
      className="group bg-eco-bg rounded-2xl overflow-hidden border border-eco-border shadow-sm hover:shadow-md transition text-left"
    >
      <div className="relative h-44 overflow-hidden">
        <img src={cleanImageUrl(tree.image_url)} alt={tree.species} className="w-full h-full object-cover group-hover:scale-105 transition duration-300" />
        <span className={`absolute top-3 left-3 text-xs font-medium px-2.5 py-1 rounded-full border ${status.ring}`}>
          {status.text}
        </span>
        {tree.is_replacement && (
          <span className="absolute top-3 right-3 bg-eco-deep text-eco-lime text-[10px] font-medium px-2 py-0.5 rounded-full flex items-center gap-1">
            <Sprout className="w-3 h-3" /> Replacement
          </span>
        )}
      </div>
      <div className="p-4">
        <div className="flex items-center justify-between mb-1">
          <h3 className="font-semibold text-eco-ink">{tree.species}</h3>
          {tree.nickname && <Badge className="bg-eco-tint text-eco-link border-eco-border text-xs capitalize">"{tree.nickname}"</Badge>}
        </div>
        <div className="space-y-1 mt-2 text-sm text-eco-muted">
          <p className="flex items-center gap-1.5"><MapPin className="w-4 h-4 text-eco-muted" /> {tree.location || 'Location pending'}</p>
          <p className="flex items-center gap-1.5"><Clock className="w-4 h-4 text-eco-muted" /> Planted {new Date(tree.planted_at).toLocaleDateString()}</p>
          <p className="flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-eco-muted" /> {tree.health_status || '—'}</p>
        </div>
        <div className="mt-4 pt-3 border-t border-eco-border flex items-center justify-between">
          <span className="text-sm font-medium text-eco-link">View Tree</span>
          <span className="text-sm text-eco-muted group-hover:text-eco-deep transition">→</span>
        </div>
      </div>
    </button>
  );
};
