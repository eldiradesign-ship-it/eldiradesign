import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  ChevronDown,
  ChevronUp,
  Hammer,
  Plus,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  createWorkerPaymentRecord,
  deleteWorkerPaymentRecord,
  updateWorkerPaymentRecord,
} from '../lib/db';
import { formatDateID, formatNumber, formatRupiah, todayISODate } from '../lib/format';
import { extractErrorMessage } from '../lib/supabase';
import {
  computeAttendanceWage,
  computeTotalHarianWages,
  deriveWorkerPaymentStatus,
  parseWorkerMeta,
  serializeWorkerMeta,
  summarizeHarianAttendance,
} from '../lib/workerMeta';
import {
  AttendanceStatus,
  ProjectRabItem,
  WorkerAttendanceEntry,
  WorkerPayment,
  WorkerPaymentEntry,
  WorkerPaymentStatus,
  WorkerType,
} from '../types/database';
import { useToast } from './Toast';

interface ProjectWorkersTabProps {
  projectId: string;
  rabItems: ProjectRabItem[];
  workerPayments: WorkerPayment[];
  onReloadDetail: () => Promise<void>;
}

interface HarianDraftEntry {
  status: AttendanceStatus | '';
  overtime_pay: string;
  notes: string;
}

export function ProjectWorkersTab({
  projectId,
  rabItems,
  workerPayments,
  onReloadDetail,
}: ProjectWorkersTabProps) {
  const { showToast } = useToast();

  // Mode selector inside Jasa Tukang: Borongan vs Harian
  const [workerMode, setWorkerMode] = useState<WorkerType>(WorkerType.BORONGAN);

  // Borongan Form State
  const [showBoronganForm, setShowBoronganForm] = useState(false);
  const [savingBorongan, setSavingBorongan] = useState(false);
  const [boronganForm, setBoronganForm] = useState({
    worker_name: '',
    rab_item_id: '',
    item_name: '',
    volume: '1',
    unit: 'ls',
    unit_rate: '',
    initial_dp: '',
    dp_date: todayISODate(),
    notes: '',
  });

  // Harian Worker Form State
  const [showHarianForm, setShowHarianForm] = useState(false);
  const [savingHarian, setSavingHarian] = useState(false);
  const [harianForm, setHarianForm] = useState({
    worker_name: '',
    role: 'Tukang Batu',
    daily_rate: '',
    initial_dp: '',
    notes: '',
  });

  // Harian Daily Attendance Input State
  const [attendanceDate, setAttendanceDate] = useState(todayISODate());
  const [attendanceDrafts, setAttendanceDrafts] = useState<Record<string, HarianDraftEntry>>({});
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [attendanceFilterWorkerId, setAttendanceFilterWorkerId] = useState<string>('Semua');

  // Payment Transaction Modal (shared for Borongan & Harian)
  const [payingWorker, setPayingWorker] = useState<WorkerPayment | null>(null);
  const [savingPaymentTx, setSavingPaymentTx] = useState(false);
  const [paymentTxForm, setPaymentTxForm] = useState({
    stage: 'Termin 1',
    amount: '',
    date: todayISODate(),
    notes: '',
  });
  const [expandedWorkerIds, setExpandedWorkerIds] = useState<Record<string, boolean>>({});

  // Split workerPayments into Borongan & Harian
  const parsedWorkers = useMemo(() => {
    return workerPayments.map((w) => {
      const parsed = parseWorkerMeta(w.work_scope, Number(w.contract_value || 0));
      return {
        raw: w,
        cleanScope: parsed.cleanScope,
        meta: parsed.meta,
      };
    });
  }, [workerPayments]);

  const boronganWorkers = useMemo(
    () => parsedWorkers.filter((w) => w.meta.worker_type === WorkerType.BORONGAN),
    [parsedWorkers]
  );

  const harianWorkers = useMemo(
    () => parsedWorkers.filter((w) => w.meta.worker_type === WorkerType.HARIAN),
    [parsedWorkers]
  );

  // Sync attendance drafts whenever attendanceDate or harianWorkers change
  useEffect(() => {
    const nextDrafts: Record<string, HarianDraftEntry> = {};
    for (const hw of harianWorkers) {
      if (hw.meta.worker_type !== WorkerType.HARIAN) continue;
      const existing = hw.meta.attendance.find((a) => a.date === attendanceDate);
      nextDrafts[hw.raw.id] = existing
        ? {
            status: existing.status,
            overtime_pay: existing.overtime_pay > 0 ? String(existing.overtime_pay) : '',
            notes: existing.notes || '',
          }
        : {
            status: '',
            overtime_pay: '',
            notes: '',
          };
    }
    setAttendanceDrafts(nextDrafts);
  }, [attendanceDate, harianWorkers]);

  // Totals
  const totalBorongan = useMemo(
    () => boronganWorkers.reduce((s, w) => s + Number(w.raw.contract_value || 0), 0),
    [boronganWorkers]
  );
  const totalHarian = useMemo(
    () => harianWorkers.reduce((s, w) => s + Number(w.raw.contract_value || 0), 0),
    [harianWorkers]
  );
  const totalAllWorkers = totalBorongan + totalHarian;
  const totalAllPaid = useMemo(
    () => workerPayments.reduce((s, w) => s + Number(w.total_paid || 0), 0),
    [workerPayments]
  );
  const totalRemaining = Math.max(0, totalAllWorkers - totalAllPaid);

  const boronganVolNum = parseFloat(boronganForm.volume || '0');
  const boronganRateNum = parseFloat(boronganForm.unit_rate || '0');
  const boronganCalculatedTotal =
    !Number.isNaN(boronganVolNum) &&
    !Number.isNaN(boronganRateNum) &&
    boronganVolNum > 0 &&
    boronganRateNum >= 0
      ? Math.round(boronganVolNum * boronganRateNum)
      : 0;

  // All flattened attendance entries for Data Absensi log
  const allAttendanceRows = useMemo(() => {
    const rows: Array<{
      worker: WorkerPayment;
      role: string;
      dailyRate: number;
      entry: WorkerAttendanceEntry;
      wage: number;
    }> = [];

    for (const hw of harianWorkers) {
      if (hw.meta.worker_type !== WorkerType.HARIAN) continue;
      if (attendanceFilterWorkerId !== 'Semua' && hw.raw.id !== attendanceFilterWorkerId) continue;
      for (const entry of hw.meta.attendance) {
        rows.push({
          worker: hw.raw,
          role: hw.cleanScope || 'Tukang Harian',
          dailyRate: hw.meta.daily_rate,
          entry,
          wage: computeAttendanceWage(hw.meta.daily_rate, entry),
        });
      }
    }

    return rows.sort((a, b) => b.entry.date.localeCompare(a.entry.date));
  }, [harianWorkers, attendanceFilterWorkerId]);

  // Borongan Handlers
  const handleSelectRabForBorongan = (rabId: string) => {
    const found = rabItems.find((r) => r.id === rabId);
    if (!found) {
      setBoronganForm((prev) => ({ ...prev, rab_item_id: '' }));
      return;
    }
    setBoronganForm((prev) => ({
      ...prev,
      rab_item_id: found.id,
      item_name: found.item_name,
      volume: String(found.volume),
      unit: found.unit || 'ls',
    }));
  };

  const handleSaveBorongan = async (e: React.FormEvent) => {
    e.preventDefault();
    const vol = parseFloat(boronganForm.volume || '0');
    const rate = parseFloat(boronganForm.unit_rate || '0');
    const dpVal = parseFloat(boronganForm.initial_dp || '0');

    if (!boronganForm.worker_name.trim() || !boronganForm.item_name.trim()) {
      showToast('error', 'Data Belum Lengkap', 'Isi nama tukang dan item pekerjaan borongan.');
      return;
    }
    if (Number.isNaN(vol) || vol <= 0 || Number.isNaN(rate) || rate <= 0) {
      showToast(
        'error',
        'Nilai Jasa Tidak Valid',
        'Volume dan tarif jasa per item harus lebih dari 0.'
      );
      return;
    }

    const contractVal = Math.round(vol * rate);
    const history: WorkerPaymentEntry[] = [];
    let totalPaid = 0;
    if (!Number.isNaN(dpVal) && dpVal > 0) {
      totalPaid = dpVal;
      history.push({
        id: `${Date.now()}`,
        stage: dpVal >= contractVal ? 'Lunas' : 'DP',
        amount: dpVal,
        date: boronganForm.dp_date || todayISODate(),
        notes: boronganForm.notes.trim() || 'Pembayaran awal / DP borongan',
      });
    }

    const serializedScope = serializeWorkerMeta(boronganForm.item_name.trim(), {
      worker_type: WorkerType.BORONGAN,
      rab_item_id: boronganForm.rab_item_id || null,
      item_name: boronganForm.item_name.trim(),
      volume: vol,
      unit: boronganForm.unit.trim() || 'ls',
      unit_rate: rate,
    });

    setSavingBorongan(true);
    try {
      await createWorkerPaymentRecord({
        project_id: projectId,
        worker_name: boronganForm.worker_name.trim(),
        work_scope: serializedScope,
        contract_value: contractVal,
        total_paid: totalPaid,
        payment_status: deriveWorkerPaymentStatus(contractVal, totalPaid),
        payment_history: history,
      });
      showToast('success', 'Jasa Borongan Disimpan', boronganForm.item_name.trim());
      setShowBoronganForm(false);
      setBoronganForm({
        worker_name: '',
        rab_item_id: '',
        item_name: '',
        volume: '1',
        unit: 'ls',
        unit_rate: '',
        initial_dp: '',
        dp_date: todayISODate(),
        notes: '',
      });
      await onReloadDetail();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan jasa borongan.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingBorongan(false);
    }
  };

  // Harian Worker Handlers
  const handleSaveHarianWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    const dailyRate = parseFloat(harianForm.daily_rate || '0');
    const dpVal = parseFloat(harianForm.initial_dp || '0');

    if (!harianForm.worker_name.trim()) {
      showToast('error', 'Nama Tukang Kosong', 'Masukkan nama tukang harian.');
      return;
    }
    if (Number.isNaN(dailyRate) || dailyRate <= 0) {
      showToast('error', 'Upah Harian Tidak Valid', 'Masukkan upah harian lebih dari 0.');
      return;
    }

    const history: WorkerPaymentEntry[] = [];
    let totalPaid = 0;
    if (!Number.isNaN(dpVal) && dpVal > 0) {
      totalPaid = dpVal;
      history.push({
        id: `${Date.now()}`,
        stage: 'Kasbon / DP',
        amount: dpVal,
        date: todayISODate(),
        notes: harianForm.notes.trim() || 'Kasbon awal tukang harian',
      });
    }

    const serializedScope = serializeWorkerMeta(harianForm.role.trim() || 'Tukang Harian', {
      worker_type: WorkerType.HARIAN,
      daily_rate: dailyRate,
      attendance: [],
    });

    setSavingHarian(true);
    try {
      await createWorkerPaymentRecord({
        project_id: projectId,
        worker_name: harianForm.worker_name.trim(),
        work_scope: serializedScope,
        contract_value: 0,
        total_paid: totalPaid,
        payment_status: deriveWorkerPaymentStatus(0, totalPaid),
        payment_history: history,
      });
      showToast('success', 'Tukang Harian Ditambahkan', harianForm.worker_name.trim());
      setShowHarianForm(false);
      setHarianForm({
        worker_name: '',
        role: 'Tukang Batu',
        daily_rate: '',
        initial_dp: '',
        notes: '',
      });
      await onReloadDetail();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan tukang harian.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingHarian(false);
    }
  };

  // Save Daily Attendance Batch
  const handleSaveDailyAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attendanceDate) {
      showToast('error', 'Tanggal Kosong', 'Pilih tanggal absensi.');
      return;
    }
    if (harianWorkers.length === 0) return;

    setSavingAttendance(true);
    let updatedCount = 0;
    try {
      for (const hw of harianWorkers) {
        if (hw.meta.worker_type !== WorkerType.HARIAN) continue;
        const draft = attendanceDrafts[hw.raw.id];
        if (!draft) continue;

        const existingEntry = hw.meta.attendance.find((a) => a.date === attendanceDate);
        if (!draft.status && !existingEntry) continue;

        let nextAttendance = [...hw.meta.attendance];
        if (!draft.status && existingEntry) {
          nextAttendance = nextAttendance.filter((a) => a.date !== attendanceDate);
        } else if (draft.status) {
          const overtime =
            draft.status === AttendanceStatus.LEMBUR
              ? Math.max(0, parseFloat(draft.overtime_pay || '0') || 0)
              : 0;
          const newEntry: WorkerAttendanceEntry = {
            id: existingEntry?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            date: attendanceDate,
            status: draft.status,
            overtime_pay: overtime,
            notes: draft.notes.trim(),
          };
          if (existingEntry) {
            nextAttendance = nextAttendance.map((a) =>
              a.date === attendanceDate ? newEntry : a
            );
          } else {
            nextAttendance.push(newEntry);
          }
        }

        const nextWages = computeTotalHarianWages(hw.meta.daily_rate, nextAttendance);
        const nextScope = serializeWorkerMeta(hw.cleanScope || 'Tukang Harian', {
          worker_type: WorkerType.HARIAN,
          daily_rate: hw.meta.daily_rate,
          attendance: nextAttendance,
        });
        const nextStatus = deriveWorkerPaymentStatus(nextWages, Number(hw.raw.total_paid || 0));

        await updateWorkerPaymentRecord(hw.raw.id, {
          work_scope: nextScope,
          contract_value: nextWages,
          payment_status: nextStatus,
        });
        updatedCount += 1;
      }

      if (updatedCount === 0) {
        showToast(
          'info',
          'Belum Ada Absensi Dipilih',
          'Pilih status kehadiran minimal untuk 1 tukang harian.'
        );
      } else {
        showToast(
          'success',
          'Absensi Disimpan',
          `Data absensi tanggal ${formatDateID(attendanceDate)} diperbarui.`
        );
        await onReloadDetail();
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan data absensi.');
      showToast('error', 'Gagal Menyimpan Absensi', msg);
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleDeleteAttendanceEntry = async (
    worker: WorkerPayment,
    entryId: string
  ) => {
    const parsed = parseWorkerMeta(worker.work_scope, Number(worker.contract_value || 0));
    if (parsed.meta.worker_type !== WorkerType.HARIAN) return;

    const nextAttendance = parsed.meta.attendance.filter((a) => a.id !== entryId);
    const nextWages = computeTotalHarianWages(parsed.meta.daily_rate, nextAttendance);
    const nextScope = serializeWorkerMeta(parsed.cleanScope || 'Tukang Harian', {
      worker_type: WorkerType.HARIAN,
      daily_rate: parsed.meta.daily_rate,
      attendance: nextAttendance,
    });

    try {
      await updateWorkerPaymentRecord(worker.id, {
        work_scope: nextScope,
        contract_value: nextWages,
        payment_status: deriveWorkerPaymentStatus(nextWages, Number(worker.total_paid || 0)),
      });
      showToast('success', 'Absensi Dihapus', `Data absensi ${worker.worker_name} dihapus.`);
      await onReloadDetail();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus entri absensi.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  // Payment Transaction Handlers (shared)
  const openPaymentTxModal = (worker: WorkerPayment) => {
    const parsed = parseWorkerMeta(worker.work_scope, Number(worker.contract_value || 0));
    const isHarian = parsed.meta.worker_type === WorkerType.HARIAN;
    const remaining = Math.max(0, Number(worker.contract_value) - Number(worker.total_paid));
    setPayingWorker(worker);
    setPaymentTxForm({
      stage: isHarian
        ? 'Mingguan'
        : Number(worker.total_paid) === 0
          ? 'DP'
          : 'Termin 1',
      amount: remaining > 0 ? String(remaining) : '',
      date: todayISODate(),
      notes: '',
    });
  };

  const handleSavePaymentTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingWorker) return;

    const amount = parseFloat(paymentTxForm.amount || '0');
    if (Number.isNaN(amount) || amount <= 0) {
      showToast('error', 'Nominal Tidak Valid', 'Jumlah pembayaran harus lebih dari 0.');
      return;
    }

    const newEntry: WorkerPaymentEntry = {
      id: `${Date.now()}`,
      stage: paymentTxForm.stage,
      amount,
      date: paymentTxForm.date || todayISODate(),
      notes: paymentTxForm.notes.trim(),
    };

    const updatedHistory = [...(payingWorker.payment_history || []), newEntry];
    const newTotalPaid = Number(payingWorker.total_paid) + amount;
    const newStatus = deriveWorkerPaymentStatus(
      Number(payingWorker.contract_value || 0),
      newTotalPaid
    );

    setSavingPaymentTx(true);
    try {
      await updateWorkerPaymentRecord(payingWorker.id, {
        total_paid: newTotalPaid,
        payment_status: newStatus,
        payment_history: updatedHistory,
      });
      showToast(
        'success',
        'Pembayaran Dicatat',
        `${paymentTxForm.stage} sebesar ${formatRupiah(amount)} untuk ${payingWorker.worker_name}.`
      );
      setPayingWorker(null);
      await onReloadDetail();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal mencatat pembayaran.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingPaymentTx(false);
    }
  };

  const handleDeleteWorker = async (worker: WorkerPayment) => {
    try {
      await deleteWorkerPaymentRecord(worker.id);
      showToast('success', 'Data Tukang Dihapus', worker.worker_name);
      await onReloadDetail();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus data tukang.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Mode Switcher (Borongan vs Harian) */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Jasa Tukang Proyek</h3>
          <p className="text-xs text-slate-500">
            Pilih sistem kerja <strong>Borongan</strong> (jasa per item pekerjaan) atau{' '}
            <strong>Harian</strong> (absensi &amp; rekap upah harian).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setWorkerMode(WorkerType.BORONGAN)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                workerMode === WorkerType.BORONGAN
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Hammer className="h-3.5 w-3.5" />
              <span>Borongan ({boronganWorkers.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkerMode(WorkerType.HARIAN)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                workerMode === WorkerType.HARIAN
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarCheck className="h-3.5 w-3.5" />
              <span>Harian &amp; Absensi ({harianWorkers.length})</span>
            </button>
          </div>

          {workerMode === WorkerType.BORONGAN ? (
            <button
              type="button"
              onClick={() => setShowBoronganForm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Jasa Borongan</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowHarianForm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Tukang Harian</span>
            </button>
          )}
        </div>
      </div>

      {/* Ringkasan Biaya Jasa Tukang */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-slate-500">Jasa Borongan (Per Item)</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(totalBorongan)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-slate-500">Upah Harian (Dari Absensi)</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
            {formatRupiah(totalHarian)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-slate-500">Total Sudah Dibayar</p>
          <p className="mt-1 text-base font-bold font-mono tabular-nums text-emerald-700">
            {formatRupiah(totalAllPaid)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] text-slate-500">Sisa Tagihan Jasa Tukang</p>
          <p
            className={`mt-1 text-base font-bold font-mono tabular-nums ${
              totalRemaining > 0 ? 'text-red-700' : 'text-emerald-700'
            }`}
          >
            {formatRupiah(totalRemaining)}
          </p>
        </div>
      </div>

      {/* ==================== MODE 1: BORONGAN (JASA PER ITEM) ==================== */}
      {workerMode === WorkerType.BORONGAN && (
        <div className="space-y-4">
          {showBoronganForm && (
            <form
              onSubmit={handleSaveBorongan}
              className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-slate-900">
                  Input Jasa Tukang Borongan (Per Item)
                </h4>
                <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                  Total Jasa: {formatRupiah(boronganCalculatedTotal)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                {rabItems.length > 0 && (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Pilih Item dari RAB (Opsional)
                    </label>
                    <select
                      value={boronganForm.rab_item_id}
                      onChange={(e) => handleSelectRabForBorongan(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                    >
                      <option value="">-- Input Item Pekerjaan Manual --</option>
                      {rabItems.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.item_name} ({formatNumber(r.volume)} {r.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={rabItems.length > 0 ? 'sm:col-span-2 lg:col-span-3' : 'lg:col-span-2'}>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Tukang / Tim Borongan
                  </label>
                  <input
                    type="text"
                    required
                    value={boronganForm.worker_name}
                    onChange={(e) =>
                      setBoronganForm({ ...boronganForm, worker_name: e.target.value })
                    }
                    placeholder="Contoh: Tim Pak Hendra"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-2 lg:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Item Pekerjaan Borongan
                  </label>
                  <input
                    type="text"
                    required
                    value={boronganForm.item_name}
                    onChange={(e) =>
                      setBoronganForm({ ...boronganForm, item_name: e.target.value })
                    }
                    placeholder="Contoh: Pasang Keramik Lantai 60x60"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Volume / Qty
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={boronganForm.volume}
                    onChange={(e) => setBoronganForm({ ...boronganForm, volume: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Satuan</label>
                  <input
                    type="text"
                    required
                    value={boronganForm.unit}
                    onChange={(e) => setBoronganForm({ ...boronganForm, unit: e.target.value })}
                    placeholder="m2 / titik / ls"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tarif Jasa / Item (Rp)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={boronganForm.unit_rate}
                    onChange={(e) =>
                      setBoronganForm({ ...boronganForm, unit_rate: e.target.value })
                    }
                    placeholder="75000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    DP Awal (Opsional, Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={boronganForm.initial_dp}
                    onChange={(e) =>
                      setBoronganForm({ ...boronganForm, initial_dp: e.target.value })
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBoronganForm(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingBorongan}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingBorongan ? 'Menyimpan...' : 'Simpan Jasa Borongan'}
                </button>
              </div>
            </form>
          )}

          {/* Daftar Jasa Borongan Per Item */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            {boronganWorkers.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Belum ada data jasa tukang borongan per item pada proyek ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {boronganWorkers.map(({ raw: w, cleanScope, meta }) => {
                  if (meta.worker_type !== WorkerType.BORONGAN) return null;
                  const remaining = Math.max(0, Number(w.contract_value) - Number(w.total_paid));
                  const isExpanded = !!expandedWorkerIds[w.id];
                  return (
                    <div key={w.id} className="p-4 sm:p-5">
                      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-semibold text-slate-900">
                              {meta.item_name || cleanScope}
                            </h4>
                            {meta.rab_item_id && (
                              <span className="rounded bg-blue-50 border border-blue-200 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                                Item RAB
                              </span>
                            )}
                            <span
                              className={`text-xs font-semibold ${
                                w.payment_status === WorkerPaymentStatus.LUNAS
                                  ? 'text-emerald-700'
                                  : w.payment_status === WorkerPaymentStatus.DP_TERMIN
                                    ? 'text-amber-700'
                                    : 'text-slate-600'
                              }`}
                            >
                              · {w.payment_status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600">
                            Tukang/Tim: <strong className="text-slate-800">{w.worker_name}</strong>{' '}
                            <span className="text-slate-300 mx-1">·</span>
                            <span className="font-mono tabular-nums">
                              {formatNumber(meta.volume)} {meta.unit} ×{' '}
                              {formatRupiah(meta.unit_rate)}/{meta.unit}
                            </span>
                          </p>
                        </div>

                        <div className="grid grid-cols-3 gap-4 sm:gap-6 text-right">
                          <div>
                            <p className="text-xs text-slate-500">Total Borongan</p>
                            <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                              {formatRupiah(w.contract_value)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Sudah Dibayar</p>
                            <p className="text-sm font-semibold font-mono tabular-nums text-emerald-700">
                              {formatRupiah(w.total_paid)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-slate-500">Sisa Tagihan</p>
                            <p
                              className={`text-sm font-semibold font-mono tabular-nums ${
                                remaining > 0 ? 'text-red-700' : 'text-emerald-700'
                              }`}
                            >
                              {formatRupiah(remaining)}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 self-end xl:self-center">
                          <button
                            type="button"
                            onClick={() => openPaymentTxModal(w)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                          >
                            <Wallet className="h-3.5 w-3.5" />
                            <span>Catat Bayar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedWorkerIds((prev) => ({
                                ...prev,
                                [w.id]: !prev[w.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            <span>Riwayat ({(w.payment_history || []).length})</span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteWorker(w)}
                            aria-label={`Hapus ${w.worker_name}`}
                            className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="mt-4 pt-3 border-t border-slate-100">
                          {(w.payment_history || []).length === 0 ? (
                            <p className="text-xs text-slate-500">
                              Belum ada transaksi pembayaran tercatat.
                            </p>
                          ) : (
                            <table className="w-full text-left text-xs">
                              <thead>
                                <tr className="text-slate-500 border-b border-slate-100">
                                  <th className="py-1.5 pr-3">Tahap</th>
                                  <th className="py-1.5 pr-3">Tanggal</th>
                                  <th className="py-1.5 pr-3">Catatan</th>
                                  <th className="py-1.5 text-right">Nominal</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {(w.payment_history || []).map((entry) => (
                                  <tr key={entry.id}>
                                    <td className="py-2 pr-3 font-medium text-slate-900">
                                      {entry.stage}
                                    </td>
                                    <td className="py-2 pr-3 text-slate-600 tabular-nums">
                                      {formatDateID(entry.date)}
                                    </td>
                                    <td className="py-2 pr-3 text-slate-600">
                                      {entry.notes || '—'}
                                    </td>
                                    <td className="py-2 text-right font-mono tabular-nums font-medium text-emerald-700">
                                      {formatRupiah(entry.amount)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODE 2: HARIAN & DATA ABSENSI ==================== */}
      {workerMode === WorkerType.HARIAN && (
        <div className="space-y-5">
          {showHarianForm && (
            <form
              onSubmit={handleSaveHarianWorker}
              className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
            >
              <h4 className="text-sm font-semibold text-slate-900">
                Tambah Tukang Harian Baru
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Tukang Harian
                  </label>
                  <input
                    type="text"
                    required
                    value={harianForm.worker_name}
                    onChange={(e) =>
                      setHarianForm({ ...harianForm, worker_name: e.target.value })
                    }
                    placeholder="Contoh: Pak Slamet"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Posisi / Keahlian
                  </label>
                  <input
                    type="text"
                    required
                    value={harianForm.role}
                    onChange={(e) => setHarianForm({ ...harianForm, role: e.target.value })}
                    placeholder="Tukang Batu / Kenek / Tukang Cat"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Upah Harian (Rp / Hari)
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={harianForm.daily_rate}
                    onChange={(e) =>
                      setHarianForm({ ...harianForm, daily_rate: e.target.value })
                    }
                    placeholder="150000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kasbon Awal (Opsional, Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={harianForm.initial_dp}
                    onChange={(e) =>
                      setHarianForm({ ...harianForm, initial_dp: e.target.value })
                    }
                    placeholder="0"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowHarianForm(false)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingHarian}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingHarian ? 'Menyimpan...' : 'Simpan Tukang Harian'}
                </button>
              </div>
            </form>
          )}

          {harianWorkers.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
              <Users className="h-9 w-9 text-slate-300 mx-auto" />
              <p className="mt-2.5 text-sm font-semibold text-slate-900">
                Belum ada tukang harian di proyek ini
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Tambahkan daftar tukang harian terlebih dahulu untuk mulai mencatat absensi harian dan menghitung upah otomatis.
              </p>
              <button
                type="button"
                onClick={() => setShowHarianForm(true)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Tukang Harian</span>
              </button>
            </div>
          ) : (
            <>
              {/* 1. Form Input Absensi Harian Cepat */}
              <form
                onSubmit={handleSaveDailyAttendance}
                className="rounded-xl border border-slate-200 bg-white overflow-hidden"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Input Absensi Harian Tukang
                    </h4>
                    <p className="text-xs text-slate-500">
                      Pilih tanggal dan tandai kehadiran tiap tukang; total upah otomatis terhitung.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-slate-700 whitespace-nowrap">
                      Tanggal Absensi:
                    </label>
                    <input
                      type="date"
                      value={attendanceDate}
                      onChange={(e) => setAttendanceDate(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium focus:border-blue-700 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="divide-y divide-slate-100">
                  {harianWorkers.map(({ raw: w, cleanScope, meta }) => {
                    if (meta.worker_type !== WorkerType.HARIAN) return null;
                    const draft = attendanceDrafts[w.id] || {
                      status: '',
                      overtime_pay: '',
                      notes: '',
                    };

                    return (
                      <div
                        key={w.id}
                        className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="min-w-[180px]">
                          <p className="text-sm font-semibold text-slate-900">{w.worker_name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {cleanScope || 'Tukang Harian'} ·{' '}
                            <span className="font-mono font-medium text-slate-700">
                              {formatRupiah(meta.daily_rate)}/hari
                            </span>
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {Object.values(AttendanceStatus).map((st) => {
                            const selected = draft.status === st;
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() =>
                                  setAttendanceDrafts((prev) => ({
                                    ...prev,
                                    [w.id]: {
                                      ...draft,
                                      status: selected ? '' : st,
                                    },
                                  }))
                                }
                                className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                                  selected
                                    ? st === AttendanceStatus.HADIR
                                      ? 'border-emerald-600 bg-emerald-600 text-white'
                                      : st === AttendanceStatus.SETENGAH_HARI
                                        ? 'border-amber-600 bg-amber-500 text-white'
                                        : st === AttendanceStatus.LEMBUR
                                          ? 'border-blue-700 bg-blue-700 text-white'
                                          : 'border-red-600 bg-red-600 text-white'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {st}
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 flex-1 lg:max-w-sm">
                          {draft.status === AttendanceStatus.LEMBUR && (
                            <input
                              type="number"
                              min="0"
                              value={draft.overtime_pay}
                              onChange={(e) =>
                                setAttendanceDrafts((prev) => ({
                                  ...prev,
                                  [w.id]: { ...draft, overtime_pay: e.target.value },
                                }))
                              }
                              placeholder="Bonus lembur (Rp)"
                              className="w-36 rounded-lg border border-blue-300 px-2.5 py-1.5 text-xs font-mono focus:border-blue-700 focus:outline-none"
                            />
                          )}
                          <input
                            type="text"
                            value={draft.notes}
                            onChange={(e) =>
                              setAttendanceDrafts((prev) => ({
                                ...prev,
                                [w.id]: { ...draft, notes: e.target.value },
                              }))
                            }
                            placeholder="Catatan pekerjaan hari ini..."
                            className="flex-1 min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-500">
                    Hadir = 100% upah · Setengah Hari = 50% · Lembur = 100% + bonus · Tidak Hadir = Rp 0
                  </span>
                  <button
                    type="submit"
                    disabled={savingAttendance}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {savingAttendance
                      ? 'Menyimpan Absensi...'
                      : `Simpan Absensi (${formatDateID(attendanceDate)})`}
                  </button>
                </div>
              </form>

              {/* 2. Rekap Upah & Pembayaran Per Tukang Harian */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-3.5">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Rekap Kehadiran &amp; Upah Tukang Harian
                  </h4>
                </div>
                <div className="divide-y divide-slate-200">
                  {harianWorkers.map(({ raw: w, cleanScope, meta }) => {
                    if (meta.worker_type !== WorkerType.HARIAN) return null;
                    const summary = summarizeHarianAttendance(meta.attendance);
                    const remaining = Math.max(0, Number(w.contract_value) - Number(w.total_paid));
                    const isExpanded = !!expandedWorkerIds[w.id];

                    return (
                      <div key={w.id} className="p-4 sm:p-5">
                        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <h5 className="text-sm font-semibold text-slate-900">
                                {w.worker_name}
                              </h5>
                              <span className="text-xs text-slate-500">
                                · {cleanScope || 'Tukang Harian'}
                              </span>
                              <span
                                className={`text-xs font-semibold ${
                                  w.payment_status === WorkerPaymentStatus.LUNAS
                                    ? 'text-emerald-700'
                                    : w.payment_status === WorkerPaymentStatus.DP_TERMIN
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                }`}
                              >
                                · {w.payment_status}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1 tabular-nums">
                              Upah: <strong className="font-mono">{formatRupiah(meta.daily_rate)}/hari</strong>{' '}
                              <span className="mx-1.5 text-slate-300">|</span>
                              Absensi: <strong className="text-slate-700">{summary.effectiveDays} hari efektif</strong>{' '}
                              ({summary.hadir} Hadir, {summary.setengahHari} ½ Hari, {summary.lembur} Lembur,{' '}
                              {summary.tidakHadir} Alpa)
                            </p>
                          </div>

                          <div className="grid grid-cols-3 gap-4 sm:gap-6 text-right">
                            <div>
                              <p className="text-xs text-slate-500">Total Upah</p>
                              <p className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                                {formatRupiah(w.contract_value)}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-slate-500">Sudah Dibayar</p>
                              <p className="text-sm font-semibold font-mono tabular-nums text-emerald-700">
                                {formatRupiah(w.total_paid)}
                              </p>
                            </div>
                            <div>
                              <p className="text-xs text-slate-500">Sisa Upah</p>
                              <p
                                className={`text-sm font-semibold font-mono tabular-nums ${
                                  remaining > 0 ? 'text-red-700' : 'text-emerald-700'
                                }`}
                              >
                                {formatRupiah(remaining)}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 self-end xl:self-center">
                            <button
                              type="button"
                              onClick={() => openPaymentTxModal(w)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                            >
                              <Wallet className="h-3.5 w-3.5" />
                              <span>Catat Bayar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedWorkerIds((prev) => ({
                                  ...prev,
                                  [w.id]: !prev[w.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                              <span>Bayar ({(w.payment_history || []).length})</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteWorker(w)}
                              aria-label={`Hapus ${w.worker_name}`}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-4 pt-3 border-t border-slate-100">
                            {(w.payment_history || []).length === 0 ? (
                              <p className="text-xs text-slate-500">
                                Belum ada pembayaran upah tercatat.
                              </p>
                            ) : (
                              <table className="w-full text-left text-xs">
                                <thead>
                                  <tr className="text-slate-500 border-b border-slate-100">
                                    <th className="py-1.5 pr-3">Keterangan</th>
                                    <th className="py-1.5 pr-3">Tanggal</th>
                                    <th className="py-1.5 pr-3">Catatan</th>
                                    <th className="py-1.5 text-right">Nominal</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {(w.payment_history || []).map((entry) => (
                                    <tr key={entry.id}>
                                      <td className="py-2 pr-3 font-medium text-slate-900">
                                        {entry.stage}
                                      </td>
                                      <td className="py-2 pr-3 text-slate-600 tabular-nums">
                                        {formatDateID(entry.date)}
                                      </td>
                                      <td className="py-2 pr-3 text-slate-600">
                                        {entry.notes || '—'}
                                      </td>
                                      <td className="py-2 text-right font-mono tabular-nums font-medium text-emerald-700">
                                        {formatRupiah(entry.amount)}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 3. Tabel Data Absensi (Log Kehadiran) */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Data Absensi Harian ({allAttendanceRows.length} catatan)
                    </h4>
                    <p className="text-xs text-slate-500">
                      Riwayat absensi seluruh tukang harian yang tercatat pada proyek ini.
                    </p>
                  </div>
                  <select
                    value={attendanceFilterWorkerId}
                    onChange={(e) => setAttendanceFilterWorkerId(e.target.value)}
                    aria-label="Filter absensi per tukang"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-700 focus:outline-none"
                  >
                    <option value="Semua">Semua Tukang Harian</option>
                    {harianWorkers.map(({ raw: w }) => (
                      <option key={w.id} value={w.id}>
                        {w.worker_name}
                      </option>
                    ))}
                  </select>
                </div>

                {allAttendanceRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">
                    Belum ada data absensi tercatat. Gunakan form Input Absensi Harian di atas.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 font-medium">
                          <th className="py-2.5 px-4">Tanggal</th>
                          <th className="py-2.5 px-4">Nama Tukang</th>
                          <th className="py-2.5 px-4">Keahlian</th>
                          <th className="py-2.5 px-4">Status Kehadiran</th>
                          <th className="py-2.5 px-4 text-right">Upah Hari Itu</th>
                          <th className="py-2.5 px-4">Catatan</th>
                          <th className="py-2.5 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {allAttendanceRows.map(({ worker, role, entry, wage }) => (
                          <tr key={`${worker.id}-${entry.id}`} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatDateID(entry.date)}
                            </td>
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              {worker.worker_name}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{role}</td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                                  entry.status === AttendanceStatus.HADIR
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : entry.status === AttendanceStatus.SETENGAH_HARI
                                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                      : entry.status === AttendanceStatus.LEMBUR
                                        ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                        : 'bg-red-50 text-red-700 border border-red-200'
                                }`}
                              >
                                {entry.status}
                                {entry.status === AttendanceStatus.LEMBUR && entry.overtime_pay > 0
                                  ? ` (+${formatRupiah(entry.overtime_pay)})`
                                  : ''}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                              {formatRupiah(wage)}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600">{entry.notes || '—'}</td>
                            <td className="py-2.5 px-4 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteAttendanceEntry(worker, entry.id)}
                                aria-label="Hapus entri absensi"
                                className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* MODAL CATAT PEMBAYARAN TUKANG (BORONGAN & HARIAN) */}
      {payingWorker && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                Catat Pembayaran — {payingWorker.worker_name}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                Sisa tagihan saat ini:{' '}
                {formatRupiah(
                  Math.max(0, Number(payingWorker.contract_value) - Number(payingWorker.total_paid))
                )}
              </p>
            </div>
            <form onSubmit={handleSavePaymentTx} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tahap / Jenis Pembayaran
                </label>
                <select
                  value={paymentTxForm.stage}
                  onChange={(e) => setPaymentTxForm({ ...paymentTxForm, stage: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="DP">DP (Uang Muka)</option>
                  <option value="Mingguan">Upah Mingguan</option>
                  <option value="Kasbon">Kasbon</option>
                  <option value="Termin 1">Termin 1</option>
                  <option value="Termin 2">Termin 2</option>
                  <option value="Termin 3">Termin 3</option>
                  <option value="Pelunasan">Pelunasan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nominal Pembayaran (Rp)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={paymentTxForm.amount}
                  onChange={(e) => setPaymentTxForm({ ...paymentTxForm, amount: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tanggal Pembayaran
                </label>
                <input
                  type="date"
                  required
                  value={paymentTxForm.date}
                  onChange={(e) => setPaymentTxForm({ ...paymentTxForm, date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan / Bukti Transfer
                </label>
                <input
                  type="text"
                  value={paymentTxForm.notes}
                  onChange={(e) => setPaymentTxForm({ ...paymentTxForm, notes: e.target.value })}
                  placeholder="Contoh: Transfer upah minggu ke-2"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingWorker(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingPaymentTx}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingPaymentTx ? 'Menyimpan...' : 'Simpan Pembayaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
