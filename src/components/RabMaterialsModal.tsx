import React, { useEffect, useMemo, useState } from 'react';
import { Boxes, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import {
  cleanCatalogLabel,
  DEFAULT_MATERIAL_CATEGORIES,
  dedupeCatalogStrings,
  loadCustomMaterialCategories,
  normalizeCatalogKey,
  saveCustomMaterialCategory,
} from '../lib/catalog';
import { ensureProductionMaterialsSynced } from '../lib/db';
import { formatNumber, formatRupiah } from '../lib/format';
import {
  computeRabMaterialsTotal,
  computeRabServiceTotal,
  parseRabTimelineMeta,
} from '../lib/timeline';
import { extractErrorMessage } from '../lib/supabase';
import {
  ProductionMaterial,
  ProjectRabItem,
  RabProductionMaterial,
} from '../types/database';
import { SearchableCombobox } from './SearchableCombobox';
import { useToast } from './Toast';

interface RabMaterialsModalProps {
  rabItem: ProjectRabItem | null;
  productionMaterials: ProductionMaterial[];
  userId: string;
  onClose: () => void;
  onSaveMaterials: (
    rabItem: ProjectRabItem,
    materials: RabProductionMaterial[],
    serviceUnitPrice: number,
    serviceUnit: string,
    serviceVolume: number | undefined,
    syncUnitPrice?: number
  ) => Promise<void>;
  onReloadAll: () => Promise<void>;
  onOpenMaterialsPage: () => void;
}

const SERVICE_UNIT_PRESETS = ['m2', "m'", 'unit'] as const;

export function RabMaterialsModal({
  rabItem,
  productionMaterials,
  userId,
  onClose,
  onSaveMaterials,
  onReloadAll,
  onOpenMaterialsPage,
}: RabMaterialsModalProps) {
  const { showToast } = useToast();
  const [materials, setMaterials] = useState<RabProductionMaterial[]>([]);
  const [serviceUnitPriceInput, setServiceUnitPriceInput] = useState('0');
  const [serviceUnitInput, setServiceUnitInput] = useState('');
  const [serviceVolumeInput, setServiceVolumeInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Quick Add Row State
  const [selectedDbId, setSelectedDbId] = useState('');
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] = useState('Material Bangunan');
  const [customUnit, setCustomUnit] = useState('pcs');
  const [customQty, setCustomQty] = useState('1');
  const [customPrice, setCustomPrice] = useState('');
  const [savingToDb, setSavingToDb] = useState(false);
  const [customMaterialCategories, setCustomMaterialCategories] = useState<string[]>(() =>
    loadCustomMaterialCategories()
  );

  const allMaterialCategories = useMemo(
    () =>
      dedupeCatalogStrings([
        ...DEFAULT_MATERIAL_CATEGORIES,
        ...customMaterialCategories,
        ...productionMaterials.map((m) => m.category),
      ]),
    [customMaterialCategories, productionMaterials]
  );

  const materialCategoryOptions = useMemo(
    () => allMaterialCategories.map((cat) => ({ id: cat, label: cat })),
    [allMaterialCategories]
  );

  const handleCreateMaterialCategory = (rawName: string): string | null => {
    const res = saveCustomMaterialCategory(rawName, allMaterialCategories);
    if (!res) return null;
    if (!res.created) {
      showToast(
        'info',
        'Kategori Sudah Tersedia',
        `Kategori "${res.label}" sudah ada sehingga langsung dipilih.`
      );
      return res.label;
    }
    setCustomMaterialCategories(loadCustomMaterialCategories());
    showToast('success', 'Kategori Ditambahkan', `Kategori "${res.label}" siap digunakan.`);
    return res.label;
  };

  useEffect(() => {
    if (!rabItem) return;
    const { meta } = parseRabTimelineMeta(rabItem.notes);
    setMaterials(meta.materials || []);
    setServiceUnitPriceInput(
      meta.service_unit_price > 0 ? String(meta.service_unit_price) : ''
    );
    setServiceUnitInput(meta.service_unit || rabItem.unit || 'unit');
    setServiceVolumeInput(
      meta.service_volume !== undefined && meta.service_volume > 0
        ? String(meta.service_volume)
        : ''
    );
    setSelectedDbId('');
    setCustomName('');
    setCustomCategory('Material Bangunan');
    setCustomUnit('pcs');
    setCustomQty('1');
    setCustomPrice('');
  }, [rabItem]);

  const totalMaterialsCost = useMemo(() => computeRabMaterialsTotal(materials), [materials]);

  if (!rabItem) return null;

  const volumeNum = Math.max(0.01, Number(rabItem.volume || 1));
  const serviceUnitPriceNum = Math.max(0, parseFloat(serviceUnitPriceInput || '0') || 0);
  const effectiveServiceUnit = serviceUnitInput.trim() || rabItem.unit || 'unit';
  const parsedCustomServiceVol = parseFloat(serviceVolumeInput || '0');
  const effectiveServiceVol =
    !Number.isNaN(parsedCustomServiceVol) && parsedCustomServiceVol > 0
      ? parsedCustomServiceVol
      : Number(rabItem.volume || 0);
  const serviceVolumeToSave =
    !Number.isNaN(parsedCustomServiceVol) &&
    parsedCustomServiceVol > 0 &&
    parsedCustomServiceVol !== Number(rabItem.volume || 0)
      ? parsedCustomServiceVol
      : undefined;
  const totalServiceCost = computeRabServiceTotal(
    Number(rabItem.volume || 0),
    serviceUnitPriceNum,
    serviceVolumeToSave
  );
  const totalModalAcuan = totalMaterialsCost + totalServiceCost;
  const unitPriceFromModalAcuan = Math.round(totalModalAcuan / volumeNum);
  const estimatedItemProfit = Number(rabItem.total_price || 0) - totalModalAcuan;

  const handleSelectDbMaterial = (matId: string) => {
    setSelectedDbId(matId);
    const found = productionMaterials.find((m) => m.id === matId);
    if (found) {
      setCustomName(found.name);
      setCustomCategory(found.category || 'Material Bangunan');
      setCustomUnit(found.unit || 'pcs');
      setCustomPrice(String(found.unit_price));
    }
  };

  const handleAddMaterialRow = async () => {
    const cleanName = cleanCatalogLabel(customName);
    const cleanCategory = cleanCatalogLabel(customCategory) || 'Material Bangunan';
    const qty = parseFloat(customQty || '0');
    const price = parseFloat(customPrice || '0');
    const cleanUnit = cleanCatalogLabel(customUnit) || 'pcs';

    if (!cleanName) {
      showToast('error', 'Nama Bahan Kosong', 'Pilih bahan dari daftar Bahan Produksi atau ketik nama baru.');
      return;
    }
    if (Number.isNaN(qty) || qty <= 0) {
      showToast('error', 'Jumlah Tidak Valid', 'Jumlah kebutuhan bahan harus lebih dari 0.');
      return;
    }
    if (Number.isNaN(price) || price < 0) {
      showToast('error', 'Harga Tidak Valid', 'Harga bahan harus berupa angka positif.');
      return;
    }

    const existingInItem = materials.find(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName)
    );
    if (existingInItem) {
      showToast(
        'warning',
        'Bahan Sudah Ada di Item Ini',
        `"${existingInItem.name}" sudah ada di daftar item ini. Silakan ubah jumlahnya langsung pada tabel di bawah agar tidak double.`
      );
      return;
    }

    let resolvedMaterialId = selectedDbId || null;
    const matchedMaster = productionMaterials.find(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName)
    );

    if (matchedMaster) {
      resolvedMaterialId = matchedMaster.id;
    } else {
      setSavingToDb(true);
      try {
        const synced = await ensureProductionMaterialsSynced(
          [
            {
              name: cleanName,
              category: cleanCategory,
              unit: cleanUnit,
              unit_price: price,
              notes: `Ditambahkan otomatis dari Item RAB (${rabItem.item_name})`,
            },
          ],
          userId
        );
        if (synced[0]) resolvedMaterialId = synced[0].id;
        await onReloadAll();
      } catch (err) {
        const msg = extractErrorMessage(err, 'Gagal menambahkan bahan ke Database Bahan Produksi.');
        showToast('warning', 'Bahan Ditambahkan ke RAB Saja', msg);
      } finally {
        setSavingToDb(false);
      }
    }

    const nextEntry: RabProductionMaterial = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      material_id: resolvedMaterialId,
      name: matchedMaster ? matchedMaster.name : cleanName,
      category: matchedMaster ? matchedMaster.category : cleanCategory,
      unit: cleanUnit,
      quantity: qty,
      unit_price: price,
    };

    setMaterials((prev) => [...prev, nextEntry]);
    setSelectedDbId('');
    setCustomName('');
    setCustomCategory('Material Bangunan');
    setCustomUnit('pcs');
    setCustomQty('1');
    setCustomPrice('');
  };

  const handleUpdateRow = (
    rowId: string,
    patch: Partial<Pick<RabProductionMaterial, 'quantity' | 'unit_price' | 'unit' | 'name'>>
  ) => {
    setMaterials((prev) => prev.map((m) => (m.id === rowId ? { ...m, ...patch } : m)));
  };

  const handleRemoveRow = (rowId: string) => {
    setMaterials((prev) => prev.filter((m) => m.id !== rowId));
  };

  const handleSave = async (applyToUnitPrice: boolean) => {
    setSaving(true);
    try {
      if (materials.length > 0) {
        try {
          await ensureProductionMaterialsSynced(
            materials.map((m) => ({
              name: m.name,
              category: m.category || 'Material Bangunan',
              unit: m.unit,
              unit_price: m.unit_price,
              notes: `Ditambahkan otomatis dari Item RAB (${rabItem.item_name})`,
            })),
            userId
          );
          await onReloadAll();
        } catch {
          // Do not block saving RAB item if master sync hits transient error
        }
      }

      const normalizedUnit =
        effectiveServiceUnit === (rabItem.unit || 'unit') ? '' : effectiveServiceUnit;
      await onSaveMaterials(
        rabItem,
        materials,
        serviceUnitPriceNum,
        normalizedUnit,
        serviceVolumeToSave,
        applyToUnitPrice ? unitPriceFromModalAcuan : undefined
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-3xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Boxes className="h-4 w-4 text-blue-700" />
              <h3 className="text-base font-semibold text-slate-900">
                Acuan Bahan Produksi &amp; Biaya Jasa Unit
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              <strong className="text-slate-700">{rabItem.item_name}</strong> · Vol:{' '}
              {formatNumber(rabItem.volume)} {rabItem.unit} · Anggaran RAB:{' '}
              <span className="font-mono font-semibold text-slate-700">
                {formatRupiah(rabItem.total_price)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-950">
            Rincian bahan &amp; biaya jasa di RAB ini berfungsi sebagai <strong>acuan estimasi</strong> untuk membaca proyeksi laba rugi, dan <strong>tidak menjadi patokan harga beli</strong> saat belanja bahan.
          </div>

          {/* Biaya Jasa per Satuan Unit (m2 / m' / unit) */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  Biaya Jasa Pengerjaan (Acuan)
                </p>
                <p className="text-[11px] text-slate-500">
                  Pengalian biaya jasa mengikuti satuan hitung yang dipilih (m2, m&apos;, unit, atau satuan item RAB).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {SERVICE_UNIT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setServiceUnitInput(preset)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                      effectiveServiceUnit === preset
                        ? 'border-blue-700 bg-blue-50 text-blue-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
                {rabItem.unit &&
                  !SERVICE_UNIT_PRESETS.includes(
                    rabItem.unit as (typeof SERVICE_UNIT_PRESETS)[number]
                  ) && (
                    <button
                      type="button"
                      onClick={() => setServiceUnitInput(rabItem.unit)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                        effectiveServiceUnit === rabItem.unit
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {rabItem.unit}
                    </button>
                  )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Satuan Jasa
                </label>
                <input
                  type="text"
                  value={serviceUnitInput}
                  onChange={(e) => setServiceUnitInput(e.target.value)}
                  placeholder="m2 / m' / unit"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Qty Pengali ({effectiveServiceUnit})
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={serviceVolumeInput}
                  onChange={(e) => setServiceVolumeInput(e.target.value)}
                  placeholder={String(rabItem.volume)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Biaya Jasa / {effectiveServiceUnit} (Rp)
                </label>
                <input
                  type="number"
                  min="0"
                  value={serviceUnitPriceInput}
                  onChange={(e) => setServiceUnitPriceInput(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3 text-left sm:text-right">
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {formatNumber(effectiveServiceVol)} {effectiveServiceUnit} ×{' '}
                  {formatRupiah(serviceUnitPriceNum)}
                </p>
                <p className="text-base font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(totalServiceCost)}
                </p>
              </div>
            </div>
          </div>
          {/* Quick Add Material Bar */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">
                Tambah Bahan Produksi ke Item Ini
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenMaterialsPage();
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                <span>Buka Database Bahan Produksi</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Cari / Pilih Bahan dari Bahan Produksi
                </label>
                <SearchableCombobox
                  value={customName}
                  options={productionMaterials.map((m) => ({
                    id: m.id,
                    label: m.name,
                    sublabel: `${m.category} · ${formatRupiah(m.unit_price)}/${m.unit}`,
                    badge: m.unit,
                  }))}
                  onSelect={(opt) => handleSelectDbMaterial(opt.id)}
                  onCreateNew={(typed) => {
                    setSelectedDbId('');
                    setCustomName(typed);
                  }}
                  createNewLabel={(typed) => `Tambah bahan baru "${typed}" ke Bahan Produksi`}
                  placeholder="Ketik untuk mencari bahan..."
                  emptyText="Belum ada bahan produksi yang cocok."
                  inputClassName="py-2 text-xs"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Kategori Bahan
                </label>
                <SearchableCombobox
                  value={customCategory}
                  options={materialCategoryOptions}
                  onSelect={(opt) => setCustomCategory(opt.label)}
                  onCreateNew={(typed) => {
                    const added = handleCreateMaterialCategory(typed);
                    if (added) setCustomCategory(added);
                  }}
                  createNewLabel={(typed) => `Tambah kategori "${typed}"`}
                  placeholder="Pilih / tambah kategori..."
                  emptyText="Kategori tidak ditemukan."
                  inputClassName="py-2 text-xs"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Qty</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={customQty}
                  onChange={(e) => setCustomQty(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Satuan</label>
                <input
                  type="text"
                  value={customUnit}
                  onChange={(e) => setCustomUnit(e.target.value)}
                  placeholder="pcs"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Harga Satuan (Rp)
                </label>
                <input
                  type="number"
                  min="0"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-1">
                <button
                  type="button"
                  disabled={savingToDb}
                  onClick={handleAddMaterialRow}
                  className="w-full inline-flex items-center justify-center rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  title="Tambahkan bahan ke daftar"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* List of Materials on this RAB Item */}
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            {materials.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                Belum ada bahan produksi yang diinput untuk item ini. Pilih bahan dari database di atas untuk menambahkan.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                      <th className="py-2.5 px-3">Nama Bahan</th>
                      <th className="py-2.5 px-3 w-24 text-right">Jumlah</th>
                      <th className="py-2.5 px-3 w-20 text-center">Satuan</th>
                      <th className="py-2.5 px-3 w-32 text-right">Harga Satuan</th>
                      <th className="py-2.5 px-3 text-right">Subtotal</th>
                      <th className="py-2.5 px-3 w-12 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {materials.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2.5 px-3">
                          <p className="font-medium text-slate-900">{m.name}</p>
                          {m.category && (
                            <p className="text-[11px] text-slate-500">{m.category}</p>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={m.quantity}
                            onChange={(e) =>
                              handleUpdateRow(m.id, {
                                quantity: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </td>
                        <td className="py-2 px-3 text-center text-slate-600">{m.unit}</td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min="0"
                            value={m.unit_price}
                            onChange={(e) =>
                              handleUpdateRow(m.id, {
                                unit_price: Math.max(0, parseFloat(e.target.value) || 0),
                              })
                            }
                            className="w-full rounded border border-slate-200 px-2 py-1 text-right font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(m.quantity * m.unit_price)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(m.id)}
                            aria-label={`Hapus ${m.name}`}
                            className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                      <td colSpan={4} className="py-2.5 px-3 text-right text-slate-700">
                        Total Biaya Bahan Produksi ({materials.length} bahan)
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-900 tabular-nums">
                        {formatRupiah(totalMaterialsCost)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 bg-slate-50 px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-slate-600 tabular-nums space-y-0.5">
            <div>
              Bahan: <strong className="text-slate-900 font-mono">{formatRupiah(totalMaterialsCost)}</strong>
              <span className="mx-1.5 text-slate-300">+</span>
              Jasa: <strong className="text-slate-900 font-mono">{formatRupiah(totalServiceCost)}</strong>
              <span className="mx-1.5 text-slate-300">=</span>
              Modal Acuan: <strong className="text-slate-900 font-mono">{formatRupiah(totalModalAcuan)}</strong>
              {rabItem.volume > 0 && (
                <span className="ml-1.5 text-slate-500">
                  (≈ {formatRupiah(unitPriceFromModalAcuan)} / {rabItem.unit})
                </span>
              )}
            </div>
            <div>
              Proyeksi Laba/Rugi Acuan Item:{' '}
              <strong
                className={`font-mono ${
                  estimatedItemProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatRupiah(estimatedItemProfit)}
              </strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            {totalModalAcuan > 0 && (
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave(true)}
                className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-60 cursor-pointer"
              >
                Simpan &amp; Terapkan ke Harga Satuan RAB
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave(false)}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Acuan Item'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
