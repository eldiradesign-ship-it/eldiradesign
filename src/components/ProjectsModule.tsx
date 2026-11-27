import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah, todayISODate } from '../lib/format';
import { getSupabaseClient } from '../lib/supabase';
import {
  MaterialUsage,
  Project,
  ProjectRabItem,
  ProjectStatus,
  WorkerPayment,
  WorkerPaymentEntry,
  WorkerPaymentStatus,
} from '../types/database';
import { useToast } from './Toast';

interface ProjectsModuleProps {
  projects: Project[];
  materialUsage: MaterialUsage[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onReloadAll: () => Promise<void>;
  userId: string;
}

type ProjectSubTab = 'rab' | 'workers' | 'profit';

export function ProjectsModule({
  projects,
  materialUsage,
  selectedProjectId,
  onSelectProject,
  onReloadAll,
  userId,
}: ProjectsModuleProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('Semua');

  // Project Modal State
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [projectForm, setProjectForm] = useState({
    name: '',
    client_name: '',
    address: '',
    project_value: '',
    start_date: todayISODate(),
    deadline: '',
    status: ProjectStatus.BERJALAN,
    progress: '0',
    description: '',
  });

  // Detail State
  const [activeTab, setActiveTab] = useState<ProjectSubTab>('rab');
  const [rabItems, setRabItems] = useState<ProjectRabItem[]>([]);
  const [workerPayments, setWorkerPayments] = useState<WorkerPayment[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // RAB Form State
  const [showRabForm, setShowRabForm] = useState(false);
  const [editingRab, setEditingRab] = useState<ProjectRabItem | null>(null);
  const [savingRab, setSavingRab] = useState(false);
  const [rabForm, setRabForm] = useState({
    category: 'Pekerjaan Struktur',
    item_name: '',
    volume: '1',
    unit: 'ls',
    unit_price: '',
    notes: '',
  });

  // Worker Form State
  const [showWorkerForm, setShowWorkerForm] = useState(false);
  const [savingWorker, setSavingWorker] = useState(false);
  const [workerForm, setWorkerForm] = useState({
    worker_name: '',
    work_scope: '',
    contract_value: '',
    initial_dp: '',
    dp_date: todayISODate(),
    notes: '',
  });

  // Add Payment Transaction Modal
  const [payingWorker, setPayingWorker] = useState<WorkerPayment | null>(null);
  const [savingPaymentTx, setSavingPaymentTx] = useState(false);
  const [paymentTxForm, setPaymentTxForm] = useState({
    stage: 'Termin 1',
    amount: '',
    date: todayISODate(),
    notes: '',
  });
  const [expandedWorkerIds, setExpandedWorkerIds] = useState<Record<string, boolean>>({});

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      const matchesStatus = statusFilter === 'Semua' || p.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.client_name.toLowerCase().includes(q) ||
        p.address.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [projects, search, statusFilter]);

  const loadProjectDetail = async (projectId: string) => {
    const client = getSupabaseClient();
    if (!client) return;
    setLoadingDetail(true);
    try {
      const [rabRes, workerRes] = await Promise.all([
        client
          .from('project_rab_items')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: true }),
        client
          .from('worker_payments')
          .select('*')
          .eq('project_id', projectId)
          .order('created_at', { ascending: true }),
      ]);
      if (rabRes.error) throw rabRes.error;
      if (workerRes.error) throw workerRes.error;
      setRabItems((rabRes.data || []) as ProjectRabItem[]);
      setWorkerPayments((workerRes.data || []) as WorkerPayment[]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat detail proyek.';
      showToast('error', 'Gagal Memuat Detail', msg);
    } finally {
      setLoadingDetail(false);
    }
  };

  useEffect(() => {
    if (selectedProjectId) {
      loadProjectDetail(selectedProjectId);
    } else {
      setRabItems([]);
      setWorkerPayments([]);
    }
  }, [selectedProjectId]);

