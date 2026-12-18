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
      className="w-64 h-screen bg-white border-r border-eco-border shadow-sm flex flex-col justify-between relative z-40"
    >
      {/* Logo */}
      <div className="p-4 border-b border-eco-border">
        <img
          onClick={() => navigate("/")}
          src="/logo.png"
          alt="EcoChain Logo"
          className="w-28 mx-auto cursor-pointer hover:scale-105 transition-transform"
        />
      </div>

      {/* Menu Items */}
      <div className="flex-1 overflow-y-auto">
        <MenuItems setSidebarOpen={setSidebarOpen} />
      </div>

      {/* User Info + Logout */}
      <div className="w-full border-t border-eco-border p-4 px-6 flex items-center justify-between">
        <div className="flex gap-2 items-center overflow-hidden">
          <div className="w-8 h-8 rounded-full bg-eco-deep flex items-center justify-center text-eco-lime font-bold shrink-0">
            {(user?.full_name || "U").slice(0, 1).toUpperCase()}
          </div>
          <div className="overflow-hidden">
            <h1 className="text-sm font-medium text-eco-ink truncate">
              {user?.full_name || "User"}
            </h1>
            <p className="text-[10px] text-eco-muted truncate">
              {user?.role === 'admin' ? 'Administrator' : user?.role === 'verifier' ? 'Tree Verifier' : 'Member'}
            </p>
          </div>
        </div>
        <LogOut
          onClick={logout}
          className="w-5 text-eco-muted hover:text-eco-danger-text transition cursor-pointer shrink-0"
        />
      </div>
    </div>
  );
};

export default Sidebar;
