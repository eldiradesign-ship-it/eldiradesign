import React, { useMemo, useState } from 'react';
import {
  Building,
  Edit3,
  Plus,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import {
  formatDateID,
  formatNumber,
  formatRupiah,
  generateInvoiceCode,
  todayISODate,
} from '../lib/format';
import {
  DEFAULT_MATERIAL_CATEGORIES,
  dedupeCatalogStrings,
  loadCustomMaterialCategories,
  saveCustomMaterialCategory,
} from '../lib/catalog';
import {
  createPurchaseRecords,
  deletePurchaseRecord,
  deleteSupplierRecord,
  saveSupplierRecord,
} from '../lib/db';
import { extractErrorMessage } from '../lib/supabase';
import {
  ProductionMaterial,
  Project,
  Purchase,
  PurchaseStatus,
  Supplier,
} from '../types/database';
import { SearchableCombobox } from './SearchableCombobox';
import { useToast } from './Toast';

interface PurchasingModuleProps {
  suppliers: Supplier[];
  projects: Project[];
  purchases: Purchase[];
  productionMaterials: ProductionMaterial[];
  onReloadAll: () => Promise<void>;
  userId: string;
}

type PurchasingTab = 'form' | 'report' | 'suppliers';

interface DraftPurchaseItem {
  key: string;
  item_name: string;
  category: string;
  quantity: string;
  unit: string;
  unit_price: string;
}

export function PurchasingModule({
  suppliers,
  projects,
  purchases,
  productionMaterials,
  onReloadAll,
  userId,
}: PurchasingModuleProps) {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<PurchasingTab>('form');

  // Form Belanja State
  const [invoiceNumber, setInvoiceNumber] = useState(generateInvoiceCode());
  const [purchaseDate, setPurchaseDate] = useState(todayISODate());
  const [supplierId, setSupplierId] = useState('');
  const [projectId, setProjectId] = useState(''); // '' = Stok Umum
  const [notes, setNotes] = useState('');
  const [draftItems, setDraftItems] = useState<DraftPurchaseItem[]>([
    {
      key: '1',
      item_name: '',
      category: 'Semen & Perekat',
      quantity: '1',
      unit: 'sak',
      unit_price: '',
    },
  ]);
  const [submittingPurchase, setSubmittingPurchase] = useState(false);

  // Custom Categories State (shared & deduplicated across app)
  const [customCategories, setCustomCategories] = useState<string[]>(() =>
    loadCustomMaterialCategories()
  );
  const [showAddCategoryBar, setShowAddCategoryBar] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  const allCategories = useMemo(
    () =>
      dedupeCatalogStrings([
        ...DEFAULT_MATERIAL_CATEGORIES,
        ...customCategories,
        ...productionMaterials.map((m) => m.category),
        ...purchases.map((p) => p.category),
        ...suppliers.map((s) => s.category),
      ]),
    [customCategories, productionMaterials, purchases, suppliers]
  );

  const materialOptions = useMemo(
    () =>
      productionMaterials.map((m) => ({
        id: m.id,
        label: m.name,
        sublabel: `${m.category} · ${formatRupiah(m.unit_price)}/${m.unit}`,
        badge: m.unit,
      })),
    [productionMaterials]
  );

  const categoryOptions = useMemo(
    () => allCategories.map((cat) => ({ id: cat, label: cat })),
    [allCategories]
  );

  const saveCustomCategoryName = (rawName: string): string | null => {
    const res = saveCustomMaterialCategory(rawName, allCategories);
    if (!res) {
      showToast('error', 'Nama Kategori Kosong', 'Masukkan nama kategori terlebih dahulu.');
      return null;
    }
    if (!res.created) {
      showToast(
        'info',
        'Kategori Sudah Tersedia',
        `Kategori "${res.label}" sudah ada sehingga langsung dipilih untuk menghindari data ganda.`
      );
      return res.label;
    }
    setCustomCategories(loadCustomMaterialCategories());
    showToast('success', 'Kategori Ditambahkan', `Kategori "${res.label}" siap digunakan.`);
    return res.label;
  };

  // Report Filter State
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const [filterSupplierId, setFilterSupplierId] = useState('');
  const [filterProjectId, setFilterProjectId] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('Semua');

  // Supplier Modal / Form State
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [savingSupplier, setSavingSupplier] = useState(false);
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    contact_person: '',
    phone: '',
    address: '',
    category: 'Material Bangunan',
  });

  const addDraftItem = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        key: `${Date.now()}-${Math.random()}`,
        item_name: '',
        category: 'Material Umum',
        quantity: '1',
        unit: 'pcs',
        unit_price: '',
      },
    ]);
  };

  const removeDraftItem = (key: string) => {
    if (draftItems.length <= 1) return;
    setDraftItems((prev) => prev.filter((item) => item.key !== key));
  };

  const updateDraftItem = (key: string, field: keyof DraftPurchaseItem, value: string) => {
    setDraftItems((prev) =>
      prev.map((item) => (item.key === key ? { ...item, [field]: value } : item))
    );
  };

  const draftGrandTotal = useMemo(() => {
    return draftItems.reduce((sum, item) => {
      const q = parseFloat(item.quantity || '0');
      const p = parseFloat(item.unit_price || '0');
      if (Number.isNaN(q) || Number.isNaN(p)) return sum;
      return sum + q * p;
    }, 0);
  }, [draftItems]);

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!supplierId) {
      showToast('error', 'Supplier Belum Dipilih', 'Silakan pilih toko/supplier terlebih dahulu.');
      return;
    }

    const validRows = draftItems.map((item) => ({
      invoice_number: invoiceNumber.trim() || generateInvoiceCode(),
      purchase_date: purchaseDate || todayISODate(),
      supplier_id: supplierId,
      project_id: projectId || null,
      item_name: item.item_name.trim(),
      category: item.category,
      quantity: parseFloat(item.quantity),
      unit: item.unit.trim() || 'pcs',
      unit_price: parseFloat(item.unit_price || '0'),
      status: PurchaseStatus.BELUM_MASUK,
      notes: notes.trim(),
      created_by: userId,
    }));

    for (const row of validRows) {
      if (!row.item_name) {
        showToast('error', 'Nama Barang Kosong', 'Setiap baris barang wajib diisi namanya.');
        return;
      }
      if (Number.isNaN(row.quantity) || row.quantity <= 0) {
        showToast('error', 'Jumlah Tidak Valid', `Jumlah untuk "${row.item_name}" harus > 0.`);
        return;
      }
      if (Number.isNaN(row.unit_price) || row.unit_price < 0) {
        showToast('error', 'Harga Tidak Valid', `Harga satuan "${row.item_name}" tidak valid.`);
        return;
      }
    }

    setSubmittingPurchase(true);
    try {
      await createPurchaseRecords(validRows);
      showToast(
        'success',
        'Pembelanjaan Dicatat & Masuk Gudang',
        `${validRows.length} item belanja (${invoiceNumber}) otomatis ditambahkan ke stok Gudang.`
      );
      setInvoiceNumber(generateInvoiceCode());
      setNotes('');
      setDraftItems([
        {
          key: `${Date.now()}`,
          item_name: '',
          category: 'Semen & Perekat',
          quantity: '1',
          unit: 'sak',
          unit_price: '',
        },
      ]);
      await onReloadAll();
      setActiveTab('report');
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan data pembelanjaan.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSubmittingPurchase(false);
    }
  };

  const handleDeletePurchase = async (purchase: Purchase) => {
    if (purchase.status === PurchaseStatus.SUDAH_MASUK) {
      showToast(
        'warning',
        'Tidak Dapat Dihapus',
        'Barang yang sudah masuk gudang tidak dapat dihapus untuk menjaga akurasi stok.'
      );
      return;
    }
    try {
      await deletePurchaseRecord(purchase.id);
      showToast('success', 'Item Belanja Dihapus', purchase.item_name);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus item belanja.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  // Filtered Purchases
  const filteredPurchases = useMemo(() => {
    return purchases.filter((p) => {
      if (filterStartDate && p.purchase_date < filterStartDate) return false;
      if (filterEndDate && p.purchase_date > filterEndDate) return false;
      if (filterSupplierId && p.supplier_id !== filterSupplierId) return false;
      if (filterProjectId === '__umum__' && p.project_id !== null) return false;
      if (filterProjectId && filterProjectId !== '__umum__' && p.project_id !== filterProjectId)
        return false;
      if (filterStatus !== 'Semua' && p.status !== filterStatus) return false;
      return true;
    });
  }, [purchases, filterStartDate, filterEndDate, filterSupplierId, filterProjectId, filterStatus]);

  const filteredTotalAmount = useMemo(
    () => filteredPurchases.reduce((sum, p) => sum + Number(p.total_price || 0), 0),
    [filteredPurchases]
  );

  // Supplier Handlers
  const openNewSupplier = () => {
    setEditingSupplier(null);
    setSupplierForm({
      name: '',
      contact_person: '',
      phone: '',
      address: '',
      category: 'Material Bangunan',
    });
    setShowSupplierModal(true);
  };

  const openEditSupplier = (s: Supplier) => {
    setEditingSupplier(s);
    setSupplierForm({
      name: s.name,
      contact_person: s.contact_person,
      phone: s.phone,
      address: s.address,
      category: s.category,
    });
    setShowSupplierModal(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();

    setSavingSupplier(true);
    try {
      const payload = {
        name: supplierForm.name.trim(),
        contact_person: supplierForm.contact_person.trim(),
        phone: supplierForm.phone.trim(),
        address: supplierForm.address.trim(),
        category: supplierForm.category.trim() || 'Material Bangunan',
      };

      const savedId = await saveSupplierRecord(editingSupplier?.id || null, payload);
      if (!editingSupplier && savedId) {
        setSupplierId(savedId);
      }
      showToast(
        'success',
        editingSupplier ? 'Supplier Diperbarui' : 'Supplier Ditambahkan',
        payload.name
      );
      setShowSupplierModal(false);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan supplier.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleDeleteSupplier = async (s: Supplier) => {
    try {
      await deleteSupplierRecord(s.id);
      showToast('success', 'Supplier Dihapus', s.name);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(
        err,
        'Supplier tidak bisa dihapus karena sudah memiliki riwayat belanja.'
      );
      showToast('error', 'Gagal Menghapus Supplier', msg);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Belanja Bahan Project (Purchasing)</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Setiap penginputan pembelanjaan bahan akan langsung menambah stok di Gudang secara otomatis.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewSupplier}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto whitespace-nowrap"
        >
          <Building className="h-4 w-4" />
          <span>Tambah Supplier Baru</span>
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-slate-200 flex gap-6 overflow-x-auto">
        {[
          { id: 'form', label: 'Form Pembelanjaan' },
          { id: 'report', label: `Laporan Pembelanjaan (${purchases.length})` },
          { id: 'suppliers', label: `Master Supplier (${suppliers.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id as PurchasingTab)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === t.id
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: FORM PEMBELANJAAN */}
      {activeTab === 'form' && (
        <form onSubmit={handleSubmitPurchase} className="rounded-xl border border-slate-200 bg-white p-6 space-y-6">
          {suppliers.length === 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-amber-900">
                Belum ada supplier terdaftar. Tambahkan minimal 1 supplier sebelum mencatat pembelanjaan.
              </p>
              <button
                type="button"
                onClick={openNewSupplier}
                className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 cursor-pointer shrink-0 self-start"
              >
                + Tambah Supplier
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Toko / Supplier
              </label>
              <select
                required
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              >
                <option value="">-- Pilih Supplier --</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Alokasi Proyek / Stok
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              >
                <option value="">Stok Umum Gudang</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                No. Nota / PO
              </label>
              <input
                type="text"
                required
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Pembelian
              </label>
              <input
                type="date"
                required
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Daftar Barang Dibeli</h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddCategoryBar((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Kategori</span>
                </button>
                <button
                  type="button"
                  onClick={addDraftItem}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Baris Barang</span>
                </button>
              </div>
            </div>

            {showAddCategoryBar && (
              <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const added = saveCustomCategoryName(newCategoryName);
                      if (added) {
                        if (draftItems.length > 0) {
                          updateDraftItem(draftItems[draftItems.length - 1].key, 'category', added);
                        }
                        setNewCategoryName('');
                        setShowAddCategoryBar(false);
                      }
                    }
                  }}
                  placeholder="Ketik nama kategori baru (misal: Aksesoris HPL / Kaca & Aluminium)"
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const added = saveCustomCategoryName(newCategoryName);
                      if (added) {
                        if (draftItems.length > 0) {
                          updateDraftItem(draftItems[draftItems.length - 1].key, 'category', added);
                        }
                        setNewCategoryName('');
                        setShowAddCategoryBar(false);
                      }
                    }}
                    className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                  >
                    Simpan Kategori
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddCategoryBar(false);
                      setNewCategoryName('');
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-950">
              Pilih material dari daftar <strong>Bahan Produksi</strong> agar tidak ganda. Jika bahan yang sama dibeli kembali dengan harga berbeda, harga stok Gudang &amp; Bahan Produksi otomatis dihitung <strong>rata-rata tertimbang</strong>.
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-3">Nama Barang / Material (Bahan Produksi)</th>
                    <th className="py-2.5 px-3 w-52">Kategori</th>
                    <th className="py-2.5 px-3 w-24">Jumlah</th>
                    <th className="py-2.5 px-3 w-24">Satuan</th>
                    <th className="py-2.5 px-3 w-40">Harga Satuan (Rp)</th>
                    <th className="py-2.5 px-3 w-36 text-right">Subtotal</th>
                    <th className="py-2.5 px-3 w-12" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draftItems.map((item) => {
                    const qty = parseFloat(item.quantity || '0');
                    const price = parseFloat(item.unit_price || '0');
                    const subtotal =
                      !Number.isNaN(qty) && !Number.isNaN(price) ? qty * price : 0;

                    return (
                      <tr key={item.key}>
                        <td className="p-2.5">
                          <SearchableCombobox
                            required
                            value={item.item_name}
                            options={materialOptions}
                            onSelect={(opt) => {
                              const mat = productionMaterials.find((m) => m.id === opt.id);
                              setDraftItems((prev) =>
                                prev.map((row) =>
                                  row.key === item.key
                                    ? {
                                        ...row,
                                        item_name: mat ? mat.name : opt.label,
                                        category: mat?.category || row.category,
                                        unit: mat?.unit || row.unit,
                                        unit_price: mat
                                          ? String(mat.unit_price)
                                          : row.unit_price,
                                      }
                                    : row
                                )
                              );
                            }}
                            onCreateNew={(typed) => {
                              updateDraftItem(item.key, 'item_name', typed);
                            }}
                            createNewLabel={(typed) =>
                              `Tambah bahan baru "${typed}" ke Bahan Produksi`
                            }
                            placeholder="Ketik & pilih dari Bahan Produksi..."
                            emptyText="Belum ada bahan produksi yang cocok."
                            inputClassName="py-1.5 text-sm"
                          />
                        </td>
                        <td className="p-2.5">
                          <SearchableCombobox
                            value={item.category}
                            options={categoryOptions}
                            onSelect={(opt) => updateDraftItem(item.key, 'category', opt.label)}
                            onCreateNew={(typed) => {
                              const added = saveCustomCategoryName(typed);
                              if (added) {
                                updateDraftItem(item.key, 'category', added);
                              }
                            }}
                            createNewLabel={(typed) => `Tambah kategori "${typed}"`}
                            placeholder="Pilih / cari kategori..."
                            emptyText="Kategori tidak ditemukan."
                            inputClassName="py-1.5 text-xs"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={item.quantity}
                            onChange={(e) =>
                              updateDraftItem(item.key, 'quantity', e.target.value)
                            }
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="text"
                            required
                            value={item.unit}
                            onChange={(e) => updateDraftItem(item.key, 'unit', e.target.value)}
                            placeholder="sak"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </td>
                        <td className="p-2.5">
                          <input
                            type="number"
                            min="0"
                            required
                            value={item.unit_price}
                            onChange={(e) =>
                              updateDraftItem(item.key, 'unit_price', e.target.value)
                            }
                            placeholder="65000"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </td>
                        <td className="p-2.5 text-right font-mono tabular-nums text-sm font-medium text-slate-900">
                          {formatRupiah(subtotal)}
                        </td>
                        <td className="p-2.5 text-center">
                          <button
                            type="button"
                            disabled={draftItems.length <= 1}
                            onClick={() => removeDraftItem(item.key)}
                            className="p-1 text-slate-400 hover:text-red-700 disabled:opacity-30 cursor-pointer"
                            aria-label="Hapus baris"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2 border-t border-slate-100">
            <div className="flex-1 max-w-md">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catatan Pembelian (Opsional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Dikirim ke gudang utama hari ini"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-6">
              <div className="text-right">
                <p className="text-xs text-slate-500">Total Pembelanjaan</p>
                <p className="text-xl font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(draftGrandTotal)}
                </p>
              </div>
              <button
                type="submit"
                disabled={submittingPurchase || suppliers.length === 0}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShoppingCart className="h-4 w-4" />
                <span>{submittingPurchase ? 'Menyimpan...' : 'Simpan Belanja'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* TAB 2: LAPORAN PEMBELANJAAN */}
      {activeTab === 'report' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Dari Tanggal</label>
              <input
                type="date"
                value={filterStartDate}
                onChange={(e) => setFilterStartDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Sampai Tanggal</label>
              <input
                type="date"
                value={filterEndDate}
                onChange={(e) => setFilterEndDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Supplier</label>
              <select
                value={filterSupplierId}
                onChange={(e) => setFilterSupplierId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
              >
                <option value="">Semua Supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Proyek / Alokasi</label>
              <select
                value={filterProjectId}
                onChange={(e) => setFilterProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
              >
                <option value="">Semua Alokasi</option>
                <option value="__umum__">Stok Umum Gudang</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Status Gudang</label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
              >
                <option value="Semua">Semua Status</option>
                <option value={PurchaseStatus.BELUM_MASUK}>Belum Masuk Gudang</option>
                <option value={PurchaseStatus.SUDAH_MASUK}>Sudah Masuk Gudang</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between px-1 text-xs text-slate-600">
            <span className="tabular-nums">Menampilkan {filteredPurchases.length} transaksi item</span>
            <span className="font-semibold text-slate-900 font-mono tabular-nums">
              Total Filter: {formatRupiah(filteredTotalAmount)}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {filteredPurchases.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Tidak ada riwayat pembelanjaan yang cocok dengan filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">Tanggal &amp; Nota</th>
                      <th className="py-3 px-4">Barang</th>
                      <th className="py-3 px-4">Supplier &amp; Alokasi</th>
                      <th className="py-3 px-4 text-right">Qty</th>
                      <th className="py-3 px-4 text-right">Harga Satuan</th>
                      <th className="py-3 px-4 text-right">Total</th>
                      <th className="py-3 px-4">Status Gudang</th>
                      <th className="py-3 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredPurchases.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 text-xs">
                          <p className="font-mono font-medium text-slate-900">{p.invoice_number}</p>
                          <p className="text-slate-500 tabular-nums">{formatDateID(p.purchase_date)}</p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{p.item_name}</p>
                          <p className="text-xs text-slate-500">{p.category}</p>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <p className="font-medium text-slate-800">{p.supplier?.name || '—'}</p>
                          <p className="text-slate-500">
                            {p.project?.name || 'Stok Umum Gudang'}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatNumber(p.quantity)} {p.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                          {formatRupiah(p.unit_price)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatRupiah(p.total_price)}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              p.status === PurchaseStatus.SUDAH_MASUK
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }
                          >
                            {p.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {p.status === PurchaseStatus.BELUM_MASUK && (
                            <button
                              type="button"
                              onClick={() => handleDeletePurchase(p)}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                              aria-label={`Hapus ${p.item_name}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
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

      {/* TAB 3: MASTER SUPPLIER */}
      {activeTab === 'suppliers' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          {suppliers.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-700">Belum ada data supplier</p>
              <button
                type="button"
                onClick={openNewSupplier}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Supplier Pertama</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Nama Toko / Supplier</th>
                    <th className="py-3 px-4">Kategori</th>
                    <th className="py-3 px-4">Kontak / PIC</th>
                    <th className="py-3 px-4">Alamat</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {suppliers.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-900">{s.name}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">{s.category}</td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-medium text-slate-800">{s.contact_person || '—'}</p>
                        <p className="text-slate-500 font-mono">{s.phone || '—'}</p>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{s.address || '—'}</td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditSupplier(s)}
                          className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                          aria-label={`Edit ${s.name}`}
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSupplier(s)}
                          className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          aria-label={`Hapus ${s.name}`}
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
      )}

      {/* MODAL SUPPLIER */}
      {showSupplierModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editingSupplier ? 'Edit Supplier' : 'Tambah Supplier Baru'}
              </h3>
            </div>
            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Toko / Supplier
                </label>
                <input
                  type="text"
                  required
                  value={supplierForm.name}
                  onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                  placeholder="Contoh: TB. Sumber Jaya Makmur"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Kontak / Sales
                  </label>
                  <input
                    type="text"
                    value={supplierForm.contact_person}
                    onChange={(e) =>
                      setSupplierForm({ ...supplierForm, contact_person: e.target.value })
                    }
                    placeholder="Bpk. Rudi"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    No. Telepon / WA
                  </label>
                  <input
                    type="text"
                    value={supplierForm.phone}
                    onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                    placeholder="0812-3456-7890"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kategori Material
                </label>
                <SearchableCombobox
                  value={supplierForm.category}
                  options={categoryOptions}
                  onSelect={(opt) => setSupplierForm({ ...supplierForm, category: opt.label })}
                  onCreateNew={(typed) => {
                    const added = saveCustomCategoryName(typed);
                    if (added) {
                      setSupplierForm({ ...supplierForm, category: added });
                    }
                  }}
                  createNewLabel={(typed) => `Tambah kategori "${typed}"`}
                  placeholder="Pilih / ketik kategori supplier..."
                  emptyText="Kategori tidak ditemukan."
                  inputClassName="py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Alamat Toko
                </label>
                <textarea
                  rows={2}
                  value={supplierForm.address}
                  onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })}
                  placeholder="Jl. Raya Bogor KM 24..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingSupplier ? 'Menyimpan...' : 'Simpan Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
