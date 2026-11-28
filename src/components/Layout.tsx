import React, { useState } from 'react';
import {
  Boxes,
  Building2,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  Settings,
  ShoppingCart,
  X,
} from 'lucide-react';
import { AppModule } from '../types/database';

interface LayoutProps {
  activeModule: AppModule;
  onSelectModule: (mod: AppModule) => void;
  userEmail: string;
  storageMode: 'supabase' | 'local';
  hasSavedSupabaseConfig: boolean;
  onQuickConnectSupabase: () => void;
  onLogout: () => void;
  onOpenConnectionSettings: () => void;
  onRefreshData: () => void;
  refreshing: boolean;
  lowStockCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppModule;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard Utama', icon: LayoutDashboard },
  { id: 'projects', label: 'Proyek & RAB', icon: FolderKanban },
  { id: 'purchasing', label: 'Belanja Bahan', icon: ShoppingCart },
  { id: 'gudang', label: 'Gudang', icon: Package },
];

export function Layout({
  activeModule,
  onSelectModule,
  userEmail,
  storageMode,
  hasSavedSupabaseConfig,
  onQuickConnectSupabase,
  onLogout,
  onOpenConnectionSettings,
  onRefreshData,
  refreshing,
  lowStockCount,
  children,
}: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentNav = NAV_ITEMS.find((item) => item.id === activeModule);
  const currentPageLabel =
    activeModule === 'materials' ? 'Bahan Produksi' : currentNav?.label || 'Dashboard';

  const handleNavClick = (mod: AppModule) => {
    onSelectModule(mod);
    setMobileOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100 w-64 shrink-0">
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-700 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <span className="block text-base font-bold tracking-tight text-white truncate">
              KonstrukTrack
            </span>
            <span className="block text-xs text-slate-400 truncate">Proyek &amp; Gudang</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Tutup menu"
          className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Navigasi Utama" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeModule === item.id;
          const count = item.id === 'gudang' ? lowStockCount : 0;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-700 text-white'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate whitespace-nowrap">{item.label}</span>
              </span>
              {count > 0 && (
                <span className="text-xs font-mono tabular-nums px-1.5 py-0.5 rounded bg-red-500/20 text-red-200">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-4 space-y-2.5">
        <div className="px-1">
          <p className="text-xs text-slate-400">
            {storageMode === 'supabase' ? 'Supabase Cloud' : 'Mode Lokal Browser'}
          </p>
          <p className="text-xs font-medium text-slate-200 truncate mt-0.5" title={userEmail}>
            {userEmail}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-1.5">
          {storageMode === 'local' && hasSavedSupabaseConfig && (
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onQuickConnectSupabase();
              }}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-600 transition-colors cursor-pointer"
            >
              <span>Hubungkan Supabase (1-Klik)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleNavClick('materials')}
            className={`w-full flex items-center gap-2 rounded-lg px-3 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
              activeModule === 'materials'
                ? 'bg-blue-700 text-white'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Boxes className="h-3.5 w-3.5 shrink-0" />
            <span>Bahan Produksi</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMobileOpen(false);
              onOpenConnectionSettings();
            }}
            className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span>Pengaturan Koneksi</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-950/60 hover:text-red-200 transition-colors cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Keluar (Logout)</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen">{sidebarContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 flex h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">KonstrukTrack</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 truncate">
                {currentPageLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onRefreshData}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