  const openNewProjectModal = () => {
    setEditingProject(null);
    setProjectForm({
      name: '',
      client_name: '',
      address: '',
      project_value: '',
      start_date: todayISODate(),
      deadline: '',
      status: ProjectStatus.BERJALAN,
      progress: '0',
      description: '',
    });
    setShowProjectModal(true);
  };

  const openEditProjectModal = (p: Project) => {
    setEditingProject(p);
    setProjectForm({
      name: p.name,
      client_name: p.client_name,
      address: p.address,
      project_value: String(p.project_value),
      start_date: p.start_date || '',
      deadline: p.deadline || '',
      status: p.status,
      progress: String(p.progress),
      description: p.description,
    });
    setShowProjectModal(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) return;

    const valueNum = parseFloat(projectForm.project_value || '0');
    const progressNum = Math.min(100, Math.max(0, parseInt(projectForm.progress || '0', 10)));

    if (Number.isNaN(valueNum) || valueNum < 0) {
      showToast('error', 'Nilai Tidak Valid', 'Nilai proyek harus berupa angka positif.');
      return;
    }

    setSavingProject(true);
    try {
      const payload = {
        name: projectForm.name.trim(),
        client_name: projectForm.client_name.trim(),
        address: projectForm.address.trim(),
        project_value: valueNum,
        start_date: projectForm.start_date || null,
        deadline: projectForm.deadline || null,
        status: projectForm.status,
        progress: progressNum,
        description: projectForm.description.trim(),
      };

      if (editingProject) {
        const { error } = await client.from('projects').update(payload).eq('id', editingProject.id);
        if (error) throw error;
        showToast('success', 'Proyek Diperbarui', `Data "${payload.name}" berhasil disimpan.`);
      } else {
        const { error } = await client
          .from('projects')
          .insert({ ...payload, created_by: userId });
        if (error) throw error;
        showToast('success', 'Proyek Ditambahkan', `Proyek baru "${payload.name}" berhasil dibuat.`);
      }
      setShowProjectModal(false);
      await onReloadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan data proyek.';
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingProject(false);
    }
  };

  const handleDeleteProject = async (p: Project) => {
    const client = getSupabaseClient();
    if (!client) return;
    setSavingProject(true);
    try {
      const { error } = await client.from('projects').delete().eq('id', p.id);
      if (error) throw error;
      showToast('success', 'Proyek Dihapus', `Proyek "${p.name}" telah dihapus.`);
      if (selectedProjectId === p.id) onSelectProject(null);
      await onReloadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus proyek.';
      showToast('error', 'Gagal Menghapus', msg);
    } finally {
      setSavingProject(false);
    }
  };

  // RAB Handlers
  const openNewRab = () => {
    setEditingRab(null);
    setRabForm({
      category: 'Pekerjaan Struktur',
      item_name: '',
      volume: '1',
      unit: 'ls',
      unit_price: '',
      notes: '',
    });
    setShowRabForm(true);
  };

  const openEditRab = (item: ProjectRabItem) => {
    setEditingRab(item);
    setRabForm({
      category: item.category,
      item_name: item.item_name,
      volume: String(item.volume),
      unit: item.unit,
      unit_price: String(item.unit_price),
      notes: item.notes,
    });
    setShowRabForm(true);
  };

  const handleSaveRab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const client = getSupabaseClient();
    if (!client) return;

    const vol = parseFloat(rabForm.volume);
    const price = parseFloat(rabForm.unit_price || '0');
    if (Number.isNaN(vol) || vol <= 0) {
      showToast('error', 'Volume Tidak Valid', 'Volume pekerjaan harus lebih dari 0.');
      return;
    }

