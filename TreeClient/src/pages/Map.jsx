import React, { useState } from "react";
import API_URL from "../utils/config.js";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { 
    Search, MapPin, CheckCircle, Clock, 
    Filter, Scissors, Leaf, ShieldCheck,
    Navigation, Layers, Activity, X, Globe
} from "lucide-react";
import L from "leaflet";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { motion, AnimatePresence } from "framer-motion";

const createCustomIcon = (color, iconType, isSelected = false) => {
  const size = isSelected ? 48 : 36;
  const iconHtml = `
    <div style="position: relative; width: ${size}px; height: ${size}px;">
      ${isSelected ? `
        <div style="
          position: absolute;
          inset: -8px;
          background-color: ${color};
          opacity: 0.2;
          border-radius: 50%;
          animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        "></div>
      ` : ''}
      <div style="
        background-color: white;
        width: 100%;
        height: 100%;
        border-radius: 20% 80% 20% 80% / 20% 80% 20% 80%;
        transform: rotate(45deg);
        border: 3px solid ${color};
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.3);
        transition: all 0.3s ease;
      ">
        <div style="transform: rotate(-45deg); display: flex; align-items: center; justify-content: center;">
          <svg width="${size/2}" height="${size/2}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
            ${iconType === 'leaf' ? '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 3.5 1.1 9.2A7 7 0 0 1 11 20Z"/><path d="M11 20v-5"/><path d="M7 15l2-2"/><path d="M13 13l2-2"/>' : 
              iconType === 'scissors' ? '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/><path d="M8.12 15.88 16 8"/><path d="M6 15h0"/>' :
              '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'}
          </svg>
        </div>
      </div>
    </div>
  `;
  return L.divIcon({
    html: iconHtml,
    className: 'custom-map-icon',
    iconSize: [size, size],
    iconAnchor: [size/2, size],
  });
};

