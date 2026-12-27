import React from "react";

export function Textarea({ value, onChange, placeholder, className = "", ...props }) {
  return (
    <textarea
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`border border-eco-border text-eco-ink bg-eco-bg rounded-xl p-3 w-full focus:outline-none focus:ring-2 focus:ring-eco-deep/30 focus:border-eco-deep transition-colors duration-200 ${className}`}
      {...props}
    />
  );
}
