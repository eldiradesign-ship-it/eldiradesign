import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Boxes,
  CloudUpload,
  Database,
  Edit3,
  PackagePlus,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteProductionMaterialRecord,
  getLocalFallbackProductionMaterials,
  isSupabaseMode,
  saveProductionMaterialRecord,
  syncLocalFallbackMaterialsToCloud,
} from '../lib/db';
import {
  DEFAULT_MATERIAL_CATEGORIES,
  dedupeCatalogStrings,
  loadCustomMaterialCategories,
  normalizeCatalogKey,
  saveCustomMaterialCategory,
} from '../lib/catalog';
import { formatRupiah } from '../lib/format';
import { extractErrorMessage } from '../lib/supabase';
import { ProductionMaterial, WarehouseStock } from '../types/database';
import { SearchableCombobox } from './SearchableCombobox';
import { useToast } from './Toast';

interface ProductionMaterialsModuleProps {
  productionMaterials: ProductionMaterial[];
  warehouseStock: WarehouseStock[];
  usingLocalFallback: boolean;
  onReloadAll: () => Promise<void>;
  onOpenConnectionSettings: () => void;
  userId: string;
}

export function ProductionMaterialsModule({
  productionMaterials,
  warehouseStock,
  usingLocalFallback,
  onReloadAll,
  onOpenConnectionSettings,
  userId,
}: ProductionMaterialsModuleProps) {
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [importingStock, setImportingStock] = useState(false);
  const [syncingLocal, setSyncingLocal] = useState(false);
  const [customCategories, setCustomCategories] = useState<string[]>(() =>
    loadCustomMaterialCategories()
  );

  const localFallbackItems = useMemo(() => {
    if (usingLocalFallback || !isSupabaseMode()) return [];
    return getLocalFallbackProductionMaterials();
  }, [usingLocalFallback, productionMaterials]);

  const [form, setForm] = useState({
    name: '',
    category: 'Material Bangunan',
    unit: 'pcs',
    unit_price: '',
    notes: '',
  });

  const allCategoryOptions = useMemo(
    () =>
      dedupeCatalogStrings([
        ...DEFAULT_MATERIAL_CATEGORIES,
        ...customCategories,
        ...productionMaterials.map((m) => m.category),
        ...warehouseStock.map((w) => w.category),
      ]),
    [customCategories, productionMaterials, warehouseStock]
  );

  const categories = useMemo(
    () => ['Semua', ...allCategoryOptions],
    [allCategoryOptions]
  );

  const filteredMaterials = useMemo(() => {
    const q = search.trim().toLowerCase();
    return productionMaterials.filter((m) => {
      const matchCat = categoryFilter === 'Semua' || m.category === categoryFilter;
      const matchSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.category.toLowerCase().includes(q) ||
        m.unit.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [productionMaterials, search, categoryFilter]);

  const resetForm = () => {
    setEditingId(null);
    setForm({
      name: '',
      category: 'Material Bangunan',
      unit: 'pcs',
      unit_price: '',
      notes: '',
    });
  };

  const handleEdit = (mat: ProductionMaterial) => {
    setEditingId(mat.id);
    setForm({
      name: mat.name,
      category: mat.category || 'Material Bangunan',
      unit: mat.unit || 'pcs',
      unit_price: String(mat.unit_price),
      notes: mat.notes || '',
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    const price = parseFloat(form.unit_price || '0');

    if (!cleanName) {
      showToast('error', 'Nama Bahan Kosong', 'Masukkan nama bahan produksi.');
      return;
    }
    if (Number.isNaN(price) || price < 0) {
      showToast('error', 'Harga Tidak Valid', 'Harga bahan harus berupa angka positif.');
      return;
    }

    const duplicate = productionMaterials.find(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName) && m.id !== editingId
    );
    if (duplicate) {
      showToast(
        'error',
        'Bahan Sudah Terdaftar',
        `"${duplicate.name}" sudah ada di Database Bahan Produksi. Edit bahan tersebut jika ingin mengubah harga atau satuannya.`
      );
      return;
    }

    setSaving(true);
    try {
      await saveProductionMaterialRecord(
        editingId,
        {
          name: cleanName,
          category: form.category.trim() || 'Material Bangunan',
          unit: form.unit.trim() || 'pcs',
          unit_price: price,
          notes: form.notes.trim(),
        },
        userId
      );
      showToast(
        'success',
        editingId ? 'Bahan Diperbarui' : 'Bahan Ditambahkan',
        `${cleanName} (${formatRupiah(price)}/${form.unit.trim() || 'pcs'})`
      );
      resetForm();
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan data bahan produksi.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (mat: ProductionMaterial) => {
    try {
      await deleteProductionMaterialRecord(mat.id);
      if (editingId === mat.id) resetForm();
      showToast('success', 'Bahan Dihapus', mat.name);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus bahan produksi.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  const handleImportFromWarehouse = async () => {
    const existingKeys = new Set(
      productionMaterials.map(
        (m) => `${m.name.trim().toLowerCase()}__${m.unit.trim().toLowerCase()}`
      )
    );
    const candidates = warehouseStock.filter(
      (s) => !existingKeys.has(`${s.item_name.trim().toLowerCase()}__${s.unit.trim().toLowerCase()}`)
    );

    if (candidates.length === 0) {
      showToast(
        'info',
        'Sudah Sinkron',
        'Seluruh item stok gudang sudah ada di database bahan produksi.'
      );
      return;
    }

    setImportingStock(true);
    try {
      for (const s of candidates) {
        await saveProductionMaterialRecord(
          null,
          {
            name: s.item_name.trim(),
            category: s.category || 'Material Bangunan',
            unit: s.unit.trim() || 'pcs',
            unit_price: Number(s.unit_price || 0),
            notes: `Disalin dari stok gudang (${s.item_code || 'Gudang'})`,
          },
          userId
        );
      }
      showToast(
        'success',
        'Berhasil Disalin',
        `${candidates.length} bahan dari stok gudang ditambahkan ke database bahan produksi.`
      );
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyalin data dari stok gudang.');
      showToast('error', 'Gagal Impor', msg);
    } finally {
      setImportingStock(false);
    }
  };

  const handleSyncLocalToCloud = async () => {
    setSyncingLocal(true);
    try {
      const inserted = await syncLocalFallbackMaterialsToCloud(userId);
      showToast(
        'success',
        'Sinkronisasi Berhasil',
        inserted > 0
          ? `${inserted} bahan produksi berhasil dipindahkan ke Supabase Cloud.`
          : 'Data bahan lokal sudah tersedia di Supabase Cloud dan telah dirapikan.'
      );
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyinkronkan data lokal ke Supabase.');
      showToast('error', 'Gagal Sinkronisasi', msg);
    } finally {
      setSyncingLocal(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Database Bahan Produksi</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Daftar master nama bahan dan harga satuan acuan untuk diinput pada setiap item RAB proyek.
          </p>
        </div>

        {warehouseStock.length > 0 && (
          <button
            type="button"
            onClick={handleImportFromWarehouse}
            disabled={importingStock}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer self-start sm:self-auto whitespace-nowrap"
          >
            <PackagePlus className="h-4 w-4 text-blue-700" />
            <span>{importingStock ? 'Menyalin...' : 'Salin dari Stok Gudang'}</span>
          </button>
        )}
      </div>

      {usingLocalFallback && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900">
              Tabel <strong>production_materials</strong> belum tersedia di Supabase Anda, sehingga data sementara disimpan di browser ini. Klik <strong>Lihat SQL Terbaru</strong>, salin SQL-nya, lalu jalankan di <strong>Supabase → SQL Editor → Run</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenConnectionSettings}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <Database className="h-3.5 w-3.5" />
            <span>Lihat SQL Terbaru</span>
          </button>
        </div>
      )}

      {!usingLocalFallback && localFallbackItems.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CloudUpload className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
            <p className="text-xs text-blue-950">
              Tabel <strong>production_materials</strong> di Supabase sudah aktif! Ada{' '}
              <strong>{localFallbackItems.length} bahan</strong> yang sebelumnya tersimpan di browser ini (termasuk{' '}
              <strong>{localFallbackItems[0].name}</strong>). Sinkronkan sekarang agar bisa diakses dari semua komputer.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSyncLocalToCloud}
            disabled={syncingLocal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer shrink-0 self-start sm:self-auto"
          >
            <CloudUpload className="h-3.5 w-3.5" />
            <span>{syncingLocal ? 'Menyinkronkan...' : `Sinkronkan ${localFallbackItems.length} Bahan ke Cloud`}</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Form Ringkas Input Bahan & Harga */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {editingId ? 'Edit Bahan Produksi' : 'Input Bahan Produksi Baru'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                <span>Batal Edit</span>
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nama Bahan Produksi
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Contoh: Semen 50kg / Besi 10mm / Triplek 12mm"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Satuan</label>
              <input
                type="text"
                required
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                placeholder="zak / btg / lbr / m3"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Harga Satuan (Rp)
              </label>
              <input
                type="number"
                min="0"
                required
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                placeholder="65000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
            <SearchableCombobox
              value={form.category}
              options={allCategoryOptions.map((cat) => ({
                id: cat,
                label: cat,
              }))}
              onSelect={(opt) => setForm({ ...form, category: opt.label })}
              onCreateNew={(typed) => {
                const res = saveCustomMaterialCategory(typed, allCategoryOptions);
                if (!res) return;
                setCustomCategories(loadCustomMaterialCategories());
                setForm({ ...form, category: res.label });
                showToast(
                  res.created ? 'success' : 'info',
                  res.created ? 'Kategori Ditambahkan' : 'Kategori Sudah Ada',
                  res.label
                );
              }}
              createNewLabel={(typed) => `Tambah kategori "${typed}"`}
              placeholder="Cari atau tambah kategori..."
              inputClassName="py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Keterangan / Spesifikasi (Opsional)
            </label>
            <input
              type="text"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Merk, ukuran, atau toko langganan"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>
              {saving
                ? 'Menyimpan...'
                : editingId
                  ? 'Perbarui Bahan'
                  : 'Simpan ke Database Bahan'}
            </span>
          </button>
        </form>

        {/* Tabel Daftar Database Bahan */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama bahan, satuan, atau keterangan..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter kategori bahan"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-700 focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex items-center justify-between text-xs text-slate-600">
              <span className="font-medium tabular-nums">
                Menampilkan {filteredMaterials.length} dari {productionMaterials.length} bahan produksi
              </span>
            </div>

            {filteredMaterials.length === 0 ? (
              <div className="p-12 text-center">
                <Boxes className="h-9 w-9 text-slate-300 mx-auto" />
                <p className="mt-2.5 text-sm font-semibold text-slate-900">
                  Belum ada data bahan produksi
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  Tambahkan nama bahan beserta harga satuannya di form sebelah kiri agar bisa langsung dipilih saat menyusun item RAB.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Nama Bahan</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4 text-center">Satuan</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredMaterials.map((mat) => (
                      <tr
                        key={mat.id}
                        className={`hover:bg-slate-50/80 ${
                          editingId === mat.id ? 'bg-blue-50/40' : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{mat.name}</p>
                          {mat.notes && (
                            <p className="text-xs text-slate-500 mt-0.5">{mat.notes}</p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">{mat.category}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-mono text-slate-700">
                            {mat.unit}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatRupiah(mat.unit_price)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleEdit(mat)}
                            aria-label={`Edit ${mat.name}`}
                            className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            <Edit3 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(mat)}
                            aria-label={`Hapus ${mat.name}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