const MapPage = () => {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedTree, setSelectedTree] = useState(null);
  const [mapType, setMapType] = useState("satellite"); 

  const { data: trees = [], isLoading } = useQuery({
    queryKey: ['map-trees'],
    queryFn: async () => {
      const { data } = await axios.get(`${API_URL}/api/trees/all`);
      return data;
    },
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 10,
    retry: 1,
  });

  const treesList = React.useMemo(() => (Array.isArray(trees) ? trees : []), [trees]);

  const filteredTrees = React.useMemo(() => {
    return treesList.filter((tree) => {
      const hasCoords = tree.latitude !== undefined && tree.longitude !== undefined && 
                       (tree.latitude !== 0 || tree.longitude !== 0);
      
      const statusMatch = filter === "all" || 
                         (filter === "verified" && (tree.status?.toUpperCase() === 'VERIFIED' || tree.status?.toUpperCase() === 'APPROVED')) ||
                         (filter === "cut" && (tree.status?.toUpperCase() === 'CUT_CONFIRMED' || tree.status?.toUpperCase() === 'CUT_REPORTED')) ||
                         (filter === "pending" && (tree.status?.toUpperCase() === 'PENDING_VERIFICATION' || tree.status?.toUpperCase() === 'PENDING'));
      
      return hasCoords && statusMatch && tree.species?.toLowerCase().includes(search.toLowerCase());
    });
  }, [treesList, filter, search]);

  const handleImageError = (e) => {
    e.target.src = "https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?auto=format&fit=crop&q=80&w=100";
    e.target.onerror = null;
  };

  const mapUrls = {
    satellite: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    light: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
  };

  if (isLoading) return (
    <div className="h-screen w-full flex flex-col items-center justify-center bg-eco-deep text-white overflow-hidden">
        <motion.div 
            animate={{ rotate: 360 }}
            transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
            className="mb-8"
        >
            <Globe className="w-20 h-20 text-eco-lime/40" />
        </motion.div>
        <div className="flex flex-col items-center">
            <h2 className="text-2xl font-black tracking-tighter mb-2">Tree Map</h2>
            <p className="text-eco-mint font-bold text-xs uppercase tracking-widest animate-pulse">Loading tree locations...</p>
        </div>
    </div>
  );

  return (
    <div className="relative h-screen w-full bg-eco-deep overflow-hidden font-sans">
      
      {/* Floating Controls Dashboard */}
      <div className="absolute top-8 left-8 z-[1000] flex flex-col gap-6 pointer-events-none w-[420px] max-h-[calc(100vh-64px)]">
        
        {/* Header Widget */}
        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-eco-bg rounded-[2rem] p-6 shadow-2xl pointer-events-auto border border-eco-border"
        >
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
                <div className="p-3 bg-eco-deep rounded-2xl shadow-sm">
                    <Navigation className="w-5 h-5 text-eco-lime" />
                </div>
                <div>
                    <h2 className="text-xl font-black text-eco-ink leading-none">Tree Map</h2>
                    <p className="text-[10px] font-bold text-eco-muted uppercase tracking-widest mt-1">Explore all trees on the network</p>
                </div>
            </div>
            <div className="flex bg-eco-tint border border-eco-border p-1 rounded-xl">
                {['satellite', 'dark', 'light'].map((type) => (
                    <button 
                        key={type}
                        onClick={() => setMapType(type)}
                        className={`p-2 rounded-lg transition-all ${mapType === type ? 'bg-eco-deep shadow-sm text-eco-lime' : 'text-eco-muted hover:text-eco-ink'}`}
                    >
                        {type === 'satellite' ? <Layers className="w-4 h-4" /> : type === 'dark' ? <div className="w-4 h-4 bg-eco-ink rounded-full" /> : <div className="w-4 h-4 bg-eco-bg border border-eco-border rounded-full" />}
                    </button>
                ))}
            </div>
          </div>

          <div className="space-y-4">
             <div className="relative group">
                <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 w-4 h-4 text-eco-muted group-focus-within:text-eco-link transition-colors" />
                <input 
                    type="text"
                    placeholder="Search by species or location..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full bg-eco-bg border-2 border-eco-border focus:border-eco-deep rounded-2xl py-4 pl-12 pr-4 text-sm font-bold text-eco-ink transition-all outline-none"
                />
             </div>
             
             <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
                {['all', 'verified', 'cut', 'pending'].map((f) => (
                    <button
                        key={f}
                        onClick={() => setFilter(f)}
                        className={`px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                            filter === f ? 'bg-eco-deep text-eco-lime shadow-sm' : 'bg-eco-bg border border-eco-border text-eco-muted hover:border-eco-deep/40 hover:text-eco-ink'
                        }`}
                    >
                        {f}
                    </button>
                ))}
             </div>
          </div>
        </motion.div>

        {/* Global Stats Widget */}
        <motion.div 
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.2 }}
            className="grid grid-cols-2 gap-4 pointer-events-auto"
        >
            <div className="bg-white/95 backdrop-blur-xl p-5 rounded-[2rem] border border-eco-border shadow-xl">
                <p className="text-[10px] font-black text-eco-muted uppercase mb-1">Trees On Map</p>
                <div className="flex items-end gap-2">
                    <span className="text-3xl font-black text-eco-ink">{filteredTrees.length}</span>
                    <span className="text-[10px] font-bold text-eco-link mb-1">+{treesList.length - filteredTrees.length} Hidden</span>
                </div>
            </div>
            <div className="bg-white/95 backdrop-blur-xl p-5 rounded-[2rem] border border-eco-border shadow-xl">
                <p className="text-[10px] font-black text-eco-muted uppercase mb-1">Carbon Absorbed</p>
                <div className="flex items-end gap-2">
                    <span className="text-3xl font-black text-eco-ink">{filteredTrees.reduce((acc, t) => acc + (t.carbon_absorption_rate || 0), 0).toFixed(0)}</span>
                    <span className="text-[10px] font-bold text-eco-muted mb-1">kg/yr</span>
                </div>
            </div>
        </motion.div>

        {/* Dynamic Detail Panel */}
        <AnimatePresence>
            {selectedTree ? (
                <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="bg-eco-deep/95 backdrop-blur-2xl rounded-[2.5rem] p-8 text-white border border-eco-lime/25 shadow-2xl pointer-events-auto"
                >
                    <div className="flex items-center justify-between mb-6">
                        <div className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-tighter ${selectedTree.is_cut ? 'bg-eco-danger/20 text-[#FDA4AF] border border-eco-danger/40' : 'bg-eco-lime/20 text-eco-lime border border-eco-lime/40'}`}>
                            {selectedTree.status?.toUpperCase()} TREE
                        </div>
                        <button 
                            onClick={() => setSelectedTree(null)} 
                            className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center hover:bg-eco-lime hover:text-eco-deep transition-colors"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>
                    
                    <div className="flex gap-6 mb-8">
                        <div className="relative">
                            <img 
                                src={selectedTree.photo_url} 
                                onError={handleImageError}
                                className="w-32 h-32 rounded-[2rem] object-cover border-2 border-white/15 shadow-2xl" 
                            />
                            <div className="absolute -bottom-2 -right-2 bg-eco-lime p-2 rounded-xl border-4 border-eco-deep">
                                <ShieldCheck className="w-4 h-4 text-eco-deep" />
                            </div>
                        </div>
                        <div className="flex-1">
                            <h3 className="text-3xl font-black tracking-tighter mb-1 capitalize">{selectedTree.species}</h3>
                            <p className="text-eco-mint text-sm flex items-center gap-2 mb-4">
                                <div className="w-2 h-2 rounded-full bg-eco-lime animate-pulse" />
                                {selectedTree.location_name || 'Location on map'}
                            </p>
                            <div className="flex items-center gap-4">
                                <div className="p-2 bg-white/10 rounded-xl text-center flex-1 border border-white/10">
                                    <p className="text-[9px] font-black text-eco-mint uppercase">Sequestration</p>
                                    <p className="text-sm font-black text-eco-lime">{selectedTree.carbon_absorption_rate || 22} kg</p>
                                </div>
                                <div className="p-2 bg-white/10 rounded-xl text-center flex-1 border border-white/10">
                                    <p className="text-[9px] font-black text-eco-mint uppercase">Age</p>
                                    <p className="text-sm font-black text-white">2.4 Yrs</p>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                        <button className="bg-eco-lime text-eco-deep h-14 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-eco-lime/90 transition-colors border-0">
                            View Audit History
                        </button>
                        <button className="bg-eco-deep-hover text-white h-14 rounded-2xl text-[10px] font-black uppercase tracking-widest border border-white/15 hover:bg-white/15 transition-colors">
                            Verify Geo-Fence
                        </button>
                    </div>
                </motion.div>
            ) : (
                <motion.div 
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="bg-white/95 backdrop-blur-md p-6 rounded-[2rem] border border-eco-border shadow-lg pointer-events-auto"
                >
                    <div className="flex items-center gap-4 text-eco-muted">
                        <Activity className="w-5 h-5 text-eco-link" />
                        <p className="text-xs font-bold italic">Select a tree on the map to see its details.</p>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
      </div>

      {/* Map Section */}
      <div className="absolute inset-0 z-0">
        <MapContainer
          center={[20.5937, 78.9629]}
          zoom={5}
          zoomControl={false}
          style={{ height: "100%", width: "100%", background: '#013C23' }}
        >
          <TileLayer
            url={mapUrls[mapType]}
            attribution='&copy; <a href="https://ecochain.earth">EcoChain GIS</a>'
            maxZoom={19}
            subdomains={['mt0', 'mt1', 'mt2', 'mt3']}
          />
          {filteredTrees.map((tree) => (
            <Marker
              key={tree.id}
              position={[tree.latitude, tree.longitude]}
              icon={
                (tree.status?.toUpperCase() === 'CUT_CONFIRMED' || tree.status?.toUpperCase() === 'CUT_REPORTED') ? createCustomIcon('#E5484D', 'scissors', selectedTree?.id === tree.id) : 
                (tree.status?.toUpperCase() === 'VERIFIED' || tree.status?.toUpperCase() === 'APPROVED' || tree.status?.toUpperCase() === 'REPLANTED') ? createCustomIcon('#013C23', 'leaf', selectedTree?.id === tree.id) :
                createCustomIcon('#F59E0B', 'shield', selectedTree?.id === tree.id)
              }
              eventHandlers={{
                click: (e) => {
                    setSelectedTree(tree);
                    e.target._map.panTo([tree.latitude, tree.longitude]);
                }
              }}
            />
          ))}
        </MapContainer>

        {/* Dynamic Global HUD */}
        <div className="absolute bottom-10 right-10 z-[1000] flex flex-col gap-4 items-end">
             <motion.div 
                whileHover={{ scale: 1.05 }}
                className="bg-eco-deep/95 backdrop-blur-2xl rounded-[2rem] px-8 py-5 border border-eco-lime/25 text-white shadow-2xl flex items-center gap-6"
             >
                <div className="flex flex-col">
                    <span className="text-[10px] font-black text-eco-mint uppercase tracking-widest">Active Guardians</span>
                    <span className="text-2xl font-black text-white">2,842</span>
                </div>
                <div className="w-px h-8 bg-white/15" />
                <div className="flex flex-col">
                    <span className="text-[10px] font-black text-eco-mint uppercase tracking-widest">System Health</span>
                    <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-eco-lime animate-pulse" />
                        <span className="text-lg font-black text-eco-lime">99.8%</span>
                    </div>
                </div>
             </motion.div>

             <div className="bg-white/95 backdrop-blur-xl rounded-[1.5rem] p-4 border border-eco-border text-eco-ink shadow-xl w-64">
                <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest mb-3">Legend</p>
                <div className="space-y-2">
                    <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-md bg-eco-deep ring-1 ring-eco-lime rotate-45" />
                        <span className="text-[10px] font-bold uppercase tracking-tight">Verified Tree</span>
                    </div>
                    <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-md bg-eco-danger rotate-45" />
                        <span className="text-[10px] font-bold uppercase tracking-tight">Cut / Needs Attention</span>
                    </div>
                    <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-md bg-eco-warn rotate-45" />
                        <span className="text-[10px] font-bold uppercase tracking-tight">Awaiting Verification</span>
                    </div>
                </div>
             </div>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0% { transform: scale(0.95); opacity: 0.5; }
          70% { transform: scale(1.5); opacity: 0; }
          100% { transform: scale(0.95); opacity: 0; }
        }
        .leaflet-container {
            background: #020617 !important;
        }
        .no-scrollbar::-webkit-scrollbar {
          display: none;
        }
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: rgba(0,0,0,0.1);
          border-radius: 10px;
        }
      `}</style>
    </div>
  );
};

export default MapPage;
