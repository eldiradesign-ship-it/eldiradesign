import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardCheck, Search } from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah, todayISODate } from '../lib/format';
import { getSupabaseClient } from '../lib/supabase';
import { MaterialUsage, Project, WarehouseStock } from '../types/database';
import { useToast } from './Toast';

interface MaterialUsageModuleProps {
  projects: Project[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  onReloadAll: () => Promise<void>;
  userId: string;
}

type UsageTab = 'input' | 'by-project' | 'current-stock' | 'remaining-stock';

export function MaterialUsageModule({
  projects,
  warehouseStock,
  materialUsage,
  onReloadAll,
  userId,
}: MaterialUsageModuleProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<UsageTab>('input');

  // Form Pengambilan Bahan State
  const [targetProjectId, setTargetProjectId] = useState('');
  const [selectedStockId, setSelectedStockId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [usageDate, setUsageDate] = useState(todayISODate());
  const [takenBy, setTakenBy] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Report Filters
  const [filterProjectId, setFilterProjectId] = useState('');
  const [stockSearch, setStockSearch] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);

  const selectedStock = useMemo(
    () => warehouseStock.find((s) => s.id === selectedStockId) || null,
    [warehouseStock, selectedStockId]
  );

  const qtyNum = parseFloat(quantity || '0');
  const exceedsStock =
    selectedStock !== null && !Number.isNaN(qtyNum) && qtyNum > Number(selectedStock.quantity);

  const estimatedCost =
    selectedStock !== null && !Number.isNaN(qtyNum) && qtyNum > 0
      ? qtyNum * Number(selectedStock.unit_price)
      : 0;

  const handleSubmitUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;

    if (!targetProjectId) {
      showToast('error', 'Proyek Belum Dipilih', 'Pilih proyek tujuan penggunaan material.');
      return;
    }
    if (!selectedStock) {
      showToast('error', 'Material Belum Dipilih', 'Pilih material dari stok gudang.');
      return;
    }
    if (Number.isNaN(qtyNum) || qtyNum <= 0) {
      showToast('error', 'Jumlah Tidak Valid', 'Jumlah pengambilan harus lebih dari 0.');
      return;
    }
    if (qtyNum > Number(selectedStock.quantity)) {
      showToast(
        'error',
        'Stok Tidak Mencukupi',
        `Stok tersedia hanya ${formatNumber(selectedStock.quantity)} ${selectedStock.unit}.`
      );
      return;
    }

    setSubmitting(true);
    try {
      const remainingQty = Number(selectedStock.quantity) - qtyNum;

      // Atomic conditional update: only succeeds if DB quantity is still >= qtyNum
      const { data: updatedStock, error: updateErr } = await client
        .from('warehouse_stock')
        .update({ quantity: remainingQty })
        .eq('id', selectedStock.id)
        .gte('quantity', qtyNum)
        .select()
        .single();

      if (updateErr || !updatedStock) {
        throw new Error(
          'Stok gudang telah berubah atau tidak mencukupi. Muat ulang data lalu coba lagi.'
        );
      }

      const { error: usageErr } = await client.from('material_usage').insert({
        project_id: targetProjectId,
        warehouse_stock_id: selectedStock.id,
        item_name: selectedStock.item_name,
        unit: selectedStock.unit,
        quantity: qtyNum,
        unit_price: Number(selectedStock.unit_price),
        usage_date: usageDate || todayISODate(),
        taken_by: takenBy.trim(),
        notes: notes.trim(),
        created_by: userId,
      });

      if (usageErr) throw usageErr;

      showToast(
        'success',
        'Penggunaan Bahan Dicatat',
        `${formatNumber(qtyNum)} ${selectedStock.unit} ${selectedStock.item_name} otomatis masuk ke realisasi biaya proyek.`
      );
      setSelectedStockId('');
      setQuantity('');
      setTakenBy('');
      setNotes('');
      await onReloadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencatat penggunaan bahan.';
      showToast('error', 'Gagal Memproses', msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Report 1: Penggunaan per Proyek
  const filteredUsages = useMemo(() => {
    return materialUsage.filter((u) => !filterProjectId || u.project_id === filterProjectId);
  }, [materialUsage, filterProjectId]);

  const totalFilteredUsageCost = useMemo(
    () => filteredUsages.reduce((sum, u) => sum + Number(u.total_cost || 0), 0),
    [filteredUsages]
  );

  // Report 2 & 3: Stok Gudang & Sisa Stok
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

  const totalStockValuation = useMemo(
    () =>
      warehouseStock.reduce(
        (sum, s) => sum + Number(s.quantity || 0) * Number(s.unit_price || 0),
        0
      ),
    [warehouseStock]
  );

  const lowStockCount = useMemo(
    () => warehouseStock.filter((s) => Number(s.quantity) <= Number(s.min_stock)).length,
    [warehouseStock]
  );

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Penggunaan Bahan &amp; Laporan Inventaris
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Keluarkan bahan dari gudang ke proyek tujuan dan pantau laporan stok secara real-time.
        </p>
      </div>

      {/* Sub-Tabs */}
      <div className="border-b border-slate-200 flex gap-6 overflow-x-auto">
        {[
          { id: 'input', label: 'Form Penggunaan Bahan' },
          { id: 'by-project', label: 'Laporan Penggunaan per Proyek' },
          { id: 'current-stock', label: 'Laporan Stock Gudang' },
          { id: 'remaining-stock', label: `Laporan Sisa Stock (${lowStockCount} Menipis)` },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id as UsageTab)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === tab.id
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FORM INPUT PENGGUNAAN BAHAN */}
      {activeTab === 'input' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSubmitUsage}
            className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Form Pengambilan Material Gudang
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Proyek Tujuan
                </label>
                <select
                  required
                  value={targetProjectId}
                  onChange={(e) => setTargetProjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="">-- Pilih Proyek --</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.client_name})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Pengambilan
                </label>
                <input
                  type="date"
                  required
                  value={usageDate}
                  onChange={(e) => setUsageDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Barang dari Stok Gudang
                </label>
                <select
                  required
                  value={selectedStockId}
                  onChange={(e) => setSelectedStockId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="">-- Pilih Material Gudang --</option>
                  {warehouseStock.map((s) => (
                    <option key={s.id} value={s.id} disabled={Number(s.quantity) <= 0}>
                      {s.item_name} — Tersedia: {formatNumber(s.quantity)} {s.unit} (
                      {formatRupiah(s.unit_price)}/{s.unit})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Jumlah Diambil {selectedStock ? `(${selectedStock.unit})` : ''}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="0"
                  className={`w-full rounded-lg border px-3 py-2 text-sm font-mono focus:outline-none ${
                    exceedsStock
                      ? 'border-red-500 bg-red-50 text-red-900 focus:border-red-600'
                      : 'border-slate-300 focus:border-blue-700'
                  }`}
                />
                {exceedsStock && selectedStock && (
                  <p className="mt-1 text-xs font-medium text-red-600">
                    Melebihi stok tersedia ({formatNumber(selectedStock.quantity)}{' '}
                    {selectedStock.unit}).
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Diambil Oleh / Mandor
                </label>
                <input
                  type="text"
                  value={takenBy}
                  onChange={(e) => setTakenBy(e.target.value)}
                  placeholder="Contoh: Pak Budi (Mandor)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Keperluan / Catatan
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Pengecoran kolom lantai 1"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-slate-500">Nilai Beban Biaya ke Proyek</p>
                <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(estimatedCost)}
                </p>
              </div>
              <button
                type="submit"
                disabled={submitting || exceedsStock}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <ClipboardCheck className="h-4 w-4" />
                <span>{submitting ? 'Memproses...' : 'Catat Pengeluaran Bahan'}</span>
              </button>
            </div>
          </form>

          {/* Info Card Stok Terpilih */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 h-fit space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Informasi Stok Terpilih</h3>
            {!selectedStock ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                Pilih salah satu material gudang di sebelah kiri untuk melihat sisa stok, harga
                satuan rata-rata, dan dampak biayanya terhadap realisasi proyek.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Nama Material</p>
                  <p className="font-semibold text-slate-900">{selectedStock.item_name}</p>
                </div>
                <div className="flex justify-between py-2 border-y border-slate-100">
                  <span className="text-xs text-slate-500">Stok Tersedia</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900">
                    {formatNumber(selectedStock.quantity)} {selectedStock.unit}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs text-slate-500">Harga Satuan</span>
                  <span className="font-mono tabular-nums text-slate-800">
                    {formatRupiah(selectedStock.unit_price)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs text-slate-500">Sisa Setelah Diambil</span>
                  <span className="font-mono font-semibold tabular-nums text-blue-700">
                    {formatNumber(
                      Math.max(0, Number(selectedStock.quantity) - (Number.isNaN(qtyNum) ? 0 : qtyNum))
                    )}{' '}
                    {selectedStock.unit}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: LAPORAN PENGGUNAAN BERDASARKAN PROJECT */}
      {activeTab === 'by-project' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex items-center gap-3">
              <label htmlFor="filter-usage-project" className="text-xs font-medium text-slate-600">
                Filter Proyek:
              </label>
              <select
                id="filter-usage-project"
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
              <span className="text-xs text-slate-500 mr-2">Total Realisasi Bahan:</span>
              <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                {formatRupiah(totalFilteredUsageCost)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredUsages.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada riwayat penggunaan bahan tercatat.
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

      {/* TAB 3: LAPORAN STOCK GUDANG SAAT INI */}
      {activeTab === 'current-stock' && (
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
            <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs">
              <span className="text-slate-500 mr-2">Total Valuasi Stok Gudang:</span>
              <span className="font-bold font-mono tabular-nums text-slate-900 text-sm">
                {formatRupiah(totalStockValuation)}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredStock.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Data stok gudang masih kosong.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Kode</th>
                      <th className="py-3 px-4">Material</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4 text-right">Stok Tersedia</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Nilai Aset Stok</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredStock.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono text-xs text-slate-500">
                          {s.item_code || '—'}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">{s.item_name}</td>
                        <td className="py-3 px-4 text-xs text-slate-600">{s.category}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatNumber(s.quantity)} {s.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatRupiah(s.unit_price)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatRupiah(Number(s.quantity) * Number(s.unit_price))}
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

      {/* TAB 4: LAPORAN SISA STOCK (DENGAN BADGE MERAH STOK MENIPIS) */}
      {activeTab === 'remaining-stock' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Cari nama material..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 cursor-pointer">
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
              <div className="p-10 text-center text-sm text-slate-500">
                Tidak ada material yang sesuai kriteria.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Nama Material</th>
                      <th className="py-3 px-4 text-right">Sisa Stock</th>
                      <th className="py-3 px-4 text-right">Batas Minimum</th>
                      <th className="py-3 px-4 text-right">Selisih</th>
                      <th className="py-3 px-4">Status Ketersediaan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredStock.map((s) => {
                      const qty = Number(s.quantity);
                      const min = Number(s.min_stock);
                      const isLow = qty <= min;
                      const diff = qty - min;

                      return (
                        <tr
                          key={s.id}
                          className={isLow ? 'bg-red-50/40 hover:bg-red-50/70' : 'hover:bg-slate-50/70'}
                        >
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
                            {formatNumber(min)} {s.unit}
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono tabular-nums text-xs font-medium ${
                              isLow ? 'text-red-700' : 'text-emerald-700'
                            }`}
                          >
                            {diff >= 0 ? `+${formatNumber(diff)}` : formatNumber(diff)} {s.unit}
                          </td>
                          <td className="py-3 px-4">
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
        </div>
      )}
    </div>
  );
}
