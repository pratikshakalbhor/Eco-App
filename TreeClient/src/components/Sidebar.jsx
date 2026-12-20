import React from "react";
import { useNavigate } from "react-router-dom";
import MenuItems from "./MenuItems";
import { User, LogOut } from "lucide-react";
import { useAuth } from "../hooks/authContext";

const Sidebar = ({ setSidebarOpen }) => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  return (
    <div
      className="w-64 h-screen bg-eco-deep border-r border-eco-deep-hover shadow-sm flex flex-col justify-between relative z-40"
    >
      {/* Logo */}
      <div className="px-3.5 py-3 lg:p-4 border-b border-white/10">
        <div
          onClick={() => navigate("/")}
          className="flex items-center gap-3 cursor-pointer group"
        >
          <img
            src="/logo.png"
            alt="EcoChain Logo"
            className="w-12 h-12 lg:w-14 lg:h-14 rounded-2xl object-cover ring-2 ring-eco-lime/60 shrink-0 group-hover:scale-[1.03] transition-transform"
          />
          <div className="min-w-0">
            <span className="block text-base lg:text-lg font-semibold text-white leading-tight truncate">
              EcoChain
            </span>
            <span className="block text-[11px] lg:text-xs font-medium text-eco-lime leading-tight mt-0.5 truncate">
              Plant. Verify. Earn.
            </span>
          </div>
        </div>
      </div>

      {/* Menu Items */}
      <div className="flex-1 overflow-y-auto">
        <MenuItems setSidebarOpen={setSidebarOpen} />
      </div>

      {/* User Info + Logout */}
      <div className="w-full border-t border-eco-deep-hover p-4 px-6 flex items-center justify-between">
        <div className="flex gap-2 items-center overflow-hidden">
          <div className="w-8 h-8 rounded-full bg-eco-lime flex items-center justify-center text-eco-deep font-bold shrink-0">
            {(user?.full_name || "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="overflow-hidden">
            <h1 className="text-sm font-medium text-white truncate">
              {user?.full_name || "User"}
            </h1>
            <p className="text-[10px] text-eco-mint-muted truncate">
              {user?.role === 'admin' ? 'Administrator' : user?.role === 'verifier' ? 'Tree Verifier' : 'Member'}
            </p>
          </div>
        </div>
        <LogOut
          onClick={logout}
          aria-label="Logout"
          className="w-5 text-eco-mint hover:text-[#FDA4AF] transition cursor-pointer shrink-0"
        />
      </div>
    </div>
  );
};

export default Sidebar;
