import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, PackageCheck, Plus, SlidersHorizontal } from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah } from '../lib/format';
import { getSupabaseClient } from '../lib/supabase';
import { Purchase, PurchaseStatus, WarehouseStock } from '../types/database';
import { useToast } from './Toast';

interface WarehouseReceivingModuleProps {
  purchases: Purchase[];
  warehouseStock: WarehouseStock[];
  onReloadAll: () => Promise<void>;
}

type WarehouseTab = 'receiving' | 'opname';

export function WarehouseReceivingModule({
  purchases,
  warehouseStock,
  onReloadAll,
}: WarehouseReceivingModuleProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<WarehouseTab>('receiving');
  const [processingId, setProcessingId] = useState<string | null>(null);

  // Stock Opname / Manual Adjustment Modal
  const [showStockModal, setShowStockModal] = useState(false);
  const [editingStock, setEditingStock] = useState<WarehouseStock | null>(null);
  const [savingStock, setSavingStock] = useState(false);
  const [stockForm, setStockForm] = useState({
    item_code: '',
    item_name: '',
    category: 'Material Umum',
    unit: 'pcs',
    quantity: '0',
    min_stock: '5',
    unit_price: '0',
  });

  const pendingPurchases = useMemo(
    () => purchases.filter((p) => p.status === PurchaseStatus.BELUM_MASUK),
    [purchases]
  );

  // Terima & Update Stock untuk 1 item pembelian
  const receivePurchaseItem = async (purchase: Purchase) => {
    const client = getSupabaseClient();
    if (!client) return;

    const existing = warehouseStock.find(
      (s) =>
        s.item_name.trim().toLowerCase() === purchase.item_name.trim().toLowerCase() &&
        s.unit.trim().toLowerCase() === purchase.unit.trim().toLowerCase()
    );

    const incomingQty = Number(purchase.quantity);
    const incomingPrice = Number(purchase.unit_price);

    if (existing) {
      const oldQty = Number(existing.quantity);
      const oldPrice = Number(existing.unit_price);
      const newQty = oldQty + incomingQty;
      const weightedPrice =
        newQty > 0 ? (oldQty * oldPrice + incomingQty * incomingPrice) / newQty : incomingPrice;

      const { error: stockErr } = await client
        .from('warehouse_stock')
        .update({
          quantity: newQty,
          unit_price: Math.round(weightedPrice * 100) / 100,
        })
        .eq('id', existing.id);
      if (stockErr) throw stockErr;
    } else {
      const code = `MAT-${Math.floor(1000 + Math.random() * 9000)}`;
      const { error: insertErr } = await client.from('warehouse_stock').insert({
        item_code: code,
        item_name: purchase.item_name.trim(),
        category: purchase.category || 'Material Umum',
        unit: purchase.unit.trim(),
        quantity: incomingQty,
        min_stock: 5,
        unit_price: incomingPrice,
      });
      if (insertErr) throw insertErr;
    }

    const { error: purchaseErr } = await client
      .from('purchases')
      .update({
        status: PurchaseStatus.SUDAH_MASUK,
        received_at: new Date().toISOString(),
      })
      .eq('id', purchase.id);
    if (purchaseErr) throw purchaseErr;
  };

  const handleReceiveSingle = async (purchase: Purchase) => {
    setProcessingId(purchase.id);
    try {
      await receivePurchaseItem(purchase);
      showToast(
        'success',
        'Stok Gudang Diperbarui',
        `${formatNumber(purchase.quantity)} ${purchase.unit} ${purchase.item_name} telah masuk ke gudang.`
      );
      await onReloadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses penerimaan barang.';
      showToast('error', 'Gagal Update Stok', msg);
    } finally {
      setProcessingId(null);
    }
  };

  const openNewStockModal = () => {
    setEditingStock(null);
    setStockForm({
      item_code: `MAT-${Math.floor(1000 + Math.random() * 9000)}`,
      item_name: '',
      category: 'Material Umum',
      unit: 'sak',
      quantity: '0',
      min_stock: '5',
      unit_price: '0',
    });
    setShowStockModal(true);
  };

  const openEditStockModal = (stock: WarehouseStock) => {
    setEditingStock(stock);
    setStockForm({
      item_code: stock.item_code,
      item_name: stock.item_name,
      category: stock.category,
      unit: stock.unit,
      quantity: String(stock.quantity),
      min_stock: String(stock.min_stock),
      unit_price: String(stock.unit_price),
    });
    setShowStockModal(true);
  };

  const handleSaveManualStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;

    const qty = parseFloat(stockForm.quantity);
    const minQty = parseFloat(stockForm.min_stock);
    const price = parseFloat(stockForm.unit_price);

    if (Number.isNaN(qty) || qty < 0 || Number.isNaN(minQty) || minQty < 0 || Number.isNaN(price) || price < 0) {
      showToast('error', 'Angka Tidak Valid', 'Jumlah, batas minimum, dan harga tidak boleh negatif.');
      return;
    }

    setSavingStock(true);
    try {
      const payload = {
        item_code: stockForm.item_code.trim(),
        item_name: stockForm.item_name.trim(),
        category: stockForm.category.trim() || 'Material Umum',
        unit: stockForm.unit.trim() || 'pcs',
        quantity: qty,
        min_stock: minQty,
        unit_price: price,
      };

      if (editingStock) {
        const { error } = await client
          .from('warehouse_stock')
          .update(payload)
          .eq('id', editingStock.id);
        if (error) throw error;
        showToast('success', 'Stock Opname Disimpan', `Stok ${payload.item_name} diperbarui.`);
      } else {
        const { error } = await client.from('warehouse_stock').insert(payload);
        if (error) throw error;
        showToast('success', 'Stok Manual Ditambahkan', payload.item_name);
      }
      setShowStockModal(false);
      await onReloadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan penyesuaian stok.';
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingStock(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Input Stock Gudang (Penerimaan &amp; Opname)
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Verifikasi barang belanja yang masuk ke gudang atau lakukan penyesuaian stok opname manual.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewStockModal}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Stok Manual</span>
        </button>
      </div>

      {/* Sub-Tabs */}
      <div className="border-b border-slate-200 flex gap-6">
        <button
          type="button"
          onClick={() => setActiveTab('receiving')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'receiving'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Verifikasi Barang Masuk ({pendingPurchases.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('opname')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'opname'
              ? 'border-blue-700 text-blue-700'
              : 'border-transparent text-slate-500 hover:text-slate-900'
          }`}
        >
          Penyesuaian / Stock Opname ({warehouseStock.length})
        </button>
      </div>

      {/* TAB 1: VERIFIKASI PENERIMAAN BARANG BELANJA */}
      {activeTab === 'receiving' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {pendingPurchases.length === 0 ? (
            <div className="p-12 text-center">
              <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
              <p className="mt-3 text-base font-semibold text-slate-900">
                Semua Barang Belanja Sudah Diterima
              </p>
              <p className="text-sm text-slate-500 mt-1">
                Tidak ada data pembelanjaan berstatus &ldquo;Belum Masuk Gudang&rdquo; saat ini.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3.5 px-4">No. Nota &amp; Tanggal</th>
                    <th className="py-3.5 px-4">Nama Barang</th>
                    <th className="py-3.5 px-4">Supplier &amp; Alokasi</th>
                    <th className="py-3.5 px-4 text-right">Jumlah</th>
                    <th className="py-3.5 px-4 text-right">Harga Satuan</th>
                    <th className="py-3.5 px-4 text-right">Verifikasi Gudang</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pendingPurchases.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-4 text-xs">
                        <p className="font-mono font-semibold text-slate-900">{p.invoice_number}</p>
                        <p className="text-slate-500 tabular-nums">{formatDateID(p.purchase_date)}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900">{p.item_name}</p>
                        <p className="text-xs text-slate-500">{p.category}</p>
                      </td>
                      <td className="py-3.5 px-4 text-xs">
                        <p className="font-medium text-slate-800">{p.supplier?.name || '—'}</p>
                        <p className="text-slate-500">{p.project?.name || 'Stok Umum Gudang'}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(p.quantity)} {p.unit}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatRupiah(p.unit_price)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={processingId === p.id}
                          onClick={() => handleReceiveSingle(p)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <PackageCheck className="h-4 w-4" />
                          <span>
                            {processingId === p.id
                              ? 'Memproses...'
                              : 'Terima & Update Stock'}
                          </span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STOCK OPNAME & PENYESUAIAN MANUAL */}
      {activeTab === 'opname' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {warehouseStock.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Gudang masih kosong. Terima barang dari modul Belanja Bahan atau klik Tambah Stok Manual.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Kode</th>
                    <th className="py-3 px-4">Nama Material</th>
                    <th className="py-3 px-4 text-right">Stok Fisik</th>
                    <th className="py-3 px-4 text-right">Batas Min.</th>
                    <th className="py-3 px-4 text-right">Harga Satuan</th>
                    <th className="py-3 px-4 text-right">Penyesuaian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {warehouseStock.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">
                        {s.item_code || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900">{s.item_name}</p>
                        <p className="text-xs text-slate-500">{s.category}</p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumber(s.quantity)} {s.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatNumber(s.min_stock)} {s.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatRupiah(s.unit_price)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => openEditStockModal(s)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span>Opname</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL STOCK OPNAME / TAMBAH MANUAL */}
      {showStockModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4 flex items-center gap-2">
              <Edit3 className="h-4 w-4 text-blue-700" />
              <h3 className="text-base font-semibold text-slate-900">
                {editingStock ? 'Stock Opname / Penyesuaian' : 'Tambah Stok Gudang Manual'}
              </h3>
            </div>
            <form onSubmit={handleSaveManualStock} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kode Barang
                  </label>
                  <input
                    type="text"
                    value={stockForm.item_code}
                    onChange={(e) => setStockForm({ ...stockForm, item_code: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Satuan
                  </label>
                  <input
                    type="text"
                    required
                    value={stockForm.unit}
                    onChange={(e) => setStockForm({ ...stockForm, unit: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Material
                </label>
                <input
                  type="text"
                  required
                  value={stockForm.item_name}
                  onChange={(e) => setStockForm({ ...stockForm, item_name: e.target.value })}
                  placeholder="Contoh: Besi Beton 10mm SNI"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kategori
                </label>
                <input
                  type="text"
                  value={stockForm.category}
                  onChange={(e) => setStockForm({ ...stockForm, category: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Stok Saat Ini
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={stockForm.quantity}
                    onChange={(e) => setStockForm({ ...stockForm, quantity: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Batas Min.
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={stockForm.min_stock}
                    onChange={(e) => setStockForm({ ...stockForm, min_stock: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Harga (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={stockForm.unit_price}
                    onChange={(e) => setStockForm({ ...stockForm, unit_price: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStockModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingStock}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingStock ? 'Menyimpan...' : 'Simpan Penyesuaian'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
