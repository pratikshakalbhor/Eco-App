import React from 'react';
import { useNavigate } from 'react-router-dom';
import API_URL from '../utils/config.js';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';

// Minimal public explorer placeholder (Phase 1).
//
// Phase 2 replaces this with the real tree map + stat bento grid backed by
// GET /api/trees/all, /api/trees/stats, /api/environment/stats and
// /api/activity/recent. No wallet is required here.
export default function ExplorePage() {
  const navigate = useNavigate();
  const { data: stats, isLoading, error } = useQuery({
    queryKey: ['explore-stats'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/stats`);
      return data;
    },
    retry: 1,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen bg-eco-bg flex items-center justify-center">
        <div className="text-eco-deep font-semibold tracking-widest uppercase text-sm">
          Loading EcoChain
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-6 lg:px-12">
      <div className="max-w-3xl mx-auto">
        <div className="rounded-3xl bg-eco-deep p-10 lg:p-16 text-white shadow-xl">
          <h2 className="text-3xl lg:text-5xl font-black tracking-tight mb-4">
            Tree map
          </h2>
          <p className="text-eco-mint font-medium text-lg max-w-lg mb-8">
            Public view of verified trees and replantation progress on Sepolia.
          </p>
          <p className="text-eco-mint/70 text-sm mb-6">
            {error
              ? `Explorer backend not reachable (${error.message}). Retry below.`
              : 'Explorer map coming in Phase 2.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              onClick={() => navigate('/login')}
              className="flex items-center justify-center gap-2 px-8 py-4 bg-eco-lime text-eco-deep font-black rounded-3xl uppercase tracking-widest text-sm hover:bg-eco-lime/90 transition"
            >
              Launch app
            </button>
            <button
              onClick={() => window.location.reload()}
              className="flex items-center justify-center gap-2 px-8 py-4 bg-eco-bg border border-eco-deep text-eco-deep font-black rounded-3xl uppercase tracking-widest text-sm hover:bg-eco-deep-hover transition"
            >
              Retry
            </button>
          </div>
          {stats && (
            <div className="mt-8 flex gap-4 lg:gap-6 text-xs font-bold text-eco-deep/60 uppercase tracking-widest">
              <span>Verified trees: {stats.verified ?? '—'}</span>
              <span>Registered: {stats.total ?? '—'}</span>
              <span>Active debts: {stats.debts_active ?? '—'}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
