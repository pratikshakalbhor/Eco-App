import React from "react";

export function Input({ id, type = "text", value, onChange, placeholder, className = "", ...props }) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`w-full border border-eco-border text-eco-ink bg-eco-bg rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-eco-deep/30 focus:border-eco-deep transition-colors duration-200 ${className}`}
      {...props}
    />
  );
}
