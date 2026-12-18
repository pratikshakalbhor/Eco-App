import React from "react";

export function Button({
  children,
  className = "",
  onClick,
  type = "button",
  disabled = false,
  ...props
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`px-4 py-2 rounded-lg font-semibold bg-eco-lime text-eco-deep hover:bg-eco-lime/90 disabled:opacity-50 ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
