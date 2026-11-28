import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  FolderKanban,
  Package,
  TrendingUp,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '../lib/format';
import { getProjectScheduleSummary } from '../lib/timeline';
import {
  AppModule,
  MaterialUsage,
  Project,
  ProjectStatus,
  WarehouseStock,
} from '../types/database';

interface DashboardViewProps {
  projects: Project[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  loading: boolean;
  onNavigate: (mod: AppModule) => void;
  onOpenProject: (projectId: string) => void;
}

export function DashboardView({
  projects,
  warehouseStock,
  materialUsage,
  loading,
  onNavigate,
  onOpenProject,
}: DashboardViewProps) {
  const activeProjects = projects.filter(
    (p) => p.status === ProjectStatus.BERJALAN || p.status === ProjectStatus.PERENCANAAN
  );
  const totalProjectValue = projects.reduce((sum, p) => sum + Number(p.project_value || 0), 0);
  const totalWarehouseValue = warehouseStock.reduce(
    (sum, s) => sum + Number(s.quantity || 0) * Number(s.unit_price || 0),
    0
  );
  const lowStockItems = warehouseStock.filter(
    (s) => Number(s.quantity) <= Number(s.min_stock)
  );
  const totalUsageCost = materialUsage.reduce((sum, u) => sum + Number(u.total_cost || 0), 0);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse p-5" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Ringkasan Operasional</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Pantau nilai proyek aktif, valuasi stok gudang, dan peringatan persediaan secara langsung.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('projects')}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <span>Kelola Proyek</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Proyek Aktif</span>
            <FolderKanban className="h-4 w-4 text-blue-700" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {activeProjects.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Dari total {projects.length} proyek terdaftar
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Nilai Proyek</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900 font-mono tabular-nums truncate" title={formatRupiah(totalProjectValue)}>
            {formatRupiah(totalProjectValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Akumulasi seluruh kontrak proyek</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Total Nilai Stok Gudang</span>
            <Package className="h-4 w-4 text-slate-700" />
          </div>
          <p className="mt-2.5 text-2xl font-bold text-slate-900 font-mono tabular-nums truncate" title={formatRupiah(totalWarehouseValue)}>
            {formatRupiah(totalWarehouseValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {warehouseStock.length} jenis material tersimpan
          </p>
        </div>

        <div
          className={`rounded-xl border p-5 ${
            lowStockItems.length > 0
              ? 'border-red-200 bg-red-50/40'
              : 'border-slate-200 bg-white'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${lowStockItems.length > 0 ? 'text-red-700' : 'text-slate-500'}`}>
              Peringatan Stok Menipis
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${lowStockItems.length > 0 ? 'text-red-600' : 'text-slate-400'}`}
            />
          </div>
          <p
            className={`mt-2.5 text-2xl font-bold font-mono tabular-nums ${
              lowStockItems.length > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {lowStockItems.length}
          </p>
          <p className={`mt-1 text-xs ${lowStockItems.length > 0 ? 'text-red-700' : 'text-slate-500'}`}>
            {lowStockItems.length > 0
              ? 'Item berada di bawah batas minimum'
              : 'Semua stok gudang dalam batas aman'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Daftar Proyek Aktif */}
        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Proyek Berjalan &amp; Terbaru</h3>
              <p className="text-xs text-slate-500">Klik baris proyek untuk membuka detail RAB, penggunaan bahan, dan laba rugi.</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer whitespace-nowrap"
            >
              Lihat Semua
            </button>
          </div>

          {projects.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">Belum ada data proyek</p>
              <p className="text-xs text-slate-500 mt-1">
                Mulai dengan menambahkan proyek baru di modul Proyek &amp; RAB.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Buat Proyek Pertama
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Proyek / Klien</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Nilai Proyek</th>
                    <th className="py-3 px-4">Timeline</th>
                    <th className="py-3 px-4 w-32">Progress</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {projects.slice(0, 6).map((p) => {
                    const schedule = getProjectScheduleSummary(p);
                    const pct = Math.min(100, Math.max(0, p.progress));
                    return (
                      <tr
                        key={p.id}
                        onClick={() => onOpenProject(p.id)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.name}</p>
                          <p className="text-xs text-slate-500">{p.client_name}</p>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium">
                          <span
                            className={
                              p.status === ProjectStatus.SELESAI
                                ? 'text-emerald-700'
                                : p.status === ProjectStatus.TERTUNDA
                                  ? 'text-amber-700'
                                  : 'text-blue-700'
                            }
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 text-xs sm:text-sm">
                          {formatRupiah(p.project_value)}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <p className="text-slate-700 tabular-nums">
                            {formatDateID(p.start_date)} – {formatDateID(p.deadline)}
                          </p>
                          <p
                            className={`mt-0.5 font-medium tabular-nums ${
                              schedule.tone === 'red'
                                ? 'text-red-600'
                                : schedule.tone === 'emerald'
                                  ? 'text-emerald-700'
                                  : schedule.tone === 'amber'
                                    ? 'text-amber-700'
                                    : 'text-slate-500'
                            }`}
                          >
                            {schedule.scheduleLabel}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  p.status === ProjectStatus.SELESAI || pct === 100
                                    ? 'bg-emerald-600'
                                    : p.status === ProjectStatus.TERTUNDA
                                      ? 'bg-amber-500'
                                      : 'bg-blue-700'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs font-mono tabular-nums text-slate-700 w-9 text-right">
                              {pct}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Peringatan Stok & Pemakaian Bahan */}
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">Peringatan Stok Menipis</h3>
              <button
                type="button"
                onClick={() => onNavigate('gudang')}
                className="text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                Buka Gudang
              </button>
            </div>
            {lowStockItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Tidak ada material di bawah batas minimum.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {lowStockItems.slice(0, 5).map((item) => (
                  <li key={item.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{item.item_name}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        Min: {formatNumber(item.min_stock)} {item.unit}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-semibold text-red-700 font-mono tabular-nums">
                      Sisa {formatNumber(item.quantity)} {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-sm font-semibold text-slate-900">Total Pemakaian Bahan</h3>
            <p className="text-xs text-slate-500 mt-1">
              Akumulasi material gudang yang telah digunakan oleh seluruh proyek.
            </p>
            <div className="mt-4 flex items-center justify-between gap-2">
              <span className="text-lg font-bold font-mono tabular-nums text-slate-900 truncate">
                {formatRupiah(totalUsageCost)}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('gudang')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <span>Detail Gudang</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
