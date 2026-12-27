import React from 'react';
import { motion } from 'framer-motion';
import { TreePine, User, ArrowUpRight, Leaf, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

export default function ListingCard({ listing, onBuy, isOwnListing }) {
  const availableCredits = listing.credits_total - listing.credits_sold;
  
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={`bg-eco-bg rounded-[2.5rem] p-8 border border-eco-border shadow-sm hover:shadow-xl transition-all group relative overflow-hidden ${isOwnListing ? 'ring-2 ring-eco-lime' : ''}`}
    >
      {isOwnListing && (
        <div className="absolute top-0 right-0 bg-eco-lime text-eco-deep px-6 py-1.5 rounded-bl-3xl text-[9px] font-black uppercase tracking-widest">
            Your Listing
        </div>
      )}

      <div className="space-y-6">
        <div className="flex justify-between items-start">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-eco-tint border border-eco-border rounded-2xl flex items-center justify-center text-eco-link">
              <TreePine className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-xl font-black text-eco-ink tracking-tight uppercase">{listing.species} Credits</h3>
              <div className="flex items-center gap-1.5 text-eco-muted mt-0.5">
                <User className="w-3 h-3" />
                <span className="text-[10px] font-mono leading-none">{listing.seller_wallet.slice(0, 6)}...{listing.seller_wallet.slice(-4)}</span>
              </div>
            </div>
          </div>
          <Badge className="bg-eco-deep text-eco-lime border-eco-deep-hover px-4 py-1.5 rounded-xl uppercase text-[9px] font-black">
            Verified Tree
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div className="bg-eco-tint p-4 rounded-2xl border border-eco-border">
             <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest mb-1">Available</p>
             <p className="text-xl font-black text-eco-ink tabular-nums">{availableCredits.toFixed(3)} <span className="text-[10px] text-eco-muted uppercase">cr</span></p>
          </div>
          <div className="bg-eco-tint p-4 rounded-2xl border border-eco-border">
             <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest mb-1">Price / Credit</p>
             <p className="text-xl font-black text-eco-link tabular-nums">₹{listing.price_per_credit}</p>
          </div>
        </div>

        <div className="pt-4 flex items-center justify-between border-t border-eco-border">
           <div>
              <p className="text-[9px] font-black text-eco-muted uppercase tracking-[0.2em] mb-1">Impact Rating</p>
              <div className="flex items-center gap-1">
                 {[...Array(5)].map((_, i) => (
                    <Leaf key={i} className={`w-3 h-3 ${i < 4 ? 'text-eco-link fill-eco-link' : 'text-eco-border'}`} />
                 ))}
              </div>
           </div>
           
           <Button 
             onClick={() => onBuy(listing)}
             disabled={isOwnListing}
             className={`h-12 px-8 rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 transition-all shadow-sm ${
               isOwnListing 
               ? 'bg-eco-bg text-eco-muted border border-eco-border cursor-not-allowed shadow-none' 
               : 'bg-eco-lime text-eco-deep hover:bg-eco-lime/90'
             }`}
           >
             {isOwnListing ? 'Own Asset' : 'Purchase'}
             <ArrowUpRight className="w-4 h-4" />
           </Button>
        </div>
      </div>
    </motion.div>
  );
}