    setSavingRab(true);
    try {
      const payload = {
        project_id: selectedProject.id,
        category: rabForm.category.trim() || 'Umum',
        item_name: rabForm.item_name.trim(),
        volume: vol,
        unit: rabForm.unit.trim() || 'ls',
        unit_price: Number.isNaN(price) ? 0 : price,
        notes: rabForm.notes.trim(),
      };

      if (editingRab) {
        const { error } = await client
          .from('project_rab_items')
          .update(payload)
          .eq('id', editingRab.id);
        if (error) throw error;
        showToast('success', 'Item RAB Diperbarui', payload.item_name);
      } else {
        const { error } = await client.from('project_rab_items').insert(payload);
        if (error) throw error;
        showToast('success', 'Item RAB Ditambahkan', payload.item_name);
      }
      setShowRabForm(false);
      await loadProjectDetail(selectedProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan item RAB.';
      showToast('error', 'Gagal Menyimpan RAB', msg);
    } finally {
      setSavingRab(false);
    }
  };

  const handleDeleteRab = async (id: string) => {
    if (!selectedProject) return;
    const client = getSupabaseClient();
    if (!client) return;
    try {
      const { error } = await client.from('project_rab_items').delete().eq('id', id);
      if (error) throw error;
      showToast('success', 'Item RAB Dihapus');
      await loadProjectDetail(selectedProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus item RAB.';
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  // Worker Borongan Handlers
  const handleSaveWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    const client = getSupabaseClient();
    if (!client) return;

    const contractVal = parseFloat(workerForm.contract_value || '0');
    const dpVal = parseFloat(workerForm.initial_dp || '0');
    if (Number.isNaN(contractVal) || contractVal <= 0) {
      showToast('error', 'Nilai Borongan Tidak Valid', 'Masukkan nilai borongan lebih dari 0.');
      return;
    }

    const history: WorkerPaymentEntry[] = [];
    let totalPaid = 0;
    if (!Number.isNaN(dpVal) && dpVal > 0) {
      totalPaid = dpVal;
      history.push({
        id: `${Date.now()}`,
        stage: dpVal >= contractVal ? 'Lunas' : 'DP',
        amount: dpVal,
        date: workerForm.dp_date || todayISODate(),
        notes: workerForm.notes.trim() || 'Pembayaran awal / DP',
      });
    }

    const status =
      totalPaid <= 0
        ? WorkerPaymentStatus.BELUM_BAYAR
        : totalPaid >= contractVal
          ? WorkerPaymentStatus.LUNAS
          : WorkerPaymentStatus.DP_TERMIN;

    setSavingWorker(true);
    try {
      const { error } = await client.from('worker_payments').insert({
        project_id: selectedProject.id,
        worker_name: workerForm.worker_name.trim(),
        work_scope: workerForm.work_scope.trim(),
        contract_value: contractVal,
        total_paid: totalPaid,
        payment_status: status,
        payment_history: history,
      });
      if (error) throw error;
      showToast('success', 'Kontrak Tukang Disimpan', workerForm.worker_name.trim());
      setShowWorkerForm(false);
      setWorkerForm({
        worker_name: '',
        work_scope: '',
        contract_value: '',
        initial_dp: '',
        dp_date: todayISODate(),
        notes: '',
      });
      await loadProjectDetail(selectedProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan kontrak tukang.';
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingWorker(false);
    }
  };

  const openPaymentTxModal = (worker: WorkerPayment) => {
    const remaining = Math.max(0, Number(worker.contract_value) - Number(worker.total_paid));
    setPayingWorker(worker);
    setPaymentTxForm({
      stage: Number(worker.total_paid) === 0 ? 'DP' : 'Termin',
      amount: remaining > 0 ? String(remaining) : '',
      date: todayISODate(),
      notes: '',
    });
  };

  const handleSavePaymentTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject || !payingWorker) return;
    const client = getSupabaseClient();
    if (!client) return;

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
    const newStatus =
      newTotalPaid >= Number(payingWorker.contract_value)
        ? WorkerPaymentStatus.LUNAS
        : WorkerPaymentStatus.DP_TERMIN;

    setSavingPaymentTx(true);
    try {
      const { error } = await client
        .from('worker_payments')
        .update({
          total_paid: newTotalPaid,
          payment_status: newStatus,
          payment_history: updatedHistory,
        })
        .eq('id', payingWorker.id);
      if (error) throw error;
      showToast(
        'success',
        'Pembayaran Dicatat',
        `${paymentTxForm.stage} sebesar ${formatRupiah(amount)} untuk ${payingWorker.worker_name}.`
      );
      setPayingWorker(null);
      await loadProjectDetail(selectedProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mencatat pembayaran.';
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingPaymentTx(false);
    }
  };

  const handleDeleteWorker = async (worker: WorkerPayment) => {
    if (!selectedProject) return;
    const client = getSupabaseClient();
    if (!client) return;
    try {
      const { error } = await client.from('worker_payments').delete().eq('id', worker.id);
      if (error) throw error;
      showToast('success', 'Data Tukang Dihapus', worker.worker_name);
      await loadProjectDetail(selectedProject.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menghapus data tukang.';
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  // Calculations for Selected Project
  const projectMaterialUsages = useMemo(() => {
    if (!selectedProject) return [];
    return materialUsage.filter((u) => u.project_id === selectedProject.id);
  }, [materialUsage, selectedProject]);

  const totalRab = useMemo(
    () => rabItems.reduce((sum, item) => sum + Number(item.total_price || 0), 0),
    [rabItems]
  );

  const totalWorkerContract = useMemo(
    () => workerPayments.reduce((sum, w) => sum + Number(w.contract_value || 0), 0),
    [workerPayments]
  );

  const totalWorkerPaid = useMemo(
    () => workerPayments.reduce((sum, w) => sum + Number(w.total_paid || 0), 0),
    [workerPayments]
  );

  const totalMaterialCost = useMemo(
    () => projectMaterialUsages.reduce((sum, u) => sum + Number(u.total_cost || 0), 0),
    [projectMaterialUsages]
  );

  const projectValue = Number(selectedProject?.project_value || 0);
  const totalRealizationCost = totalMaterialCost + totalWorkerContract;
  const netProfit = projectValue - totalRealizationCost;
  const profitMarginPct = projectValue > 0 ? (netProfit / projectValue) * 100 : 0;

  return (
    <div className="space-y-6">
      {/* LIST VIEW */}
      {!selectedProject ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Daftar Proyek &amp; Kontrak</h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Kelola data proyek, item RAB, jasa tukang borongan, serta laporan laba rugi.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewProjectModal}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer self-start sm:self-auto whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Proyek Baru</span>
            </button>
          </div>

          {/* Search & Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama proyek, klien, atau lokasi..."
                className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 overflow-x-auto">
              {['Semua', ...Object.values(ProjectStatus)].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {filteredProjects.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
              <p className="text-base font-semibold text-slate-900">Belum ada proyek ditemukan</p>
              <p className="text-sm text-slate-500 mt-1">
                Tambahkan proyek baru untuk mulai menyusun RAB dan memantau realisasi biaya.
              </p>
              <button
                type="button"
                onClick={openNewProjectModal}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Proyek Baru</span>
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <th className="py-3.5 px-4">Nama Proyek &amp; Lokasi</th>
                      <th className="py-3.5 px-4">Klien</th>
                      <th className="py-3.5 px-4">Timeline &amp; Deadline</th>
                      <th className="py-3.5 px-4 text-right">Nilai Proyek</th>
                      <th className="py-3.5 px-4 w-36">Progress</th>
                      <th className="py-3.5 px-4 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredProjects.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3.5 px-4">
                          <button
                            type="button"
                            onClick={() => onSelectProject(p.id)}
                            className="text-left font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                          >
                            {p.name}
                          </button>
                          <p className="text-xs text-slate-500 mt-0.5">{p.address || 'Alamat belum diisi'}</p>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">{p.client_name}</td>
                        <td className="py-3.5 px-4 text-xs">
                          <p
                            className={`font-medium ${
                              p.status === ProjectStatus.SELESAI
                                ? 'text-emerald-700'
                                : p.status === ProjectStatus.TERTUNDA
                                  ? 'text-amber-700'
                                  : 'text-blue-700'
                            }`}
                          >
                            {p.status}
                          </p>
                          <p className="text-slate-500 mt-0.5 tabular-nums">
                            {formatDateID(p.start_date)} – {formatDateID(p.deadline)}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatRupiah(p.project_value)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
                              <div
                                className="h-full bg-blue-700 rounded-full"
                                style={{ width: `${p.progress}%` }}
                              />
                            </div>
                            <span className="text-xs font-mono tabular-nums text-slate-700 w-9 text-right">
                              {p.progress}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onSelectProject(p.id)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProjectModal(p)}
                              aria-label={`Edit ${p.name}`}
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProject(p)}
                              aria-label={`Hapus ${p.name}`}
                              className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      ) : (
        /* DETAIL VIEW */
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <button
                type="button"
                onClick={() => onSelectProject(null)}
                className="mt-0.5 rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
                aria-label="Kembali ke daftar proyek"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div>
                <h2 className="text-xl font-bold text-slate-900">{selectedProject.name}</h2>
                <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span>Klien: <strong className="text-slate-700">{selectedProject.client_name}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedProject.address || 'Alamat belum diisi'}</span>
                  <span aria-hidden="true">·</span>
                  <span>Status: <strong className="text-blue-700">{selectedProject.status}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">Deadline: {formatDateID(selectedProject.deadline)}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => openEditProjectModal(selectedProject)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer self-start sm:self-auto"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit Data Proyek</span>
            </button>
          </div>

          {/* Summary Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Nilai Kontrak Proyek</p>
              <p className="mt-1 text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatRupiah(selectedProject.project_value)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Total Anggaran RAB</p>
              <p className="mt-1 text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatRupiah(totalRab)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Progress Fisik</p>
              <p className="mt-1 text-lg font-bold text-blue-700 font-mono tabular-nums">
                {selectedProject.progress}%
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs text-slate-500">Estimasi Laba / Rugi</p>
              <p
                className={`mt-1 text-lg font-bold font-mono tabular-nums ${
                  netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {formatRupiah(netProfit)}
              </p>
            </div>
          </div>

          {/* Sub-Tabs */}
          <div className="border-b border-slate-200 flex gap-6 overflow-x-auto">
            {[
              { id: 'rab', label: 'Item & RAB' },
              { id: 'workers', label: 'Jasa Tukang Borongan' },
              { id: 'profit', label: 'Realisasi & Laba Rugi' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as ProjectSubTab)}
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

          {loadingDetail ? (
            <div className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ) : (
            <>
              {/* SUB-TAB 1: ITEM & RAB */}
              {activeTab === 'rab' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Rencana Anggaran Biaya (RAB)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Daftar item pekerjaan proyek dan estimasi biaya per item.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openNewRab}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Tambah Item RAB</span>
                    </button>
                  </div>

                  {showRabForm && (
                    <form
                      onSubmit={handleSaveRab}
                      className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
                    >
                      <h4 className="text-sm font-semibold text-slate-900">
                        {editingRab ? 'Edit Item RAB' : 'Tambah Item Pekerjaan RAB'}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Kategori Pekerjaan
                          </label>
                          <input
                            type="text"
                            required
                            value={rabForm.category}
                            onChange={(e) => setRabForm({ ...rabForm, category: e.target.value })}
                            placeholder="Struktur / Finishing"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                        <div className="lg:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Uraian Item Pekerjaan
                          </label>
                          <input
                            type="text"
                            required
                            value={rabForm.item_name}
                            onChange={(e) => setRabForm({ ...rabForm, item_name: e.target.value })}
                            placeholder="Contoh: Pengecoran Pondasi Footplate"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Volume
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              value={rabForm.volume}
                              onChange={(e) => setRabForm({ ...rabForm, volume: e.target.value })}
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
                              value={rabForm.unit}
                              onChange={(e) => setRabForm({ ...rabForm, unit: e.target.value })}
                              placeholder="m2 / ls"
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Harga Satuan (Rp)
                          </label>
                          <input
                            type="number"
                            min="0"
                            required
                            value={rabForm.unit_price}
                            onChange={(e) => setRabForm({ ...rabForm, unit_price: e.target.value })}
                            placeholder="0"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowRabForm(false)}
                          className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={savingRab}
                          className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                        >
                          {savingRab ? 'Menyimpan...' : 'Simpan Item RAB'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {rabItems.length === 0 ? (
                      <div className="p-10 text-center text-sm text-slate-500">
                        Belum ada item RAB untuk proyek ini.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                              <th className="py-3 px-4">Kategori</th>
                              <th className="py-3 px-4">Item Pekerjaan</th>
                              <th className="py-3 px-4 text-right">Volume</th>
                              <th className="py-3 px-4 text-right">Harga Satuan</th>
                              <th className="py-3 px-4 text-right">Subtotal RAB</th>
                              <th className="py-3 px-4 text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {rabItems.map((item) => (
                              <tr key={item.id} className="hover:bg-slate-50/70">
                                <td className="py-3 px-4 text-xs font-medium text-slate-600">
                                  {item.category}
                                </td>
                                <td className="py-3 px-4 font-medium text-slate-900">
                                  {item.item_name}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                  {formatNumber(item.volume)} {item.unit}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                  {formatRupiah(item.unit_price)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                  {formatRupiah(item.total_price)}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => openEditRab(item)}
                                    className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                                    aria-label={`Edit ${item.item_name}`}
                                  >
                                    <Edit3 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRab(item.id)}
                                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                                    aria-label={`Hapus ${item.item_name}`}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-sm">
                              <td colSpan={4} className="py-3 px-4 text-right text-slate-700">
                                Total RAB Proyek
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                                {formatRupiah(totalRab)}
                              </td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* SUB-TAB 2: JASA TUKANG BORONGAN */}
              {activeTab === 'workers' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Jasa Tukang Borongan &amp; Termin Pembayaran
                      </h3>
                      <p className="text-xs text-slate-500">
                        Catat nilai kontrak borongan, riwayat pembayaran DP/termin/lunas, serta sisa tagihan.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowWorkerForm(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>Tambah Kontrak Tukang</span>
                    </button>
                  </div>

                  {showWorkerForm && (
                    <form
                      onSubmit={handleSaveWorker}
                      className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
                    >
                      <h4 className="text-sm font-semibold text-slate-900">
                        Kontrak Jasa Tukang / Tim Borongan Baru
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Nama Tukang / Mandor Tim
                          </label>
                          <input
                            type="text"
                            required
                            value={workerForm.worker_name}
                            onChange={(e) =>
                              setWorkerForm({ ...workerForm, worker_name: e.target.value })
                            }
                            placeholder="Contoh: Tim Pak Hendra"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Lingkup Pekerjaan
                          </label>
                          <input
                            type="text"
                            required
                            value={workerForm.work_scope}
                            onChange={(e) =>
                              setWorkerForm({ ...workerForm, work_scope: e.target.value })
                            }
                            placeholder="Pasang Bata & Plester"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Nilai Borongan (Rp)
                          </label>
                          <input
                            type="number"
                            min="1"
                            required
                            value={workerForm.contract_value}
                            onChange={(e) =>
                              setWorkerForm({ ...workerForm, contract_value: e.target.value })
                            }
                            placeholder="15000000"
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
                            value={workerForm.initial_dp}
                            onChange={(e) =>
                              setWorkerForm({ ...workerForm, initial_dp: e.target.value })
                            }
                            placeholder="0"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowWorkerForm(false)}
                          className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="submit"
                          disabled={savingWorker}
                          className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                        >
                          {savingWorker ? 'Menyimpan...' : 'Simpan Kontrak'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {workerPayments.length === 0 ? (
                      <div className="p-10 text-center text-sm text-slate-500">
                        Belum ada kontrak jasa tukang borongan pada proyek ini.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-200">
                        {workerPayments.map((w) => {
                          const remaining = Math.max(
                            0,
                            Number(w.contract_value) - Number(w.total_paid)
                          );
                          const isExpanded = !!expandedWorkerIds[w.id];
                          return (
                            <div key={w.id} className="p-4 sm:p-5">
                              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                                <div>
                                  <div className="flex items-center gap-2.5">
                                    <h4 className="text-sm font-semibold text-slate-900">
                                      {w.worker_name}
                                    </h4>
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
                                  <p className="text-xs text-slate-500 mt-0.5">{w.work_scope}</p>
                                </div>

                                <div className="grid grid-cols-3 gap-4 sm:gap-6 text-right">
                                  <div>
                                    <p className="text-xs text-slate-500">Nilai Borongan</p>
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

                                <div className="flex items-center gap-2 self-end lg:self-center">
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

              {/* SUB-TAB 3: REALISASI & LABA RUGI */}
              {activeTab === 'profit' && (
                <div className="space-y-6">
                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          Laporan Laba Rugi Proyek
                        </h3>
                        <p className="text-xs text-slate-500">
                          Rumus: Nilai Proyek − (Total Realisasi Bahan + Total Jasa Tukang Borongan)
                        </p>
                      </div>
                      <span
                        className={`text-sm font-bold font-mono tabular-nums ${
                          netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {netProfit >= 0 ? 'LABA BERSIH' : 'RUGI'} · Margin {profitMarginPct.toFixed(1)}%
                      </span>
                    </div>

                    <div className="mt-4 divide-y divide-slate-100 text-sm">
                      <div className="py-3 flex items-center justify-between">
                        <span className="font-medium text-slate-700">Nilai Kontrak Proyek</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatRupiah(projectValue)}
                        </span>
                      </div>
                      <div className="py-3 flex items-center justify-between">
                        <div>
                          <span className="text-slate-700">Total Realisasi Bahan (Gudang)</span>
                          <p className="text-xs text-slate-400 tabular-nums">
                            {projectMaterialUsages.length} kali pengambilan material dari gudang
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-slate-900">
                          − {formatRupiah(totalMaterialCost)}
                        </span>
                      </div>
                      <div className="py-3 flex items-center justify-between">
                        <div>
                          <span className="text-slate-700">Total Jasa Tukang Borongan</span>
                          <p className="text-xs text-slate-400 tabular-nums">
                            Sudah dibayarkan: {formatRupiah(totalWorkerPaid)} dari kontrak{' '}
                            {formatRupiah(totalWorkerContract)}
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-slate-900">
                          − {formatRupiah(totalWorkerContract)}
                        </span>
                      </div>
                      <div className="py-3 flex items-center justify-between bg-slate-50 px-3 rounded-lg mt-2">
                        <span className="font-bold text-slate-900">
                          {netProfit >= 0 ? 'Laba Bersih Proyek' : 'Defisit / Rugi Proyek'}
                        </span>
                        <span
                          className={`text-lg font-bold font-mono tabular-nums ${
                            netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {formatRupiah(netProfit)} ({profitMarginPct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Detail Realisasi Bahan Terpakai */}
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="border-b border-slate-200 px-5 py-4">
                      <h4 className="text-sm font-semibold text-slate-900">
                        Rincian Realisasi Penggunaan Bahan
                      </h4>
                      <p className="text-xs text-slate-500">
                        Data ditarik otomatis dari modul Penggunaan Bahan khusus proyek ini.
                      </p>
                    </div>
                    {projectMaterialUsages.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        Belum ada pengambilan bahan dari gudang untuk proyek ini.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                              <th className="py-3 px-4">Tanggal</th>
                              <th className="py-3 px-4">Nama Material</th>
                              <th className="py-3 px-4">Pengambil</th>
                              <th className="py-3 px-4 text-right">Jumlah</th>
                              <th className="py-3 px-4 text-right">Harga Satuan</th>
                              <th className="py-3 px-4 text-right">Total Biaya</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {projectMaterialUsages.map((u) => (
                              <tr key={u.id}>
                                <td className="py-3 px-4 text-xs text-slate-600 tabular-nums">
                                  {formatDateID(u.usage_date)}
                                </td>
                                <td className="py-3 px-4 font-medium text-slate-900">{u.item_name}</td>
                                <td className="py-3 px-4 text-xs text-slate-600">
                                  {u.taken_by || '—'}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                  {formatNumber(u.quantity)} {u.unit}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                  {formatRupiah(u.unit_price)}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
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
            </>
          )}
        </div>
      )}

      {/* MODAL TAMBAH / EDIT PROYEK */}
      {showProjectModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="border-b border-slate-200 px-6 py-4">
              <h3 className="text-base font-semibold text-slate-900">
                {editingProject ? 'Edit Data Proyek' : 'Buat Proyek Baru'}
              </h3>
            </div>
            <form onSubmit={handleSaveProject} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Proyek
                  </label>
                  <input
                    type="text"
                    required
                    value={projectForm.name}
                    onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })}
                    placeholder="Contoh: Pembangunan Rumah 2 Lantai Cluster Melati"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Klien
                  </label>
                  <input
                    type="text"
                    required
                    value={projectForm.client_name}
                    onChange={(e) =>
                      setProjectForm({ ...projectForm, client_name: e.target.value })
                    }
                    placeholder="Bpk. Ahmad Wijaya"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nilai Proyek (Rp)
                  </label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={projectForm.project_value}
                    onChange={(e) =>
                      setProjectForm({ ...projectForm, project_value: e.target.value })
                    }
                    placeholder="500000000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Alamat Lokasi Proyek
                  </label>
                  <input
                    type="text"
                    value={projectForm.address}
                    onChange={(e) => setProjectForm({ ...projectForm, address: e.target.value })}
                    placeholder="Jl. Merdeka No. 12, Jakarta Selatan"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={projectForm.start_date}
                    onChange={(e) =>
                      setProjectForm({ ...projectForm, start_date: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deadline Proyek
                  </label>
                  <input
                    type="date"
                    value={projectForm.deadline}
                    onChange={(e) => setProjectForm({ ...projectForm, deadline: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Timeline
                  </label>
                  <select
                    value={projectForm.status}
                    onChange={(e) =>
                      setProjectForm({
                        ...projectForm,
                        status: e.target.value as ProjectStatus,
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  >
                    {Object.values(ProjectStatus).map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Progress Pekerjaan ({projectForm.progress}%)
                  </label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={projectForm.progress}
                    onChange={(e) => setProjectForm({ ...projectForm, progress: e.target.value })}
                    className="w-full mt-2 accent-blue-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Catatan Timeline / Jadwal
                  </label>
                  <textarea
                    rows={2}
                    value={projectForm.description}
                    onChange={(e) =>
                      setProjectForm({ ...projectForm, description: e.target.value })
                    }
                    placeholder="Tahap 1 Pondasi, Tahap 2 Struktur Atas..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowProjectModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingProject}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingProject ? 'Menyimpan...' : 'Simpan Proyek'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CATAT PEMBAYARAN TUKANG */}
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
                  Tahap Pembayaran
                </label>
                <select
                  value={paymentTxForm.stage}
                  onChange={(e) => setPaymentTxForm({ ...paymentTxForm, stage: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                >
                  <option value="DP">DP (Uang Muka)</option>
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
                  placeholder="Contoh: Transfer BCA tahap struktur"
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
