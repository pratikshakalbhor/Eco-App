import React from 'react';
import { motion } from 'framer-motion';

export default function StatsCard({ title, value, icon: Icon, color = 'green', trend, delay = 0 }) {
  const colorClasses = {
    green: 'from-eco-deep to-eco-deep-hover',
    blue: 'from-eco-deep-hover to-eco-link',
    purple: 'from-eco-deep to-eco-link',
    orange: 'from-eco-warn-text to-eco-warn',
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ scale: 1.02, y: -5 }}
      className="bg-white/95 backdrop-blur-sm rounded-2xl p-6 shadow-xl border border-eco-border relative overflow-hidden"
    >
      {/* Background Gradient */}
      <div className={`absolute top-0 right-0 w-32 h-32 bg-gradient-to-br ${colorClasses[color]} opacity-10 rounded-full transform translate-x-12 -translate-y-12`} />
      
      <div className="relative">
        <div className="flex justify-between items-start mb-4">
          <div>
            <p className="text-sm text-eco-muted font-medium">{title}</p>
            <p className="text-3xl font-bold text-eco-ink mt-2">{value}</p>
          </div>
          <div className={`p-3 rounded-xl bg-gradient-to-br ${colorClasses[color]} shadow-lg`}>
            <Icon className="w-6 h-6 text-white" />
          </div>
        </div>
        
        {trend && (
          <div className="flex items-center gap-1 text-sm">
            <span className="text-eco-link font-semibold">{trend}</span>
            <span className="text-eco-muted">vs last month</span>
          </div>
        )}
      </div>
    </motion.div>
  );
}