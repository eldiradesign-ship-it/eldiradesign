import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Edit3,
  Package,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '../lib/format';
import { updateWarehouseMinStock } from '../lib/db';
import {
  analyzeWarehouseAgainstProjectNeeds,
  LowStockRuleConfig,
  saveLowStockRuleConfig,
} from '../lib/stockAlert';
import { extractErrorMessage } from '../lib/supabase';
import {
  AppModule,
  MaterialUsage,
  Project,
  ProjectRabItem,
  WarehouseStock,
} from '../types/database';
import { useToast } from './Toast';

interface GudangModuleProps {
  projects: Project[];
  allRabItems: ProjectRabItem[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  lowStockConfig: LowStockRuleConfig;
  onUpdateLowStockConfig: (next: LowStockRuleConfig) => void;
  onReloadAll: () => Promise<void>;
  onNavigate: (mod: AppModule) => void;
}

type GudangTab = 'stock' | 'usage';

export function GudangModule({
  projects,
  allRabItems,
  warehouseStock,
  materialUsage,
  lowStockConfig,
  onUpdateLowStockConfig,
  onReloadAll,
  onNavigate,
}: GudangModuleProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<GudangTab>('stock');

  // Stock filter
  const [stockSearch, setStockSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  // Edit Batas Minimum Manual Modal (fallback untuk barang tanpa kebutuhan proyek)
  const [editingMinStockItem, setEditingMinStockItem] = useState<WarehouseStock | null>(null);
  const [minStockInput, setMinStockInput] = useState('5');
  const [savingMinStock, setSavingMinStock] = useState(false);

  // Pemakaian filter
  const [filterProjectId, setFilterProjectId] = useState('');

  const needsAnalysis = useMemo(
    () =>
      analyzeWarehouseAgainstProjectNeeds(
        warehouseStock,
        projects,
        allRabItems,
        materialUsage,
        lowStockConfig
      ),
    [warehouseStock, projects, allRabItems, materialUsage, lowStockConfig]
  );

  const lowStockCount = needsAnalysis.lowStockCount;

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
      const evalInfo = needsAnalysis.byStockId.get(s.id);
      const isLow = evalInfo ? evalInfo.isLow : false;
      return matchText && (!onlyLowStock || isLow);
    });
  }, [warehouseStock, stockSearch, onlyLowStock, needsAnalysis]);

  const filteredUnstockedNeeds = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return needsAnalysis.unstockedNeeds;
    return needsAnalysis.unstockedNeeds.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.projectNames.some((p) => p.toLowerCase().includes(q))
    );
  }, [needsAnalysis.unstockedNeeds, stockSearch]);

  const filteredUsages = useMemo(() => {
    return materialUsage.filter((u) => !filterProjectId || u.project_id === filterProjectId);
  }, [materialUsage, filterProjectId]);

  const totalUsageCost = useMemo(
    () => filteredUsages.reduce((sum, u) => sum + Number(u.total_cost || 0), 0),
    [filteredUsages]
  );

  const updateRuleConfig = (patch: Partial<LowStockRuleConfig>) => {
    const saved = saveLowStockRuleConfig({
      ...lowStockConfig,
      ...patch,
    });
    onUpdateLowStockConfig(saved);
  };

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
            Pantau sisa stok gudang terhadap kebutuhan seluruh proyek aktif serta riwayat pemakaian bahan.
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
            Material Stok Menipis (vs Kebutuhan Proyek)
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
          {/* Pengaturan Acuan Stok Menipis berdasarkan Kebutuhan Semua Project */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <SlidersHorizontal className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">
                    Acuan Status Stok Menipis (Berdasarkan Kebutuhan Semua Proyek Aktif)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Total kebutuhan dihitung dari bahan RAB seluruh proyek yang belum selesai dikurangi bahan yang sudah diambil.
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 self-start lg:self-auto">
                <button
                  type="button"
                  onClick={() => updateRuleConfig({ mode: 'percentage' })}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    lowStockConfig.mode === 'percentage'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Persentase (%)
                </button>
                <button
                  type="button"
                  onClick={() => updateRuleConfig({ mode: 'quantity' })}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    lowStockConfig.mode === 'quantity'
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Angka (Unit)
                </button>
              </div>
            </div>

            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              {lowStockConfig.mode === 'percentage' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-600">
                    Tandai <strong>Stok Menipis</strong> jika stok gudang &lt;
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min="1"
                      max="500"
                      value={lowStockConfig.thresholdPct}
                      onChange={(e) =>
                        updateRuleConfig({
                          thresholdPct: Math.max(1, parseFloat(e.target.value) || 100),
                        })
                      }
                      aria-label="Persentase batas minimum terhadap kebutuhan proyek"
                      className="w-20 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono text-right focus:border-blue-700 focus:outline-none"
                    />
                    <span className="font-mono font-semibold text-slate-700">%</span>
                  </div>
                  <span className="text-slate-600">dari sisa kebutuhan proyek</span>
                  <div className="flex items-center gap-1 ml-1">
                    {[50, 80, 100, 120].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => updateRuleConfig({ thresholdPct: pct })}
                        className={`rounded border px-2 py-0.5 text-[11px] font-mono cursor-pointer ${
                          lowStockConfig.thresholdPct === pct
                            ? 'border-blue-700 bg-blue-50 text-blue-800 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-600">
                    Tandai <strong>Stok Menipis</strong> jika stok gudang &lt; kebutuhan proyek +
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      value={lowStockConfig.bufferQty}
                      onChange={(e) =>
                        updateRuleConfig({
                          bufferQty: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      aria-label="Angka cadangan minimum di atas kebutuhan proyek"
                      className="w-24 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-mono text-right focus:border-blue-700 focus:outline-none"
                    />
                    <span className="text-slate-600">unit cadangan</span>
                  </div>
                  <div className="flex items-center gap-1 ml-1">
                    {[0, 5, 10, 25].map((qty) => (
                      <button
                        key={qty}
                        type="button"
                        onClick={() => updateRuleConfig({ bufferQty: qty })}
                        className={`rounded border px-2 py-0.5 text-[11px] font-mono cursor-pointer ${
                          lowStockConfig.bufferQty === qty
                            ? 'border-blue-700 bg-blue-50 text-blue-800 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        +{qty}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={lowStockConfig.includeInactiveFallback}
                  onChange={(e) =>
                    updateRuleConfig({ includeInactiveFallback: e.target.checked })
                  }
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                <span>Pakai batas min. manual jika belum ada kebutuhan RAB</span>
              </label>
            </div>
          </div>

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

          {/* Peringatan Bahan di RAB Proyek yang Belum Punya Stok Sama Sekali di Gudang */}
          {filteredUnstockedNeeds.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                  <h4 className="text-xs font-semibold text-amber-950">
                    {filteredUnstockedNeeds.length} Bahan Dibutuhkan Proyek Aktif Belum Ada Stok di Gudang
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('purchasing')}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-amber-800 cursor-pointer"
                >
                  <span>Belanja Bahan</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {filteredUnstockedNeeds.slice(0, 6).map((item) => (
                  <div
                    key={item.name}
                    className="rounded-lg border border-amber-200/80 bg-white px-3 py-2 text-xs flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {item.projectNames.join(', ')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-bold text-red-700 tabular-nums">
                        −{formatNumber(item.remainingNeed)} {item.unit}
                      </p>
                      <p className="text-[10px] text-slate-500 font-mono">0% terpenuhi</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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
                      <th className="py-3 px-4 text-right">Kebutuhan Proyek</th>
                      <th className="py-3 px-4 text-right">Selisih &amp; Persentase</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Nilai Stok</th>
                      <th className="py-3 px-4">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredStock.map((s) => {
                      const qty = Number(s.quantity);
                      const min = Number(s.min_stock);
                      const evalInfo = needsAnalysis.byStockId.get(s.id);
                      const isLow = evalInfo ? evalInfo.isLow : false;
                      const remainingNeed = evalInfo?.remainingNeed || 0;
                      const pct = evalInfo?.fulfillmentPct ?? null;
                      const diffQty = evalInfo?.differenceQty ?? qty;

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
                            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                              <span>{s.category}</span>
                              {lowStockConfig.includeInactiveFallback && remainingNeed === 0 && (
                                <button
                                  type="button"
                                  onClick={() => openMinStockModal(s)}
                                  title="Ubah batas minimum manual"
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-blue-700 cursor-pointer"
                                >
                                  <span>· Min manual: {formatNumber(min)}</span>
                                  <Edit3 className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums font-bold ${
                              isLow ? 'text-red-700' : 'text-slate-900'
                            }`}
                          >
                            {formatNumber(qty)} {s.unit}
                          </td>
                          <td className="py-3 px-4 text-right text-xs tabular-nums">
                            {remainingNeed > 0 ? (
                              <div>
                                <p className="font-mono font-semibold text-slate-900">
                                  {formatNumber(remainingNeed)} {s.unit}
                                </p>
                                <p className="text-[11px] text-slate-500">
                                  {evalInfo?.projectCount} proyek
                                  {evalInfo && evalInfo.usedQty > 0
                                    ? ` · RAB ${formatNumber(evalInfo.grossRabNeed)} − Pakai ${formatNumber(evalInfo.usedQty)}`
                                    : ''}
                                </p>
                              </div>
                            ) : (
                              <span className="text-slate-400">0 (Belum ada di RAB)</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right text-xs tabular-nums">
                            {remainingNeed > 0 && pct !== null ? (
                              <div className="space-y-1">
                                <div className="flex items-center justify-end gap-1.5 font-mono">
                                  <span
                                    className={`font-semibold ${
                                      diffQty < 0 ? 'text-red-700' : 'text-emerald-700'
                                    }`}
                                  >
                                    {diffQty < 0
                                      ? `Kurang ${formatNumber(Math.abs(diffQty))}`
                                      : `+${formatNumber(diffQty)}`}{' '}
                                    {s.unit}
                                  </span>
                                  <span className="text-slate-400">·</span>
                                  <span
                                    className={`font-bold ${
                                      isLow ? 'text-red-700' : 'text-slate-700'
                                    }`}
                                  >
                                    {Math.round(pct)}%
                                  </span>
                                </div>
                                <div className="h-1.5 w-28 ml-auto rounded-full bg-slate-100 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      isLow ? 'bg-red-600' : 'bg-emerald-600'
                                    }`}
                                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                                  />
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openMinStockModal(s)}
                                title="Atur batas minimum manual"
                                className="inline-flex items-center gap-1 text-slate-400 hover:text-blue-700 cursor-pointer"
                              >
                                <span className="font-mono">Min. {formatNumber(min)}</span>
                                <Edit3 className="h-3 w-3" />
                              </button>
                            )}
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

      {/* MODAL UBAH BATAS MINIMUM MANUAL */}
      {editingMinStockItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Ubah Batas Minimum Manual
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
                  Berlaku sebagai batas cadangan bila opsi batas min. manual untuk barang tanpa kebutuhan RAB diaktifkan.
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
