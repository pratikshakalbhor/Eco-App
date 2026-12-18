import React from "react";

export function Progress({ value = 0, className = "" }) {
  return (
    <div className={`w-full bg-eco-tint rounded-full h-3 ${className}`}>
      <div
        className="bg-eco-deep h-3 rounded-full transition-all duration-300"
        style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }}
      />
    </div>
  );
}

export default Progress;
