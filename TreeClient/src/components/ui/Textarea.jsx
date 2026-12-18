import React from "react";

export function Textarea({ value, onChange, placeholder, className = "", ...props }) {
  return (
    <textarea
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      className={`border border-eco-border text-eco-ink bg-white rounded-lg p-2 w-full focus:outline-none focus:ring-2 focus:ring-eco-deep ${className}`}
      {...props}
    />
  );
}
