import React from 'react';
import API_URL from "../utils/config.js";
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { 
  Trees, Axe, Activity, Wind, 
  Droplets, AlertTriangle, ShieldCheck,
  TrendingUp, BarChart3, Globe, Layers,
  ChevronRight, Calendar, User, Search
} from 'lucide-react';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, 
  Tooltip, ResponsiveContainer, Legend, AreaChart, Area
} from 'recharts';
import { motion } from 'framer-motion';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/Table';

export default function Environment() {
  // Fetch Platform Stats
  const { data: stats } = useQuery({
    queryKey: ['env-stats'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/environment/stats`);
      return data;
    }
  });

  // Fetch Monthly Chart Data
  const { data: chartData } = useQuery({
    queryKey: ['monthly-stats'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/environment/monthly-stats`);
      return data;
    }
  });

  // Fetch Species Stats
  const { data: speciesStats } = useQuery({
    queryKey: ['species-stats'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/environment/species-stats`);
      return data;
    }
  });

  const { data: activeDebts } = useQuery({
    queryKey: ['all-active-debts'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/debt/all`);
      return data;
    }
  });

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-8">
      <div className="max-w-[1600px] mx-auto space-y-12">
        
        {/* Header Section */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8 bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-10 rounded-[3rem] shadow-xl text-white">
          <div>
            <div className="inline-flex items-center gap-2 mb-4 bg-eco-lime text-eco-deep px-3.5 py-1.5 rounded-full">
              <Globe className="w-4 h-4 text-eco-deep" />
              <span className="text-[10px] font-black uppercase tracking-[0.2em]">Platform Impact</span>
            </div>
            <h1 className="text-4xl font-bold text-white tracking-tight">Environmental Impact</h1>
            <p className="text-eco-mint mt-2 text-lg max-w-2xl">A live look at the CO₂ absorbed and the health of all trees across the platform.</p>
          </div>
          <div className="flex items-center gap-4">
             <Badge className="bg-eco-lime text-eco-deep border-0 px-6 py-2.5 rounded-full text-xs font-black uppercase tracking-widest">System Active</Badge>
          </div>
        </div>

        {/* Global Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-6">
          <StatCard 
            label="Trees Verified" 
            value={stats?.total_trees_verified || 0} 
            icon={ShieldCheck} 
            color="emerald" 
            unit="trees"
          />
          <StatCard 
            label="Trees Cut" 
            value={stats?.total_trees_cut || 0} 
            icon={Axe} 
            color="rose" 
            unit="trees"
          />
          <StatCard 
            label="CO₂ Absorbed" 
            value={Math.round(stats?.total_co2_absorbed || 0)} 
            icon={Wind} 
            color="teal" 
            unit="kg"
          />
          <StatCard 
            label="CO₂ Lost" 
            value={Math.round(stats?.total_co2_lost || 0)} 
            icon={Activity} 
            color="orange" 
            unit="kg"
          />
          <StatCard 
            label="Net CO₂ Balance" 
            value={Math.round(stats?.net_co2_balance || 0)} 
            icon={TrendingUp} 
            color={stats?.net_co2_balance >= 0 ? "emerald" : "rose"} 
            unit="kg"
          />
          <StatCard 
            label="Trees Needing Replant"
            value={stats?.active_debts || 0} 
            icon={AlertTriangle} 
            color="amber" 
            unit="trees"
          />
        </div>

        <div className="grid lg:grid-cols-3 gap-10">
          {/* Chart Section */}
          <div className="lg:col-span-2 bg-eco-bg p-10 rounded-[3rem] shadow-sm border border-eco-border space-y-8">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-2xl font-black text-eco-ink tracking-tight">CO₂ Sequestration Balance</h3>
                <p className="text-xs font-bold text-eco-muted uppercase tracking-widest mt-1">Last 12 Months Biological Performance</p>
              </div>
              <div className="flex items-center gap-4 text-[10px] font-black uppercase tracking-widest text-eco-ink">
                 <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-eco-deep" /> Absorbed</div>
                 <div className="flex items-center gap-1.5"><div className="w-3 h-3 rounded-full bg-eco-danger" /> Lost</div>
              </div>
            </div>

            <div className="h-[400px] w-full">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorAbs" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0B5A3A" stopOpacity={0.2}/>
                      <stop offset="95%" stopColor="#0B5A3A" stopOpacity={0}/>
                    </linearGradient>
                    <linearGradient id="colorLost" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#E5484D" stopOpacity={0.18}/>
                      <stop offset="95%" stopColor="#E5484D" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#DDE6E0" />
                  <XAxis 
                    dataKey="month" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{fontSize: 10, fontWeight: 900, fill: '#4A6358'}} 
                    dy={10}
                  />
                  <YAxis 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{fontSize: 10, fontWeight: 900, fill: '#4A6358'}}
                  />
                  <Tooltip 
                    contentStyle={{ borderRadius: '20px', border: '1px solid #DDE6E0', backgroundColor: '#FFFFFF', color: '#0B1F17', boxShadow: '0 20px 25px -5px rgb(1 60 35 / 0.12)', padding: '20px' }}
                    itemStyle={{ fontSize: '12px', fontWeight: 900, textTransform: 'uppercase' }}
                  />
                  <Area type="monotone" dataKey="absorbed" stroke="#013C23" strokeWidth={4} fillOpacity={1} fill="url(#colorAbs)" name="CO2 Absorbed" />
                  <Area type="monotone" dataKey="lost" stroke="#E5484D" strokeWidth={4} fillOpacity={1} fill="url(#colorLost)" name="CO2 Lost" />
                  <Line type="monotone" dataKey="net" stroke="#1F7A3A" strokeWidth={2} dot={false} strokeDasharray="5 5" name="Net Balance" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Species Impact Table */}
          <div className="bg-eco-bg p-10 rounded-[3rem] shadow-sm border border-eco-border h-[590px] flex flex-col">
            <h3 className="text-2xl font-black text-eco-ink tracking-tight mb-8">Species Impact</h3>
            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
              <Table>
                <TableHeader>
                  <TableRow className="border-0 bg-eco-tint rounded-xl overflow-hidden">
                    <TableHead className="text-[9px] font-black uppercase text-eco-muted py-4 pl-6">Species</TableHead>
                    <TableHead className="text-[9px] font-black uppercase text-eco-muted text-center">Net (kg)</TableHead>
                    <TableHead className="text-[9px] font-black uppercase text-eco-muted text-right pr-6">Stock</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {speciesStats?.map((s) => (
                    <TableRow key={s.species} className="border-b border-eco-border hover:bg-eco-tint/40 transition-all cursor-default">
                      <TableCell className="py-5 pl-6 font-black text-eco-ink">{s.species}</TableCell>
                      <TableCell className="text-center font-black">
                        <span className={s.net >= 0 ? "text-eco-link" : "text-eco-danger-text"}>
                          {s.net >= 0 ? '+' : ''}{Math.round(s.net)}
                        </span>
                      </TableCell>
                      <TableCell className="text-right pr-6">
                        <div className="flex items-center justify-end gap-2">
                           <span className="text-[10px] font-bold text-eco-muted">{s.planted - s.cut} Live</span>
                           <BarChart3 className="w-3.5 h-3.5 text-eco-muted/60" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </div>

        {/* Active Debts Overview */}
        <div className="bg-eco-bg p-12 rounded-[4rem] shadow-sm border border-eco-border">
          <div className="flex items-center justify-between mb-12">
            <div>
              <h3 className="text-3xl font-black text-eco-ink tracking-tight">Trees Needing Replantation</h3>
              <p className="text-xs font-bold text-eco-muted uppercase tracking-widest mt-1">Replacement trees requested to restore impact</p>
            </div>
            <Button variant="outline" className="rounded-2xl border-eco-border text-eco-ink hover:bg-eco-tint font-black uppercase text-[10px] tracking-widest px-8">Export Audit Logs</Button>
          </div>

          <div className="grid gap-6">
            {activeDebts?.filter(d => d.status !== 'CLEARED').map((debt) => (
              <div key={debt.id} className="flex flex-col xl:flex-row xl:items-center justify-between gap-8 p-10 bg-eco-bg rounded-[3rem] border border-eco-border hover:bg-eco-bg hover:shadow-xl transition-all group">
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 bg-eco-bg rounded-2xl flex items-center justify-center shadow-sm border border-eco-border">
                    <User className="w-6 h-6 text-eco-muted" />
                  </div>
                  <div>
                    <p className="text-[10px] font-mono text-eco-link font-black mb-1">{debt.owner_wallet.slice(0, 6)}...{debt.owner_wallet.slice(-4)}</p>
                    <h4 className="text-xl font-black text-eco-ink leading-none mb-2">Original: {debt.original_tree_id}</h4>
                    <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest leading-none">Reported: {new Date(debt.created_at).toLocaleDateString()}</p>
                  </div>
                </div>

                <div className="flex-1 max-w-md">
                   <div className="flex justify-between items-center mb-3 text-[10px] font-black uppercase tracking-widest">
                      <span className="text-eco-muted">Restoration Progress</span>
                      <span className="text-eco-ink">{debt.trees_verified} / {debt.trees_needed} Verified</span>
                   </div>
                   <div className="h-3 bg-eco-bg rounded-full border border-eco-border overflow-hidden">
                      <div 
                        className="h-full bg-eco-link rounded-full transition-all duration-1000" 
                        style={{ width: `${(debt.trees_verified / debt.trees_needed) * 100}%` }}
                      />
                   </div>
                </div>

                <div className="flex items-center gap-6">
                  <Badge className="bg-amber-50 text-eco-warn-text border border-eco-warn/40 uppercase text-[10px] font-black tracking-widest px-6 py-2">
                    {debt.status.replace('_', ' ')}
                  </Badge>
                  <Button size="icon" className="w-12 h-12 bg-eco-bg border border-eco-border text-eco-muted hover:text-eco-deep hover:border-eco-deep rounded-2xl transition-all">
                    <ChevronRight className="w-6 h-6" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
}

const ENV_STAT_TONES = {
  emerald: 'bg-eco-tint text-eco-link border border-eco-border',
  rose: 'bg-red-50 text-eco-danger-text border border-eco-danger/30',
  teal: 'bg-eco-deep text-eco-lime',
  orange: 'bg-amber-50 text-eco-warn-text border border-eco-warn/30',
  amber: 'bg-amber-50 text-eco-warn-text border border-eco-warn/30',
};

const StatCard = ({ label, value, icon: Icon, color, unit }) => (
  <motion.div 
    whileHover={{ y: -5 }}
    className="bg-eco-bg p-8 rounded-[2.5rem] shadow-sm border border-eco-border flex flex-col gap-4"
  >
    <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${ENV_STAT_TONES[color] || ENV_STAT_TONES.emerald}`}>
      <Icon className="w-6 h-6" />
    </div>
    <div>
      <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest mb-1">{label}</p>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-black text-eco-ink tabular-nums">{value.toLocaleString()}</span>
        <span className="text-[10px] font-black text-eco-muted uppercase">{unit}</span>
      </div>
    </div>
  </motion.div>
);
