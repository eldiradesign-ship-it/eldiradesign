import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Package,
  Search,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '../lib/format';
import { updateWarehouseMinStock } from '../lib/db';
import { extractErrorMessage } from '../lib/supabase';
import { AppModule, MaterialUsage, Project, WarehouseStock } from '../types/database';
import { useToast } from './Toast';

interface GudangModuleProps {
  projects: Project[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  onReloadAll: () => Promise<void>;
  onNavigate: (mod: AppModule) => void;
}

type GudangTab = 'stock' | 'usage';

export function GudangModule({
  projects,
  warehouseStock,
  materialUsage,
  onReloadAll,
  onNavigate,
}: GudangModuleProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<GudangTab>('stock');

  // Stock filter
  const [stockSearch, setStockSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Edit Batas Minimum Modal
  const [editingMinStockItem, setEditingMinStockItem] = useState<WarehouseStock | null>(null);
  const [minStockInput, setMinStockInput] = useState('5');
  const [savingMinStock, setSavingMinStock] = useState(false);

  // Pemakaian filter
  const [filterProjectId, setFilterProjectId] = useState('');

  const lowStockCount = useMemo(
    () => warehouseStock.filter((s) => Number(s.quantity) <= Number(s.min_stock)).length,
    [warehouseStock]
  );

  const totalStockValuation = useMemo(
    () =>
      warehouseStock.reduce(
        (sum, s) => sum + Number(s.quantity || 0) * Number(s.unit_price || 0),
        0
      ),
    [warehouseStock]
  );

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return warehouseStock.filter((s) => {
      const matchText =
        !q ||
        s.item_name.toLowerCase().includes(q) ||
        s.item_code.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q);
      const isLow = Number(s.quantity) <= Number(s.min_stock);
      return matchText && (!onlyLowStock || isLow);
    });
  }, [warehouseStock, stockSearch, onlyLowStock]);

  const filteredUsages = useMemo(() => {
    return materialUsage.filter((u) => !filterProjectId || u.project_id === filterProjectId);
  }, [materialUsage, filterProjectId]);

  const totalUsageCost = useMemo(
    () => filteredUsages.reduce((sum, u) => sum + Number(u.total_cost || 0), 0),
    [filteredUsages]
  );

  const openMinStockModal = (item: WarehouseStock) => {
    setEditingMinStockItem(item);
    setMinStockInput(String(item.min_stock));
  };

  const handleSaveMinStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMinStockItem) return;
    const val = parseFloat(minStockInput);
    if (Number.isNaN(val) || val < 0) {
      showToast('error', 'Nilai Tidak Valid', 'Batas minimum tidak boleh negatif.');
      return;
    }

    setSavingMinStock(true);
    try {
      await updateWarehouseMinStock(editingMinStockItem.id, val);
      showToast(
        'success',
        'Batas Minimum Diperbarui',
        `Batas minimum ${editingMinStockItem.item_name} diatur menjadi ${formatNumber(val)} ${editingMinStockItem.unit}.`
      );
      setEditingMinStockItem(null);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memperbarui batas minimum stok.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingMinStock(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Gudang (Stock &amp; Pemakaian Bahan)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Pantau sisa stok gudang dan riwayat pemakaian bahan oleh setiap proyek.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onNavigate('purchasing')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <span>Belanja Bahan</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('projects')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap"
          >
            <span>Ambil Bahan di Proyek</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Ringkasan Gudang */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Total Jenis Barang di Gudang</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            {warehouseStock.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Total Nilai Aset Stok Saat Ini</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(totalStockValuation)}
          </p>
        </div>
        <div
          className={`rounded-xl border p-4 ${
            lowStockCount > 0 ? 'border-red-200 bg-red-50/40' : 'border-slate-200 bg-white'
          }`}
        >
          <p className={`text-xs ${lowStockCount > 0 ? 'text-red-700 font-medium' : 'text-slate-500'}`}>
            Material Stok Menipis
          </p>
          <p
            className={`mt-1 text-xl font-bold font-mono tabular-nums ${
              lowStockCount > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {lowStockCount}
          </p>
        </div>
      </div>

      {/* Sub-Tabs: Stock & Pemakaian Bahan */}
      <div className="border-b border-slate-200 flex gap-6 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('stock')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'stock'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Stock Gudang ({warehouseStock.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('usage')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'usage'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Pemakaian Bahan ({materialUsage.length})
        </button>
      </div>

      {/* TAB 1: STOCK GUDANG */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Cari kode, nama material, atau kategori..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 cursor-pointer self-start sm:self-auto">
              <input
                type="checkbox"
                checked={onlyLowStock}
                onChange={(e) => setOnlyLowStock(e.target.checked)}
                className="rounded border-slate-300 text-red-600 focus:ring-red-600"
              />
              <span>Tampilkan Hanya Stok Menipis ({lowStockCount})</span>
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredStock.length === 0 ? (
              <div className="p-12 text-center">
                <Package className="h-10 w-10 text-slate-300 mx-auto" />
                <p className="mt-3 text-sm font-semibold text-slate-800">
                  {warehouseStock.length === 0
                    ? 'Stok Gudang Masih Kosong'
                    : 'Tidak ada barang yang cocok dengan filter'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Penginputan barang ke gudang dilakukan melalui modul Belanja Bahan.
                </p>
                {warehouseStock.length === 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('purchasing')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                  >
                    <span>Catat Belanja Bahan</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Kode</th>
                      <th className="py-3 px-4">Nama Material</th>
                      <th className="py-3 px-4 text-right">Sisa Stock</th>
                      <th className="py-3 px-4 text-right">Batas Min.</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Nilai Stok</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredStock.map((s) => {
                      const qty = Number(s.quantity);
                      const min = Number(s.min_stock);
                      const isLow = qty <= min;

                      return (
                        <tr
                          key={s.id}
                          className={
                            isLow ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50/70'
                          }
                        >
                          <td className="py-3 px-4 font-mono text-xs text-slate-500">
                            {s.item_code || '—'}
                          </td>
                          <td className="py-3 px-4">
                            <p className={`font-semibold ${isLow ? 'text-red-900' : 'text-slate-900'}`}>
                              {s.item_name}
                            </p>
                            <p className="text-xs text-slate-500">{s.category}</p>
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                              isLow ? 'text-red-700' : 'text-slate-900'
                            }`}
                          >
                            {formatNumber(qty)} {s.unit}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                            <button
                              type="button"
                              onClick={() => openMinStockModal(s)}
                              title="Ubah batas minimum"
                              className="inline-flex items-center gap-1 hover:text-blue-700 cursor-pointer"
                            >
                              <span>
                                {formatNumber(min)} {s.unit}
                              </span>
                              <Edit3 className="h-3 w-3 text-slate-400" />
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatRupiah(s.unit_price)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatRupiah(qty * Number(s.unit_price))}
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {isLow ? (
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-100 px-2.5 py-1 text-xs font-semibold text-red-700">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span>Stok Menipis</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                <span>Stok Aman</span>
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Penambahan barang baru dilakukan di modul <strong>Belanja Bahan</strong> dan otomatis masuk ke stok gudang.
          </p>
        </div>
      )}

      {/* TAB 2: PEMAKAIAN BAHAN */}
      {activeTab === 'usage' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <label htmlFor="gudang-usage-project" className="text-xs font-medium text-slate-600">
                Filter Proyek:
              </label>
              <select
                id="gudang-usage-project"
                value={filterProjectId}
                onChange={(e) => setFilterProjectId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-blue-700 focus:outline-none"
              >
                <option value="">Semua Proyek</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-right">
              <span className="text-xs text-slate-500 mr-2">Total Nilai Pemakaian Bahan:</span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {formatRupiah(totalUsageCost)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredUsages.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-slate-800">
                  Belum ada catatan pemakaian bahan
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Pengambilan bahan dari stok gudang dicatat di dalam masing-masing proyek (Proyek &amp; RAB → Penggunaan Bahan).
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                >
                  <span>Buka Proyek &amp; RAB</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Tanggal</th>
                      <th className="py-3 px-4">Proyek Tujuan</th>
                      <th className="py-3 px-4">Material</th>
                      <th className="py-3 px-4">Pengambil &amp; Catatan</th>
                      <th className="py-3 px-4 text-right">Jumlah</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Total Biaya</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredUsages.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatDateID(u.usage_date)}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">
                          {u.project?.name || '—'}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-800">{u.item_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          <p className="font-medium text-slate-700">{u.taken_by || '—'}</p>
                          {u.notes && <p className="text-slate-500">{u.notes}</p>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatNumber(u.quantity)} {u.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatRupiah(u.unit_price)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatRupiah(u.total_cost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL UBAH BATAS MINIMUM STOK */}
      {editingMinStockItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Ubah Batas Minimum Stok
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{editingMinStockItem.item_name}</p>
            </div>
            <form onSubmit={handleSaveMinStock} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Batas Minimum ({editingMinStockItem.unit})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={minStockInput}
                  onChange={(e) => setMinStockInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Badge merah &ldquo;Stok Menipis&rdquo; akan muncul jika sisa stok &le; batas minimum.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingMinStockItem(null)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingMinStock}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingMinStock ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
