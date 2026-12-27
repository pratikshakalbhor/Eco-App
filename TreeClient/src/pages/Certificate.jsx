import React from 'react';
import API_URL from "../utils/config.js";
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { 
  ShieldCheck, Leaf, Wind, Droplets, 
  Download, Share2, ChevronLeft, Globe,
  Shield, Award, Activity, Calendar,
  TreePine, FileCheck
} from 'lucide-react';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';

export default function Certificate() {
  const { id } = useParams();
  const navigate = useNavigate();

  const { data: cert, isLoading } = useQuery({
    queryKey: ['certificate', id],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/debt/${id}/certificate`);
      return data;
    }
  });

  if (isLoading) return (
    <div className="min-h-screen flex items-center justify-center bg-eco-tint">
        <Activity className="w-12 h-12 text-eco-deep animate-pulse" />
    </div>
  );

  return (
    <div className="min-h-screen bg-eco-tint py-20 px-8 flex flex-col items-center">
      <div className="max-w-4xl w-full">
        
        <button 
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-eco-muted hover:text-eco-deep transition-colors font-black uppercase text-[10px] tracking-widest mb-12"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to Debt Overview
        </button>

        <motion.div 
          initial={{ opacity: 0, y: 50 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-eco-bg rounded-[4rem] shadow-2xl border border-eco-border overflow-hidden relative"
        >
          {/* Decorative Corner */}
          <div className="absolute top-0 right-0 w-64 h-64 bg-eco-tint rounded-bl-[10rem] -z-0" />
          <div className="absolute bottom-0 left-0 w-64 h-64 bg-eco-tint rounded-tr-[10rem] -z-0" />

          {/* Certificate Content */}
          <div className="relative z-10 p-16 md:p-24 flex flex-col items-center text-center space-y-12">
            
            <div className="flex flex-col items-center gap-6">
                <div className="relative">
                    <div className="w-32 h-32 bg-eco-deep rounded-full flex items-center justify-center">
                        <FileCheck className="w-16 h-16 text-eco-lime" />
                    </div>
                    <motion.div 
                        animate={{ rotate: 360 }}
                        transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
                        className="absolute -inset-4 border-2 border-dashed border-eco-lime/60 rounded-full"
                    />
                </div>
                <div>
                    <h1 className="text-4xl font-black text-eco-ink tracking-tight uppercase leading-none">Restoration Certificate</h1>
                    <p className="text-[10px] font-black text-eco-link uppercase tracking-[0.4em] mt-4">Verified Ecological Integrity Protocol</p>
                </div>
            </div>

            <div className="w-full max-w-2xl space-y-10">
                <div className="space-y-4">
                    <p className="text-eco-muted font-bold uppercase text-[11px] tracking-widest">Document Registry ID</p>
                    <p className="text-2xl font-mono font-black text-eco-ink bg-eco-tint py-4 px-8 rounded-2xl border border-eco-border inline-block">{cert.certificate_id}</p>
                </div>

                <div className="space-y-6">
                    <p className="text-xl text-eco-ink font-medium leading-relaxed">
                        This document certifies that the environmental obligation incurred by <br />
                        the removal of <strong>{cert.original_tree.species}</strong> (ID: {cert.original_tree.id}) <br />
                        at <strong>{cert.original_tree.location}</strong> has been officially resolved.
                    </p>
                </div>

                <div className="grid grid-cols-2 gap-8 py-10 border-y border-eco-border">
                    <div className="text-left">
                        <p className="text-[10px] font-black text-eco-muted uppercase mb-2 tracking-widest">Original Cut Date</p>
                        <p className="text-lg font-black text-eco-ink">{new Date(cert.cut_date).toLocaleDateString()}</p>
                    </div>
                    <div className="text-right">
                        <p className="text-[10px] font-black text-eco-muted uppercase mb-2 tracking-widest">Restoration Unified</p>
                        <p className="text-lg font-black text-eco-link">{new Date(cert.cleared_date).toLocaleDateString()}</p>
                    </div>
                </div>

                <div className="py-6">
                    <p className="text-[10px] font-black text-eco-muted uppercase mb-6 tracking-widest">Replacement Asset Inventory</p>
                    <div className="flex flex-wrap justify-center gap-3">
                        {cert.replacement_trees.map(treeId => (
                            <Badge key={treeId} className="bg-eco-tint text-eco-link border-eco-border px-4 py-2 rounded-xl text-[10px] font-black font-mono">
                                {treeId}
                            </Badge>
                        ))}
                    </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                    <div className="bg-eco-tint p-6 rounded-3xl border border-eco-border flex items-center gap-4">
                        <div className="w-12 h-12 bg-eco-deep rounded-2xl flex items-center justify-center text-eco-lime">
                            <Wind className="w-6 h-6" />
                        </div>
                        <div className="text-left">
                            <p className="text-[10px] font-black text-eco-muted uppercase">CO₂ Restored</p>
                            <p className="text-xl font-black text-eco-ink">{cert.co2_restored_kg} kg</p>
                        </div>
                    </div>
                    <div className="bg-eco-tint p-6 rounded-3xl border border-eco-border flex items-center gap-4">
                        <div className="w-12 h-12 bg-eco-lime rounded-2xl flex items-center justify-center text-eco-deep">
                            <Droplets className="w-6 h-6" />
                        </div>
                        <div className="text-left">
                            <p className="text-[10px] font-black text-eco-muted uppercase">Credits Restored</p>
                            <p className="text-xl font-black text-eco-ink">{cert.credits_restored} ECO</p>
                        </div>
                    </div>
                </div>
            </div>

            <div className="pt-12 flex flex-col items-center gap-8">
                <div className="flex items-center gap-4 bg-eco-deep text-white px-10 py-5 rounded-[2rem] shadow-2xl border border-eco-deep-hover">
                    <Globe className="w-10 h-10 text-eco-lime" />
                    <div className="text-left border-l border-white/20 pl-4">
                        <p className="text-[9px] font-black uppercase text-eco-lime leading-none mb-1">Blockchain Hash</p>
                        <p className="text-[10px] font-mono text-eco-mint break-all w-60">Verified on Ethereum Sepolia Node Cluster...</p>
                    </div>
                </div>

                <div className="flex gap-4">
                    <Button className="h-14 px-10 rounded-2xl bg-eco-lime hover:bg-eco-lime/90 text-eco-deep font-black uppercase text-[10px] tracking-widest gap-2 flex shadow-sm">
                        <Download className="w-4 h-4" />
                        Download PDF
                    </Button>
                    <Button variant="outline" className="h-14 px-10 rounded-2xl border-eco-border text-eco-ink font-black uppercase text-[10px] tracking-widest gap-2 flex hover:bg-eco-tint transition-all">
                        <Share2 className="w-4 h-4" />
                        Share Social
                    </Button>
                </div>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
