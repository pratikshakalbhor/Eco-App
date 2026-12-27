import React, { useState, useMemo } from 'react';
import API_URL from "../utils/config.js";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { 
  ShoppingBag, History, Tag, Search, 
  Filter, TrendingUp, BarChart3, Globe,
  Activity, ArrowUpRight, Zap, Info,
  Plus
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/authContext';

import ListingCard from '@/components/marketplace/ListingCard';
import BuyModal from '@/components/marketplace/BuyModal';
import CreateListingModal from '@/components/marketplace/CreateListingModal';
import TransactionRow from '@/components/marketplace/TransactionRow';
import CreditBalanceCard from '@/components/marketplace/CreditBalanceCard';

export default function Marketplace() {
  const [activeTab, setActiveTab] = useState('browse'); // browse | my-listings | history
  const [activeBuy, setActiveBuy] = useState(null);
  const [isListingModalOpen, setIsListingModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [speciesFilter] = useState('All');
  
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: listings = [], isLoading: listingsLoading } = useQuery({
    queryKey: ['marketplace-listings', speciesFilter],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/marketplace/listings`, {
        params: { status: 'ACTIVE', species: speciesFilter }
      });
      return data;
    },
    enabled: !!user
  });

  const { data: myTransactions = [] } = useQuery({
    queryKey: ['my-transactions'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/marketplace/transactions`);
      return data;
    },
    enabled: !!user
  });

  const { data: balance } = useQuery({
    queryKey: ['credit-balance'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/credits/balance`);
      return data;
    },
    enabled: !!user
  });

  const { data: stats } = useQuery({
    queryKey: ['marketplace-stats'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/marketplace/stats`);
      return data;
    },
    enabled: !!user
  });

  const filteredListings = useMemo(() => {
    return listings.filter(l => 
        l.species.toLowerCase().includes(searchTerm.toLowerCase()) ||
        l.tree_id.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [listings, searchTerm]);

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-6 lg:px-12">
      <div className="max-w-7xl mx-auto space-y-12">
        
        {/* Header Section */}
        <div className="rounded-[2.5rem] bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-8 lg:p-10 text-white shadow-xl flex flex-col lg:flex-row lg:items-end justify-between gap-8">
            <div className="space-y-4">
                <div className="inline-flex items-center gap-2 bg-eco-lime text-eco-deep px-3.5 py-1.5 rounded-full">
                    <ShoppingBag className="w-4 h-4 text-eco-deep" />
                    <span className="text-[10px] font-black uppercase tracking-[0.2em]">Marketplace</span>
                </div>
                <h1 className="text-4xl font-bold text-white tracking-tight">Buy & Sell Carbon Credits</h1>
                <p className="text-eco-mint font-medium text-lg max-w-xl">Trade verified carbon credits with other users. Selling supports reforestation; buying lets you offset your own footprint.</p>
            </div>

            <div className="flex bg-eco-deep/80 p-1.5 rounded-[1.5rem] border border-white/15 shadow-sm shrink-0">
                <TabButton active={activeTab === 'browse'} onClick={() => setActiveTab('browse')} icon={Globe} label="Browse" />
                <TabButton active={activeTab === 'my-listings'} onClick={() => setActiveTab('my-listings')} icon={Tag} label="My Listings" />
                <TabButton active={activeTab === 'history'} onClick={() => setActiveTab('history')} icon={History} label="History" />
            </div>
        </div>

        {/* Global Balance Widget */}
        <CreditBalanceCard balance={balance} />

        {/* Market Stats Bar */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            <StatSmall label="Market Price" value={`₹${stats?.avg_price?.toFixed(0) || '700'}/credit`} icon={TrendingUp} color="emerald" />
            <StatSmall label="Traded (24h)" value={`${stats?.volume_24h?.toFixed(2) || '0.00'}`} icon={Activity} color="sky" />
            <StatSmall label="Active Listings" value={stats?.active_listings || '0'} icon={Zap} color="amber" />
            <StatSmall label="Your Credits Value" value={`₹${((balance?.available || 0) * 700).toLocaleString()}`} icon={BarChart3} color="emerald" />
        </div>

        {/* Sub-Header & Controls */}
        <div className="flex flex-col md:flex-row justify-between gap-6 items-center pt-8 border-t border-eco-border">
            <div className="relative w-full md:w-96">
                <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-eco-muted" />
                <input 
                    type="text" 
                    placeholder="Search credits by species..." 
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full h-16 pl-14 pr-8 bg-eco-bg rounded-2xl border border-eco-border focus:ring-4 ring-eco-deep/10 focus:border-eco-deep transition-all font-bold text-eco-ink outline-none"
                />
            </div>
            
            <div className="flex items-center gap-4 w-full md:w-auto">
                <Button 
                    variant="outline" 
                    className="h-16 px-8 rounded-2xl border-eco-border bg-eco-bg gap-3 font-black uppercase text-[10px] tracking-widest text-eco-ink hover:bg-eco-tint"
                >
                    <Filter className="w-4 h-4" />
                    Filters
                </Button>
                <Button 
                    onClick={() => setIsListingModalOpen(true)}
                    className="flex-1 md:flex-none h-16 px-10 bg-eco-lime hover:bg-eco-lime/90 text-eco-deep rounded-2xl font-black uppercase text-[10px] tracking-widest shadow-sm gap-3"
                >
                    <Plus className="w-5 h-5" />
                    Create Listing
                </Button>
            </div>
        </div>

        {/* Main Content Area */}
        <AnimatePresence mode="wait">
            {activeTab === 'browse' && (
                <motion.div 
                    key="browse"
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8"
                >
                    {filteredListings.map(listing => (
                        <ListingCard 
                            key={listing.id} 
                            listing={listing} 
                            onBuy={setActiveBuy}
                            isOwnListing={listing.seller_wallet.toLowerCase() === user?.walletAddress?.toLowerCase()}
                        />
                    ))}
                    {filteredListings.length === 0 && !listingsLoading && (
                        <EmptyState message="No active listings found for your search." />
                    )}
                </motion.div>
            )}

            {activeTab === 'my-listings' && (
                <motion.div 
                    key="my-listings"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="space-y-6"
                >
                    <h3 className="text-sm font-black uppercase text-eco-muted tracking-widest px-2">My Listings</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                        {listings.filter(l => l.seller_wallet.toLowerCase() === user?.walletAddress?.toLowerCase()).map(listing => (
                            <ListingCard key={listing.id} listing={listing} onBuy={() => {}} isOwnListing={true} />
                        ))}
                    </div>
                </motion.div>
            )}

            {activeTab === 'history' && (
                <motion.div 
                    key="history"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="bg-eco-bg rounded-[3rem] p-10 border border-eco-border shadow-sm"
                >
                    <div className="flex justify-between items-center mb-10">
                        <h3 className="text-2xl font-black text-eco-ink tracking-tight">Your Transactions</h3>
                        <Button variant="ghost" className="text-eco-link hover:text-eco-deep font-bold flex items-center gap-2">
                            Download CSV <ArrowUpRight className="w-4 h-4" />
                        </Button>
                    </div>
                    <div className="space-y-4">
                        {myTransactions.map((tx, idx) => (
                            <TransactionRow 
                                key={tx.id} 
                                tx={tx} 
                                wallet={user?.walletAddress} 
                                delay={idx * 0.05} 
                            />
                        ))}
                        {myTransactions.length === 0 && (
                            <EmptyState message="No transactions recorded yet." />
                        )}
                    </div>
                </motion.div>
            )}
        </AnimatePresence>

      </div>

      {/* Modals */}
      <AnimatePresence>
        {activeBuy && (
          <BuyModal 
            listing={activeBuy} 
            onClose={() => setActiveBuy(null)} 
            onSuccess={() => {
                setActiveBuy(null);
                queryClient.invalidateQueries(['marketplace-listings']);
                queryClient.invalidateQueries(['credit-balance']);
                queryClient.invalidateQueries(['my-transactions']);
            }}
          />
        )}
        {isListingModalOpen && (
          <CreateListingModal 
            onClose={() => setIsListingModalOpen(false)} 
            onSuccess={() => {
                setIsListingModalOpen(false);
                queryClient.invalidateQueries(['marketplace-listings']);
                queryClient.invalidateQueries(['credit-balance']);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

const TabButton = ({ active, onClick, icon: Icon, label }) => (
    <button 
        onClick={onClick}
        className={`flex items-center gap-3 px-8 py-3.5 rounded-2xl text-[10px] font-black uppercase tracking-[0.1em] transition-all ${active ? 'bg-eco-lime text-eco-deep shadow-sm' : 'text-eco-mint hover:text-white'}`}
    >
        <Icon className={`w-4 h-4 ${active ? 'text-eco-deep' : 'text-eco-mint'}`} />
        {label}
    </button>
);

const STAT_TONES = {
  emerald: 'bg-eco-tint text-eco-link border border-eco-border',
  sky: 'bg-eco-deep text-eco-lime',
  amber: 'bg-amber-50 text-eco-warn-text border border-eco-warn/30',
};

const StatSmall = ({ label, value, icon: Icon, color }) => (
    <div className="bg-eco-bg p-6 rounded-3xl border border-eco-border shadow-sm flex items-center gap-4 group hover:border-eco-link/40 transition-all">
        <div className={`w-12 h-12 ${STAT_TONES[color] || STAT_TONES.emerald} rounded-2xl flex items-center justify-center group-hover:scale-110 transition-transform`}>
            <Icon className="w-5 h-5" />
        </div>
        <div>
            <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest mb-1">{label}</p>
            <p className="text-lg font-black text-eco-ink tabular-nums">{value}</p>
        </div>
    </div>
);

const EmptyState = ({ message }) => (
    <div className="py-24 text-center w-full col-span-full">
        <div className="w-16 h-16 bg-eco-tint border border-eco-border rounded-full flex items-center justify-center mx-auto mb-6">
            <Info className="w-8 h-8 text-eco-link" />
        </div>
        <p className="text-eco-muted font-bold uppercase text-xs tracking-widest">{message}</p>
    </div>
);
