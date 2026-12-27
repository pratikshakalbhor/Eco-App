import React from 'react';
import { motion } from 'framer-motion';
import { TreePine, Calendar, MapPin, Award, CheckCircle, Clock, Scissors, Activity } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';

const statusColors = {
  pending:  'bg-amber-50 text-eco-warn-text border-eco-warn/40',
  approved: 'bg-eco-deep text-eco-lime border-eco-deep-hover',
  rejected: 'bg-red-50 text-eco-danger-text border-eco-danger/40',
  planted:  'bg-eco-tint text-eco-ink border-eco-border',
  growing:  'bg-eco-tint text-eco-link border-eco-border',
  mature:   'bg-eco-deep-hover text-white border-eco-deep',
  verified: 'bg-eco-deep text-eco-lime border-eco-deep-hover',
  archived: 'bg-eco-bg text-eco-muted border-eco-border',
};

export default function TreeCard({ tree, onClick, index = 0 }) {
  const plantedDate = tree.planted_at || tree.planted_date;

  const ageDays = plantedDate ? Math.floor((new Date() - new Date(plantedDate)) / (1000 * 60 * 60 * 24)) : 0;
  const ageMonths = Math.floor(ageDays / 30);
  const ageString = ageDays < 30 ? `${ageDays} days` : `${ageMonths} months`;

  const oxygenGen = (tree.carbon_absorption_rate * 1.5).toFixed(1);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ delay: index * 0.1 }}
      whileHover={{ scale: 1.03, y: -5 }}
      onClick={onClick}
      className="bg-eco-bg rounded-2xl overflow-hidden shadow-lg hover:shadow-2xl transition-all cursor-pointer border border-eco-border"
    >
      {/* Tree Image */}
      <div className="relative h-48 bg-gradient-to-br from-eco-deep to-eco-deep-hover">
        {tree.photo_url ? (
          <img
            src={tree.photo_url}
            alt={tree.species}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <TreePine className="w-20 h-20 text-white/80" />
          </div>
        )}

        {/* NFT Badge */}
        {tree.blockchain_token_id && !tree.blockchain_token_id.startsWith('pending-') && (
          <div className="absolute top-3 right-3">
            <motion.div
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              className="bg-eco-deep text-eco-lime border border-eco-lime/40 px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1 shadow-lg"
            >
              <Award className="w-3 h-3" />
              NFT #{tree.blockchain_token_id?.slice(-6)}
            </motion.div>
          </div>
        )}

        {/* Status Badge */}
        <div className="absolute top-3 left-3">
          <Badge className={`${statusColors[tree.status] || statusColors.pending} border font-semibold capitalize`}>
            {tree.status}
          </Badge>
        </div>
      </div>

      {/* Tree Details */}
      <div className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-xl font-bold text-eco-ink capitalize">{tree.species}</h3>
          <span className="text-xs font-medium text-eco-muted font-mono truncate max-w-[80px]">
            #{tree.id?.slice(-8)}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-y-3 gap-x-4 mb-4">
          <div className="flex items-center gap-2 text-xs text-eco-muted">
            <Calendar className="w-3.5 h-3.5 text-eco-link shrink-0" />
            <span>Age: {ageString}</span>
          </div>

          <div className="flex items-center gap-2 text-xs text-eco-muted">
            <Activity className="w-3.5 h-3.5 text-eco-link shrink-0" />
            <span className="capitalize">Health: {tree.health_status || 'Excellent'}</span>
          </div>

          <div className="flex items-center gap-2 text-xs text-eco-muted">
            <CheckCircle className="w-3.5 h-3.5 text-eco-link shrink-0" />
            <span>Credits: {tree.status === 'approved' || tree.status === 'verified' ? '1.0 ECO' : '0.0'}</span>
          </div>

          <div className="flex items-center gap-2 text-xs text-eco-muted">
            <MapPin className="w-3 h-3 shrink-0" />
            <span className="truncate">{tree.location_name || 'In-Situ'}</span>
          </div>
        </div>

        {/* Environmental Stats */}
        <div className="mt-4 pt-4 border-t border-eco-border flex items-center justify-between">
          <div className="flex flex-col">
            <span className="text-[10px] uppercase font-bold text-eco-muted">CO₂ Absorption</span>
            <span className="text-sm font-bold text-eco-link">{tree.carbon_absorption_rate} kg/yr</span>
          </div>
          <div className="flex flex-col text-right">
            <span className="text-[10px] uppercase font-bold text-eco-muted">Oxygen Gen</span>
            <span className="text-sm font-bold text-eco-deep">{oxygenGen} kg/yr</span>
          </div>
        </div>

        {/* Action Button */}
        {(tree.status === 'approved' || tree.status === 'verified') && !tree.is_cut && (
          <div className="mt-4">
            <button 
              onClick={(e) => {
                e.stopPropagation();
                onClick && onClick('report-cut');
              }}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-red-50 text-eco-danger-text rounded-xl text-xs font-black hover:bg-red-100 transition-colors border border-eco-danger/30 uppercase tracking-widest"
            >
              <Scissors className="w-4 h-4" />
              Report Tree Loss
            </button>
          </div>
        )}

        {/* Cut Status / Debt Info */}
        {tree.is_cut && (
          <div className="mt-4 pt-4 border-t border-eco-danger/30 bg-red-50/40 p-3 rounded-xl">
            <div className="flex items-center gap-2 mb-3">
                <Badge className="bg-eco-danger text-white border-0 text-[10px] font-black uppercase">Asset Removed</Badge>
                {!tree.impact_compensated && (
                    <Badge className="bg-amber-100 text-eco-warn-text border border-eco-warn/40 text-[10px] font-black uppercase">Debt Active</Badge>
                )}
            </div>

            <div className="space-y-2">
                <div className="flex justify-between items-center text-[10px]">
                    <span className="text-eco-muted font-bold uppercase">Carbon Loss</span>
                    <span className="text-eco-danger-text font-black">-{tree.tree_cut_report?.loss_amount || 0} kg</span>
                </div>
                <div className="flex justify-between items-center text-[10px]">
                    <span className="text-eco-muted font-bold uppercase">Oxygen Deficit</span>
                    <span className="text-eco-danger-text font-black">-{tree.tree_cut_report?.oxygen_loss || 0} kg</span>
                </div>
                <div className="flex justify-between items-center text-[10px] border-t border-eco-danger/30 pt-2">
                    <span className="text-eco-ink font-black uppercase">Replacement Ratio</span>
                    <span className="text-eco-danger-text font-black underline">{tree.tree_cut_report?.compensation_ratio || 3}:1</span>
                </div>
                <div className="flex justify-between items-center text-[10px]">
                    <span className="text-eco-ink font-black uppercase">Goal</span>
                    <span className="text-eco-ink font-black bg-eco-bg px-2 py-0.5 rounded border border-eco-danger/30">
                        {tree.tree_cut_report?.required_trees || 0} Trees Required
                    </span>
                </div>
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}