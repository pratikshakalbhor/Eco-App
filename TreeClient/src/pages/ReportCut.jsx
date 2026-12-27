import React, { useState } from 'react';
import API_URL from "../utils/config.js";
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { motion } from 'framer-motion';
import {
  Axe, MapPin, Calendar, AlertTriangle,
  CloudUpload, ChevronLeft, CheckCircle2,
  Loader2, ShieldAlert, TreePine, Navigation
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { uploadToIPFS } from '../utils/ipfsService';

const cleanImageUrl = (url) => (url && typeof url === 'string' && !url.startsWith('blob:') ? url : '/placeholder-tree.jpg');

const REASONS = [
  { value: 'Storm', label: '🌪️ Storm Damage' },
  { value: 'Construction', label: '🏗️ Construction / Development' },
  { value: 'Disease', label: '🦠 Disease / Pest Infestation' },
  { value: 'Other', label: '📋 Other' },
];

const API = API_URL;

export default function ReportCut() {
  const { id } = useParams();       // tree_id from URL
  const navigate = useNavigate();

  const [form, setForm] = useState({
    reason: '',
    cut_date: new Date().toISOString().split('T')[0],
    description: '',
    evidence_image_url: '',
    latitude: null,
    longitude: null,
    accuracy: null,
  });
  const [evidenceFile, setEvidenceFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  // Fetch the tree to show context info
  const { data: tree, isLoading } = useQuery({
    queryKey: ['tree', id],
    queryFn: async () => {
      const { data } = await axios.get(`${API}/api/trees/${id}`);
      return data;
    },
  });

  const handleFileSelect = (e) => {
    const file = e.target.files?.[0];
    if (file) setEvidenceFile(file);
  };

  const captureLocation = () => {
    if (!navigator.geolocation) {
      setError("Geolocation is not supported by your browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // The accuracy of the fix is sent with the report: the backend only
        // accepts a cut report when the device could locate itself to within
        // 25 metres, otherwise the 100 m geofence check proves nothing.
        const accuracy = position.coords.accuracy;
        if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy <= 0) {
          setError("Your device did not report an accurate GPS position. Please enable location services and try again.");
          return;
        }
        if (accuracy > 25) {
          setError(`Your GPS position is only accurate to ${Math.round(accuracy)} m. A reading of 25 m or better is required to report a cut.`);
          return;
        }
        setForm(prev => ({
          ...prev,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy,
        }));
      },
      () => setError("Could not get location. Please allow location access for verification.")
    );
  };

  const uploadEvidence = async () => {
    if (!evidenceFile) return null;
    setUploading(true);
    try {
      // Upload via the BACKEND proxy so Pinata credentials never reach the
      // browser. The backend stores the server-side Pinata credentials.
      const { url } = await uploadToIPFS(evidenceFile);
      return url;
    } catch (err) {
      console.error('IPFS upload error:', err);
      // If Pinata fails, use a placeholder so submission still works
      return `ipfs-pending-${Date.now()}`;
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.reason) { setError('Please select a reason for cutting.'); return; }
    if (!form.cut_date) { setError('Cut date is required.'); return; }
    if (!evidenceFile) { setError('Please upload photo evidence.'); return; }
    if (form.cut_date > new Date().toISOString().split('T')[0]) {
      setError('Cut date cannot be in the future.');
      return;
    }
    if (form.latitude == null || form.longitude == null) {
      setError('Please capture your GPS location before submitting.');
      return;
    }
    if (form.accuracy == null || form.accuracy > 25) {
      setError('Your GPS position must be accurate to within 25 metres to submit a cut report.');
      return;
    }

    setSubmitting(true);
    try {
      const evidenceUrl = await uploadEvidence();

      await axios.post(`${API}/api/trees/${id}/report-cut`, {
        reason: form.reason,
        cut_date: form.cut_date,
        description: form.description,
        evidence_image_url: evidenceUrl,
        latitude: form.latitude,
        longitude: form.longitude,
        accuracy: form.accuracy,
      });

      setSuccess(true);
      setTimeout(() => navigate('/mytrees'), 3000);
    } catch (err) {
      setError(err.response?.data?.error || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) return (
    <div className="min-h-screen flex items-center justify-center bg-eco-tint">
      <Loader2 className="w-10 h-10 text-eco-deep animate-spin" />
    </div>
  );

  if (success) return (
    <div className="min-h-screen flex items-center justify-center bg-eco-tint px-6">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="bg-eco-bg rounded-[3rem] p-16 text-center max-w-lg w-full shadow-2xl border border-eco-border"
      >
        <div className="w-20 h-20 bg-eco-deep rounded-3xl flex items-center justify-center mx-auto mb-8">
          <CheckCircle2 className="w-10 h-10 text-eco-lime" />
        </div>
        <h1 className="text-3xl font-black text-eco-ink mb-3">Report Submitted</h1>
        <p className="text-eco-muted mb-2">Tree cut reported successfully.</p>
        <p className="text-eco-muted text-sm">
          Your carbon credits have been <strong>frozen</strong> pending admin confirmation.
          You'll be redirected shortly…
        </p>
      </motion.div>
    </div>
  );

  return (
    <div className="min-h-screen bg-eco-tint py-12 px-6 lg:px-16">
      <div className="max-w-2xl mx-auto space-y-8">

        {/* Back */}
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-2 text-eco-muted hover:text-eco-deep transition-colors text-[10px] font-black uppercase tracking-widest"
        >
          <ChevronLeft className="w-4 h-4" />
          Back
        </button>

        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-3xl bg-gradient-to-br from-eco-deep via-eco-deep-hover to-eco-deep p-8 text-white shadow-xl"
        >
          <div className="flex items-center gap-4">
            <div className="p-3 bg-amber-400/20 border border-amber-300/30 rounded-2xl">
              <Axe className="w-6 h-6 text-[#FCD34D]" />
            </div>
            <div>
              <p className="text-[10px] font-black text-eco-lime uppercase tracking-widest">Tree Cut Report</p>
              <h1 className="text-3xl font-black text-white">Report Tree Cut</h1>
            </div>
          </div>
        </motion.div>

        {/* Tree Context Card */}
        {tree && (
          <div className="flex items-center gap-5 bg-eco-bg border border-eco-border rounded-3xl p-5 shadow-sm">
            <img
              src={cleanImageUrl(tree.image_url)}
              className="w-16 h-16 rounded-2xl object-cover shrink-0"
              alt={tree.species}
            />
            <div>
              <p className="text-[9px] font-black text-eco-muted uppercase tracking-widest mb-1">{tree.tree_id}</p>
              <h3 className="text-lg font-black text-eco-ink">{tree.species}</h3>
              <div className="flex items-center gap-1.5 text-eco-muted mt-1">
                <MapPin className="w-3 h-3" />
                <span className="text-[10px] font-bold">{tree.location || 'Unknown location'}</span>
              </div>
            </div>
            <div className="ml-auto">
              <span className="text-[9px] font-black bg-eco-tint text-eco-link border border-eco-border px-3 py-1.5 rounded-full uppercase">
                Currently Verified
              </span>
            </div>
          </div>
        )}

        {/* ⚠ Warning Banner */}
        <div className="flex items-start gap-4 bg-amber-50 border border-eco-warn/50 rounded-3xl p-6">
          <AlertTriangle className="w-6 h-6 text-eco-warn-text shrink-0 mt-0.5" />
          <div>
            <p className="font-black text-eco-warn-text text-sm mb-1">Important Notice</p>
            <p className="text-eco-warn-text text-xs leading-relaxed">
              Reporting a tree cut will <strong>freeze all carbon credits</strong> for this tree pending admin review.
              False reports may result in account penalties.
            </p>
          </div>
        </div>

        {/* Form */}
        <motion.form
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleSubmit}
          className="bg-eco-bg rounded-[3rem] p-10 border border-eco-border shadow-sm space-y-8"
        >
          {/* Reason */}
          <div>
            <label className="block text-[10px] font-black text-eco-muted uppercase tracking-widest mb-3">
              Reason for Cutting *
            </label>
            <div className="grid grid-cols-2 gap-3">
              {REASONS.map((r) => (
                <button
                  key={r.value}
                  type="button"
                  onClick={() => setForm(f => ({ ...f, reason: r.value }))}
                  className={`p-4 rounded-2xl border-2 text-left transition-all text-sm font-bold ${
                    form.reason === r.value
                      ? 'border-eco-warn bg-amber-50 text-eco-warn-text'
                      : 'border-eco-border text-eco-ink hover:border-eco-warn/60'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {/* Cut Date */}
          <div>
            <label className="block text-[10px] font-black text-eco-muted uppercase tracking-widest mb-3">
              <Calendar className="inline w-3.5 h-3.5 mr-1" />
              Cut Date *
            </label>
            <input
              type="date"
              value={form.cut_date}
              max={new Date().toISOString().split('T')[0]}
              onChange={(e) => setForm(f => ({ ...f, cut_date: e.target.value }))}
              className="w-full h-14 bg-eco-bg border border-eco-border rounded-2xl px-5 text-eco-ink font-bold focus:outline-none focus:border-eco-deep focus:ring-2 focus:ring-eco-deep/20"
            />
          </div>

          {/* Evidence Photo */}
          <div>
            <label className="block text-[10px] font-black text-eco-muted uppercase tracking-widest mb-3">
              <CloudUpload className="inline w-3.5 h-3.5 mr-1" />
              Photo Evidence *
            </label>
            <label className="flex flex-col items-center justify-center w-full h-44 bg-eco-bg border-2 border-dashed border-eco-border rounded-3xl cursor-pointer hover:border-eco-warn hover:bg-amber-50/40 transition-all">
              {evidenceFile ? (
                <div className="text-center">
                  <CheckCircle2 className="w-8 h-8 text-eco-link mx-auto mb-2" />
                  <p className="text-sm font-black text-eco-ink">{evidenceFile.name}</p>
                  <p className="text-xs text-eco-muted mt-1">Click to change</p>
                </div>
              ) : (
                <div className="text-center">
                  <CloudUpload className="w-10 h-10 text-eco-muted/60 mx-auto mb-3" />
                  <p className="text-sm font-bold text-eco-ink">Upload evidence photo</p>
                  <p className="text-xs text-eco-muted mt-1">JPG, PNG, WEBP</p>
                </div>
              )}
              <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
            </label>
          </div>

          {/* Description */}
          <div>
            <label className="block text-[10px] font-black text-eco-muted uppercase tracking-widest mb-3">
              Description (Optional)
            </label>
            <textarea
              value={form.description}
              onChange={(e) => setForm(f => ({ ...f, description: e.target.value }))}
              maxLength={500}
              rows={4}
              placeholder="Provide any additional context about the cutting..."
              className="w-full bg-eco-bg border border-eco-border rounded-2xl p-5 text-eco-ink font-medium text-sm resize-none focus:outline-none focus:border-eco-deep focus:ring-2 focus:ring-eco-deep/20"
            />
            <p className="text-[10px] text-eco-muted text-right mt-1">{form.description.length}/500</p>
          </div>

          {/* GPS Confirmation */}
          <div className="bg-eco-bg border border-eco-border rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
               <div>
                  <p className="text-[10px] font-black text-eco-muted uppercase tracking-widest leading-none mb-1">GPS Confirmation *</p>
                  <p className="text-[10px] text-eco-muted font-medium">Verify your current location</p>
               </div>
               <button 
                  type="button" 
                  onClick={captureLocation}
                  className="bg-eco-bg border border-eco-border px-4 py-2 rounded-xl text-[9px] font-black uppercase text-eco-warn-text hover:border-eco-warn transition-all"
               >
                  Auto-Capture
               </button>
            </div>
            {form.latitude ? (
               <div className="flex items-center gap-3 text-eco-link">
                  <div className="p-2 bg-eco-tint border border-eco-border rounded-lg">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs font-black tabular-nums">{form.latitude.toFixed(6)}, {form.longitude.toFixed(6)}</p>
                    <p className="text-[9px] font-bold uppercase opacity-80">Location Captured Successfully</p>
                  </div>
               </div>
            ) : (
               <div className="flex items-center gap-3 text-eco-muted">
                  <div className="p-2 bg-eco-tint rounded-lg">
                    <Navigation className="w-4 h-4" />
                  </div>
                  <p className="text-[10px] font-bold uppercase">Location Not Yet Captured</p>
               </div>
            )}
          </div>

          {error && (
            <div className="flex items-center gap-3 bg-red-50 border border-eco-danger/30 rounded-2xl p-4">
              <ShieldAlert className="w-5 h-5 text-eco-danger-text shrink-0" />
              <p className="text-sm font-bold text-eco-danger-text">{error}</p>
            </div>
          )}

          <Button
            type="submit"
            disabled={submitting || uploading}
            className="w-full h-16 bg-eco-danger hover:bg-red-700 text-white rounded-2xl font-black uppercase tracking-widest text-sm shadow-sm disabled:opacity-60"
          >
            {uploading ? 'Uploading Evidence...' : submitting ? 'Submitting Report...' : (
              <span className="flex items-center gap-2 justify-center">
                <Axe className="w-5 h-5" />
                Submit Cut Report
              </span>
            )}
          </Button>
        </motion.form>

      </div>
    </div>
  );
}
