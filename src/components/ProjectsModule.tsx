import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Boxes,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  ExternalLink,
  GripVertical,
  LayoutList,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah, todayISODate } from '../lib/format';
import {
  computeRabItemReferenceBreakdown,
  computeRabMaterialsTotal,
  computeRabServiceTotal,
  computeWeightedRabProgress,
  getProjectScheduleSummary,
  parseProjectTimelineData,
  parseRabTimelineMeta,
  RabTimelineMeta,
  serializeProjectTimelineData,
  serializeRabTimelineMeta,
} from '../lib/timeline';
import {
  cleanCatalogLabel,
  DEFAULT_MATERIAL_CATEGORIES,
  DEFAULT_RAB_WORK_CATEGORIES,
  dedupeCatalogStrings,
  loadCustomMaterialCategories,
  loadCustomRabCategories,
  normalizeCatalogKey,
  saveCustomMaterialCategory,
  saveCustomRabCategory,
} from '../lib/catalog';
import {
  deleteProjectRecord,
  deleteRabItemRecord,
  ensureProductionMaterialsSynced,
  fetchProjectDetailRecords,
  recordMaterialUsageTransaction,
  saveProjectRecord,
  saveRabItemRecord,
} from '../lib/db';
import { extractErrorMessage } from '../lib/supabase';
import {
  AppModule,
  MaterialUsage,
  ProductionMaterial,
  Project,
  ProjectMilestone,
  ProjectMilestoneStatus,
  ProjectRabItem,
  ProjectStatus,
  RabProductionMaterial,
  WarehouseStock,
  WorkerPayment,
} from '../types/database';
import { ProjectTimelineCalendar } from './ProjectTimelineCalendar';
import { ProjectWorkersTab } from './ProjectWorkersTab';
import { RabMaterialsModal } from './RabMaterialsModal';
import { SearchableCombobox } from './SearchableCombobox';
import { useToast } from './Toast';

interface ProjectsModuleProps {
  projects: Project[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  productionMaterials: ProductionMaterial[];
  selectedProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onReloadAll: () => Promise<void>;
  onNavigate: (mod: AppModule) => void;
  userId: string;
}

type ProjectSubTab = 'timeline' | 'rab' | 'workers' | 'usage' | 'profit';

const DEFAULT_PROJECT_TAB_ORDER: ProjectSubTab[] = [
  'timeline',
  'rab',
  'workers',
  'usage',
  'profit',
];
const PROJECT_TAB_ORDER_STORAGE_KEY = 'konstruktrack_project_tab_order_v1';

function loadSavedTabOrder(): ProjectSubTab[] {
  if (typeof window === 'undefined') return DEFAULT_PROJECT_TAB_ORDER;
  try {
    const raw = window.localStorage.getItem(PROJECT_TAB_ORDER_STORAGE_KEY);
    if (!raw) return DEFAULT_PROJECT_TAB_ORDER;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PROJECT_TAB_ORDER;
    const valid = parsed.filter((id): id is ProjectSubTab =>
      DEFAULT_PROJECT_TAB_ORDER.includes(id)
    );
    const missing = DEFAULT_PROJECT_TAB_ORDER.filter((id) => !valid.includes(id));
    return [...valid, ...missing];
  } catch {
    return DEFAULT_PROJECT_TAB_ORDER;
  }
}

export function ProjectsModule({
  projects,
  warehouseStock,
  materialUsage,
  productionMaterials,
  selectedProjectId,
  onSelectProject,
  onReloadAll,
  onNavigate,
  userId,
}: ProjectsModuleProps) {
  const { showToast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('Semua');

  // Project Modal State
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [projectModalError, setProjectModalError] = useState<string | null>(null);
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

  // Detail State & Draggable Tab Order
  const [tabOrder, setTabOrder] = useState<ProjectSubTab[]>(() => loadSavedTabOrder());
  const [draggedTabId, setDraggedTabId] = useState<ProjectSubTab | null>(null);
  const [activeTab, setActiveTab] = useState<ProjectSubTab>('rab');
  const [rabItems, setRabItems] = useState<ProjectRabItem[]>([]);
  const [workerPayments, setWorkerPayments] = useState<WorkerPayment[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // RAB Form State + Production Materials Builder
  const [showRabForm, setShowRabForm] = useState(false);
  const [editingRab, setEditingRab] = useState<ProjectRabItem | null>(null);
  const [savingRab, setSavingRab] = useState(false);
  const [rabForm, setRabForm] = useState({
    category: 'Pekerjaan Struktur',
    item_name: '',
    volume: '1',
    unit: 'm2',
    unit_price: '',
    service_unit_price: '',
    service_unit: '',
    service_volume: '',
    start_date: '',
    target_date: '',
    notes: '',
  });
  const [rabMaterialsDraft, setRabMaterialsDraft] = useState<RabProductionMaterial[]>([]);
  const [rabMatSelectedDbId, setRabMatSelectedDbId] = useState('');
  const [rabMatName, setRabMatName] = useState('');
  const [rabMatCategory, setRabMatCategory] = useState('Material Bangunan');
  const [rabMatQty, setRabMatQty] = useState('1');
  const [rabMatUnit, setRabMatUnit] = useState('pcs');
  const [rabMatPrice, setRabMatPrice] = useState('');
  const [addingRabMatToDb, setAddingRabMatToDb] = useState(false);
  const [customRabCategories, setCustomRabCategories] = useState<string[]>(() =>
    loadCustomRabCategories()
  );
  const [customMaterialCategories, setCustomMaterialCategories] = useState<string[]>(() =>
    loadCustomMaterialCategories()
  );
  const [managingMaterialsRabItem, setManagingMaterialsRabItem] = useState<ProjectRabItem | null>(
    null
  );
  const [rabProgressDrafts, setRabProgressDrafts] = useState<Record<string, number>>({});
  const [savingRabTimelineId, setSavingRabTimelineId] = useState<string | null>(null);

  // Project Material Usage Form State
  const [usageStockId, setUsageStockId] = useState('');
  const [usageQty, setUsageQty] = useState('');
  const [usageDate, setUsageDate] = useState(todayISODate());
  const [usageTakenBy, setUsageTakenBy] = useState('');
  const [usageNotes, setUsageNotes] = useState('');
  const [savingUsage, setSavingUsage] = useState(false);

  // Timeline & Progress Tab State
  const [timelineViewMode, setTimelineViewMode] = useState<'list' | 'calendar'>('list');
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [timelineForm, setTimelineForm] = useState({
    start_date: '',
    deadline: '',
    status: ProjectStatus.BERJALAN,
    progress: '0',
    notes: '',
  });
  const [savingTimeline, setSavingTimeline] = useState(false);
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [editingMilestone, setEditingMilestone] = useState<ProjectMilestone | null>(null);
  const [savingMilestone, setSavingMilestone] = useState(false);
  const [milestoneForm, setMilestoneForm] = useState({
    title: '',
    start_date: todayISODate(),
    target_date: '',
    status: ProjectMilestoneStatus.BELUM_MULAI,
    notes: '',
  });

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || null,
    [projects, selectedProjectId]
  );

  const selectedTimelineData = useMemo(
    () => parseProjectTimelineData(selectedProject?.description),
    [selectedProject?.description]
  );

  const selectedSchedule = useMemo(
    () => (selectedProject ? getProjectScheduleSummary(selectedProject) : null),
    [selectedProject]
  );

  const rabProgressSummary = useMemo(
    () => computeWeightedRabProgress(rabItems),
    [rabItems]
  );

  const allRabCategories = useMemo(
    () =>
      dedupeCatalogStrings([
        ...DEFAULT_RAB_WORK_CATEGORIES,
        ...customRabCategories,
        ...rabItems.map((r) => r.category),
      ]),
    [customRabCategories, rabItems]
  );

  const rabCategoryOptions = useMemo(
    () => allRabCategories.map((cat) => ({ id: cat, label: cat })),
    [allRabCategories]
  );

  const productionMaterialOptions = useMemo(
    () =>
      productionMaterials.map((m) => ({
        id: m.id,
        label: m.name,
        sublabel: `${m.category} · ${formatRupiah(m.unit_price)}/${m.unit}`,
        badge: m.unit,
      })),
    [productionMaterials]
  );

  const warehouseStockOptions = useMemo(
    () =>
      warehouseStock.map((s) => ({
        id: s.id,
        label: s.item_name,
        sublabel: `Tersedia: ${formatNumber(s.quantity)} ${s.unit} · ${formatRupiah(s.unit_price)}/${s.unit}`,
        badge: `${formatNumber(s.quantity)} ${s.unit}`,
      })),
    [warehouseStock]
  );

  const allMaterialCategories = useMemo(
    () =>
      dedupeCatalogStrings([
        ...DEFAULT_MATERIAL_CATEGORIES,
        ...customMaterialCategories,
        ...productionMaterials.map((m) => m.category),
        ...warehouseStock.map((w) => w.category),
      ]),
    [customMaterialCategories, productionMaterials, warehouseStock]
  );

  const materialCategoryOptions = useMemo(
    () => allMaterialCategories.map((cat) => ({ id: cat, label: cat })),
    [allMaterialCategories]
  );

  const handleAddCustomMaterialCategory = (rawName: string): string | null => {
    const res = saveCustomMaterialCategory(rawName, allMaterialCategories);
    if (!res) {
      showToast('error', 'Nama Kategori Kosong', 'Masukkan nama kategori bahan terlebih dahulu.');
      return null;
    }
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

  const handleAddCustomRabCategory = (rawName: string): string | null => {
    const res = saveCustomRabCategory(rawName, allRabCategories);
    if (!res) {
      showToast('error', 'Nama Kategori Kosong', 'Masukkan nama kategori pekerjaan terlebih dahulu.');
      return null;
    }
    if (!res.created) {
      showToast(
        'info',
        'Kategori Sudah Tersedia',
        `Kategori "${res.label}" sudah ada sehingga langsung dipilih.`
      );
      return res.label;
    }
    setCustomRabCategories(loadCustomRabCategories());
    showToast('success', 'Kategori Ditambahkan', `Kategori "${res.label}" siap digunakan.`);
    return res.label;
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(PROJECT_TAB_ORDER_STORAGE_KEY, JSON.stringify(tabOrder));
    } catch {
      // Ignore storage quota errors
    }
  }, [tabOrder]);

  const reorderProjectTabs = (sourceId: ProjectSubTab, targetId: ProjectSubTab) => {
    if (sourceId === targetId) return;
    setTabOrder((prev) => {
      const fromIdx = prev.indexOf(sourceId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const resetTabOrder = () => {
    setTabOrder(DEFAULT_PROJECT_TAB_ORDER);
  };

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
    setLoadingDetail(true);
    try {
      const detail = await fetchProjectDetailRecords(projectId);
      setRabItems(detail.rabItems);
      setWorkerPayments(detail.workerPayments);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memuat detail proyek.');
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

  useEffect(() => {
    if (selectedProject) {
      const parsed = parseProjectTimelineData(selectedProject.description);
      setTimelineForm({
        start_date: selectedProject.start_date || '',
        deadline: selectedProject.deadline || '',
        status: selectedProject.status,
        progress: String(selectedProject.progress),
        notes: parsed.notes,
      });
    }
  }, [selectedProject]);

  const openNewProjectModal = () => {
    setEditingProject(null);
    setProjectModalError(null);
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
    setProjectModalError(null);
    const parsed = parseProjectTimelineData(p.description);
    setProjectForm({
      name: p.name,
      client_name: p.client_name,
      address: p.address,
      project_value: String(p.project_value),
      start_date: p.start_date || '',
      deadline: p.deadline || '',
      status: p.status,
      progress: String(p.progress),
      description: parsed.notes,
    });
    setShowProjectModal(true);
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();

    const valueNum = parseFloat(projectForm.project_value || '0');
    const progressNum = Math.min(100, Math.max(0, parseInt(projectForm.progress || '0', 10)));

    if (Number.isNaN(valueNum) || valueNum < 0) {
      showToast('error', 'Nilai Tidak Valid', 'Nilai proyek harus berupa angka positif.');
      return;
    }

    setSavingProject(true);
    setProjectModalError(null);
    try {
      const existingMilestones = editingProject
        ? parseProjectTimelineData(editingProject.description).milestones
        : [];
      const payload = {
        name: projectForm.name.trim(),
        client_name: projectForm.client_name.trim(),
        address: projectForm.address.trim(),
        project_value: valueNum,
        start_date: projectForm.start_date || null,
        deadline: projectForm.deadline || null,
        status: projectForm.status,
        progress: progressNum,
        description: serializeProjectTimelineData(projectForm.description, existingMilestones),
      };

      await saveProjectRecord(editingProject?.id || null, payload, userId);
      showToast(
        'success',
        editingProject ? 'Proyek Diperbarui' : 'Proyek Ditambahkan',
        `Data "${payload.name}" berhasil disimpan.`
      );
      setShowProjectModal(false);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan data proyek.');
      setProjectModalError(msg);
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingProject(false);
    }
  };

  // Timeline & Progress Handlers
  const persistProjectTimeline = async (
    project: Project,
    overrides: Partial<{
      start_date: string | null;
      deadline: string | null;
      status: ProjectStatus;
      progress: number;
      description: string;
    }>
  ) => {
    await saveProjectRecord(
      project.id,
      {
        name: project.name,
        client_name: project.client_name,
        address: project.address,
        project_value: Number(project.project_value),
        start_date: overrides.start_date !== undefined ? overrides.start_date : project.start_date,
        deadline: overrides.deadline !== undefined ? overrides.deadline : project.deadline,
        status: overrides.status !== undefined ? overrides.status : project.status,
        progress: overrides.progress !== undefined ? overrides.progress : project.progress,
        description:
          overrides.description !== undefined ? overrides.description : project.description,
      },
      userId
    );
  };

  const handleSaveTimelineProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;

    const progressNum = Math.min(
      100,
      Math.max(0, parseInt(timelineForm.progress || '0', 10) || 0)
    );

    setSavingTimeline(true);
    try {
      const nextDescription = serializeProjectTimelineData(
        timelineForm.notes,
        selectedTimelineData.milestones
      );
      await persistProjectTimeline(selectedProject, {
        start_date: timelineForm.start_date || null,
        deadline: timelineForm.deadline || null,
        status: timelineForm.status,
        progress: progressNum,
        description: nextDescription,
      });
      showToast(
        'success',
        'Timeline & Progress Diperbarui',
        `${selectedProject.name} — Progress ${progressNum}% (${timelineForm.status}).`
      );
      setShowScheduleModal(false);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memperbarui timeline dan progress proyek.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingTimeline(false);
    }
  };

  const openNewMilestone = () => {
    setEditingMilestone(null);
    setMilestoneForm({
      title: '',
      start_date: selectedProject?.start_date || todayISODate(),
      target_date: selectedProject?.deadline || '',
      status: ProjectMilestoneStatus.BELUM_MULAI,
      notes: '',
    });
    setShowMilestoneForm(true);
  };

  const openEditMilestone = (m: ProjectMilestone) => {
    setEditingMilestone(m);
    setMilestoneForm({
      title: m.title,
      start_date: m.start_date,
      target_date: m.target_date,
      status: m.status,
      notes: m.notes,
    });
    setShowMilestoneForm(true);
  };

  const handleSaveMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    if (!milestoneForm.title.trim()) {
      showToast('error', 'Nama Tahapan Kosong', 'Masukkan nama tahapan timeline proyek.');
      return;
    }

    const updatedMilestones: ProjectMilestone[] = editingMilestone
      ? selectedTimelineData.milestones.map((m) =>
          m.id === editingMilestone.id
            ? {
                ...m,
                title: milestoneForm.title.trim(),
                start_date: milestoneForm.start_date,
                target_date: milestoneForm.target_date,
                status: milestoneForm.status,
                notes: milestoneForm.notes.trim(),
              }
            : m
        )
      : [
          ...selectedTimelineData.milestones,
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: milestoneForm.title.trim(),
            start_date: milestoneForm.start_date,
            target_date: milestoneForm.target_date,
            status: milestoneForm.status,
            notes: milestoneForm.notes.trim(),
          },
        ];

    setSavingMilestone(true);
    try {
      const nextDescription = serializeProjectTimelineData(
        selectedTimelineData.notes,
        updatedMilestones
      );
      await persistProjectTimeline(selectedProject, { description: nextDescription });
      showToast(
        'success',
        editingMilestone ? 'Tahapan Diperbarui' : 'Tahapan Ditambahkan',
        milestoneForm.title.trim()
      );
      setShowMilestoneForm(false);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan tahapan timeline.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleChangeMilestoneStatus = async (
    milestone: ProjectMilestone,
    nextStatus: ProjectMilestoneStatus
  ) => {
    if (!selectedProject) return;
    const updatedMilestones = selectedTimelineData.milestones.map((m) =>
      m.id === milestone.id ? { ...m, status: nextStatus } : m
    );
    try {
      const nextDescription = serializeProjectTimelineData(
        selectedTimelineData.notes,
        updatedMilestones
      );
      await persistProjectTimeline(selectedProject, { description: nextDescription });
      showToast('success', 'Status Tahapan Diperbarui', `${milestone.title} → ${nextStatus}`);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal mengubah status tahapan.');
      showToast('error', 'Gagal Memperbarui', msg);
    }
  };

  const handleDeleteMilestone = async (milestone: ProjectMilestone) => {
    if (!selectedProject) return;
    const updatedMilestones = selectedTimelineData.milestones.filter(
      (m) => m.id !== milestone.id
    );
    try {
      const nextDescription = serializeProjectTimelineData(
        selectedTimelineData.notes,
        updatedMilestones
      );
      await persistProjectTimeline(selectedProject, { description: nextDescription });
      showToast('success', 'Tahapan Dihapus', milestone.title);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus tahapan.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  const handleSyncProgressFromMilestones = async () => {
    if (!selectedProject || selectedTimelineData.milestones.length === 0) return;
    const total = selectedTimelineData.milestones.length;
    const done = selectedTimelineData.milestones.filter(
      (m) => m.status === ProjectMilestoneStatus.SELESAI
    ).length;
    const computedPct = Math.round((done / total) * 100);
    setSavingTimeline(true);
    try {
      await persistProjectTimeline(selectedProject, {
        progress: computedPct,
        status:
          computedPct === 100
            ? ProjectStatus.SELESAI
            : selectedProject.status === ProjectStatus.PERENCANAAN && computedPct > 0
              ? ProjectStatus.BERJALAN
              : selectedProject.status,
      });
      showToast(
        'success',
        'Progress Disinkronkan',
        `${done} dari ${total} tahapan selesai (${computedPct}%).`
      );
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyinkronkan progress proyek.');
      showToast('error', 'Gagal Sinkronisasi', msg);
    } finally {
      setSavingTimeline(false);
    }
  };

  const handleDeleteProject = async (p: Project) => {
    setSavingProject(true);
    try {
      await deleteProjectRecord(p.id);
      showToast('success', 'Proyek Dihapus', `Proyek "${p.name}" telah dihapus.`);
      if (selectedProjectId === p.id) onSelectProject(null);
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus proyek.');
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
      unit: 'm2',
      unit_price: '',
      service_unit_price: '',
      service_unit: '',
      service_volume: '',
      start_date: selectedProject?.start_date || todayISODate(),
      target_date: selectedProject?.deadline || '',
      notes: '',
    });
    setRabMaterialsDraft([]);
    setRabMatSelectedDbId('');
    setRabMatName('');
    setRabMatCategory('Material Bangunan');
    setRabMatQty('1');
    setRabMatUnit('pcs');
    setRabMatPrice('');
    setShowRabForm(true);
  };

  const openEditRab = (item: ProjectRabItem) => {
    const parsed = parseRabTimelineMeta(item.notes);
    setEditingRab(item);
    setRabForm({
      category: item.category,
      item_name: item.item_name,
      volume: String(item.volume),
      unit: item.unit,
      unit_price: String(item.unit_price),
      service_unit_price:
        parsed.meta.service_unit_price > 0 ? String(parsed.meta.service_unit_price) : '',
      service_unit: parsed.meta.service_unit || '',
      service_volume:
        parsed.meta.service_volume !== undefined && parsed.meta.service_volume > 0
          ? String(parsed.meta.service_volume)
          : '',
      start_date: parsed.meta.start_date,
      target_date: parsed.meta.target_date,
      notes: parsed.cleanNotes,
    });
    setRabMaterialsDraft(parsed.meta.materials || []);
    setRabMatSelectedDbId('');
    setRabMatName('');
    setRabMatCategory('Material Bangunan');
    setRabMatQty('1');
    setRabMatUnit('pcs');
    setRabMatPrice('');
    setShowRabForm(true);
  };

  const handleSelectDbMaterialInRabForm = (matId: string) => {
    setRabMatSelectedDbId(matId);
    const found = productionMaterials.find((m) => m.id === matId);
    if (found) {
      setRabMatName(found.name);
      setRabMatCategory(found.category || 'Material Bangunan');
      setRabMatUnit(found.unit || 'pcs');
      setRabMatPrice(String(found.unit_price));
    }
  };

  const handleAddDraftMaterialInRabForm = async () => {
    const cleanName = cleanCatalogLabel(rabMatName);
    const cleanCategory = cleanCatalogLabel(rabMatCategory) || 'Material Bangunan';
    const qty = parseFloat(rabMatQty || '0');
    const price = parseFloat(rabMatPrice || '0');
    const cleanUnit = cleanCatalogLabel(rabMatUnit) || 'pcs';
    if (!cleanName) {
      showToast('error', 'Nama Bahan Kosong', 'Pilih bahan dari Bahan Produksi atau ketik nama bahan baru.');
      return;
    }
    if (Number.isNaN(qty) || qty <= 0) {
      showToast('error', 'Jumlah Tidak Valid', 'Jumlah kebutuhan bahan harus lebih dari 0.');
      return;
    }
    if (Number.isNaN(price) || price < 0) {
      showToast('error', 'Harga Tidak Valid', 'Harga satuan bahan harus berupa angka positif.');
      return;
    }

    const existingInItem = rabMaterialsDraft.find(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName)
    );
    if (existingInItem) {
      showToast(
        'warning',
        'Bahan Sudah Ada di Item Ini',
        `"${existingInItem.name}" sudah ada pada daftar bahan item ini agar tidak double.`
      );
      return;
    }

    let resolvedMaterialId = rabMatSelectedDbId || null;
    const matchedMaster = productionMaterials.find(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName)
    );

    if (matchedMaster) {
      resolvedMaterialId = matchedMaster.id;
    } else {
      setAddingRabMatToDb(true);
      try {
        const synced = await ensureProductionMaterialsSynced(
          [
            {
              name: cleanName,
              category: cleanCategory,
              unit: cleanUnit,
              unit_price: price,
              notes: `Ditambahkan otomatis dari Item RAB (${rabForm.item_name.trim() || 'Item Baru'})`,
            },
          ],
          userId
        );
        if (synced[0]) resolvedMaterialId = synced[0].id;
        await onReloadAll();
      } catch (err) {
        const msg = extractErrorMessage(err, 'Gagal menambahkan bahan ke Bahan Produksi.');
        showToast('warning', 'Bahan Masuk ke RAB Saja', msg);
      } finally {
        setAddingRabMatToDb(false);
      }
    }

    setRabMaterialsDraft((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        material_id: resolvedMaterialId,
        name: matchedMaster ? matchedMaster.name : cleanName,
        category: matchedMaster ? matchedMaster.category : cleanCategory,
        unit: cleanUnit,
        quantity: qty,
        unit_price: price,
      },
    ]);
    setRabMatSelectedDbId('');
    setRabMatName('');
    setRabMatCategory('Material Bangunan');
    setRabMatQty('1');
    setRabMatUnit('pcs');
    setRabMatPrice('');
  };

  const handleSaveRab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;

    const vol = parseFloat(rabForm.volume);
    const price = parseFloat(rabForm.unit_price || '0');
    const servicePrice = Math.max(0, parseFloat(rabForm.service_unit_price || '0') || 0);
    const cleanUnit = rabForm.unit.trim() || 'unit';
    const rawServiceUnit = rabForm.service_unit.trim();
    const cleanServiceUnit = rawServiceUnit && rawServiceUnit !== cleanUnit ? rawServiceUnit : '';
    const parsedServiceVol = parseFloat(rabForm.service_volume || '0');
    const cleanServiceVolume =
      !Number.isNaN(parsedServiceVol) && parsedServiceVol > 0 && parsedServiceVol !== vol
        ? parsedServiceVol
        : undefined;

    if (Number.isNaN(vol) || vol <= 0) {
      showToast('error', 'Volume Tidak Valid', 'Volume pekerjaan harus lebih dari 0.');
      return;
    }

    setSavingRab(true);
    try {
      if (rabMaterialsDraft.length > 0) {
        try {
          await ensureProductionMaterialsSynced(
            rabMaterialsDraft.map((m) => ({
              name: m.name,
              category: m.category || 'Material Bangunan',
              unit: m.unit,
              unit_price: m.unit_price,
              notes: `Ditambahkan otomatis dari Item RAB (${rabForm.item_name.trim() || 'RAB'})`,
            })),
            userId
          );
        } catch {
          // Do not block saving RAB item if master sync encounters transient error
        }
      }

      const existingMeta = editingRab
        ? parseRabTimelineMeta(editingRab.notes).meta
        : {
            start_date: '',
            target_date: '',
            progress: 0,
            status: ProjectMilestoneStatus.BELUM_MULAI,
            materials: [],
            service_unit_price: 0,
            service_unit: '',
            service_volume: undefined,
          };

      const serializedNotes = serializeRabTimelineMeta(rabForm.notes, {
        ...existingMeta,
        start_date: rabForm.start_date,
        target_date: rabForm.target_date,
        materials: rabMaterialsDraft,
        service_unit_price: servicePrice,
        service_unit: cleanServiceUnit,
        service_volume: cleanServiceVolume,
      });

      const payload = {
        project_id: selectedProject.id,
        category: cleanCatalogLabel(rabForm.category) || 'Umum',
        item_name: rabForm.item_name.trim(),
        volume: vol,
        unit: cleanUnit,
        unit_price: Number.isNaN(price) ? 0 : price,
        notes: serializedNotes,
      };

      await saveRabItemRecord(editingRab?.id || null, payload);
      showToast(
        'success',
        editingRab ? 'Item RAB Diperbarui' : 'Item RAB Ditambahkan',
        payload.item_name
      );
      setShowRabForm(false);
      await Promise.all([loadProjectDetail(selectedProject.id), onReloadAll()]);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan item RAB.');
      showToast('error', 'Gagal Menyimpan RAB', msg);
    } finally {
      setSavingRab(false);
    }
  };

  const handleSaveRabMaterialsFromModal = async (
    rabItem: ProjectRabItem,
    materials: RabProductionMaterial[],
    serviceUnitPrice: number,
    serviceUnit: string,
    serviceVolume: number | undefined,
    syncUnitPrice?: number
  ) => {
    if (!selectedProject) return;
    const { cleanNotes, meta } = parseRabTimelineMeta(rabItem.notes);
    const nextNotes = serializeRabTimelineMeta(cleanNotes, {
      ...meta,
      materials,
      service_unit_price: Math.max(0, serviceUnitPrice),
      service_unit: serviceUnit.trim(),
      service_volume: serviceVolume,
    });
    const nextUnitPrice =
      syncUnitPrice !== undefined ? syncUnitPrice : Number(rabItem.unit_price);

    try {
      await saveRabItemRecord(rabItem.id, {
        project_id: rabItem.project_id,
        category: rabItem.category,
        item_name: rabItem.item_name,
        volume: Number(rabItem.volume),
        unit: rabItem.unit,
        unit_price: nextUnitPrice,
        notes: nextNotes,
      });
      const shownServiceUnit = serviceUnit.trim() || rabItem.unit || 'unit';
      showToast(
        'success',
        'Acuan Bahan & Jasa Disimpan',
        syncUnitPrice !== undefined
          ? `${rabItem.item_name} diperbarui beserta harga satuan RAB.`
          : `${materials.length} bahan & jasa ${formatRupiah(serviceUnitPrice)}/${shownServiceUnit} tersimpan.`
      );
      await Promise.all([loadProjectDetail(selectedProject.id), onReloadAll()]);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menyimpan acuan bahan & jasa item.');
      showToast('error', 'Gagal Menyimpan', msg);
      throw err;
    }
  };

  const handleDeleteRab = async (id: string) => {
    if (!selectedProject) return;
    try {
      await deleteRabItemRecord(id);
      const remainingItems = rabItems.filter((r) => r.id !== id);
      setRabItems(remainingItems);
      if (remainingItems.length > 0) {
        const nextSummary = computeWeightedRabProgress(remainingItems);
        await persistProjectTimeline(selectedProject, { progress: nextSummary.weightedPct });
      }
      showToast('success', 'Item RAB Dihapus');
      await Promise.all([loadProjectDetail(selectedProject.id), onReloadAll()]);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal menghapus item RAB.');
      showToast('error', 'Gagal Menghapus', msg);
    }
  };

  const handleUpdateRabTimeline = async (
    item: ProjectRabItem,
    patch: Partial<RabTimelineMeta>,
    syncProjectProgress = true
  ) => {
    if (!selectedProject) return;
    const { cleanNotes, meta } = parseRabTimelineMeta(item.notes);

    let nextProgress = patch.progress !== undefined ? patch.progress : meta.progress;
    let nextStatus = patch.status !== undefined ? patch.status : meta.status;

    if (patch.status === ProjectMilestoneStatus.SELESAI && patch.progress === undefined) {
      nextProgress = 100;
    } else if (
      patch.status === ProjectMilestoneStatus.BELUM_MULAI &&
      patch.progress === undefined
    ) {
      nextProgress = 0;
    } else if (patch.progress !== undefined && patch.status === undefined) {
      if (nextProgress >= 100) nextStatus = ProjectMilestoneStatus.SELESAI;
      else if (nextProgress <= 0) nextStatus = ProjectMilestoneStatus.BELUM_MULAI;
      else nextStatus = ProjectMilestoneStatus.BERJALAN;
    }

    const nextMeta: RabTimelineMeta = {
      start_date: patch.start_date !== undefined ? patch.start_date : meta.start_date,
      target_date: patch.target_date !== undefined ? patch.target_date : meta.target_date,
      progress: Math.min(100, Math.max(0, Math.round(nextProgress))),
      status: nextStatus,
      materials: patch.materials !== undefined ? patch.materials : meta.materials,
      service_unit_price:
        patch.service_unit_price !== undefined ? patch.service_unit_price : meta.service_unit_price,
      service_unit:
        patch.service_unit !== undefined ? patch.service_unit : meta.service_unit,
      service_volume:
        patch.service_volume !== undefined ? patch.service_volume : meta.service_volume,
    };

    const nextNotes = serializeRabTimelineMeta(cleanNotes, nextMeta);
    const optimisticRabItems = rabItems.map((r) =>
      r.id === item.id ? { ...r, notes: nextNotes } : r
    );
    setRabItems(optimisticRabItems);
    setSavingRabTimelineId(item.id);

    try {
      await saveRabItemRecord(item.id, {
        project_id: item.project_id,
        category: item.category,
        item_name: item.item_name,
        volume: Number(item.volume),
        unit: item.unit,
        unit_price: Number(item.unit_price),
        notes: nextNotes,
      });

      if (syncProjectProgress) {
        const nextSummary = computeWeightedRabProgress(optimisticRabItems);
        const nextProjectStatus =
          nextSummary.weightedPct >= 100
            ? ProjectStatus.SELESAI
            : selectedProject.status === ProjectStatus.PERENCANAAN && nextSummary.weightedPct > 0
              ? ProjectStatus.BERJALAN
              : selectedProject.status === ProjectStatus.SELESAI && nextSummary.weightedPct < 100
                ? ProjectStatus.BERJALAN
                : selectedProject.status;

        await persistProjectTimeline(selectedProject, {
          progress: nextSummary.weightedPct,
          status: nextProjectStatus,
        });
        await onReloadAll();
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memperbarui timeline item RAB.');
      showToast('error', 'Gagal Menyimpan', msg);
      await loadProjectDetail(selectedProject.id);
    } finally {
      setSavingRabTimelineId(null);
    }
  };

  const handleApplyWeightedRabProgress = async () => {
    if (!selectedProject || !rabProgressSummary.hasItems) return;
    setSavingTimeline(true);
    try {
      const nextStatus =
        rabProgressSummary.weightedPct >= 100
          ? ProjectStatus.SELESAI
          : selectedProject.status === ProjectStatus.PERENCANAAN &&
              rabProgressSummary.weightedPct > 0
            ? ProjectStatus.BERJALAN
            : selectedProject.status;

      await persistProjectTimeline(selectedProject, {
        progress: rabProgressSummary.weightedPct,
        status: nextStatus,
      });
      showToast(
        'success',
        'Progress Proyek Diperbarui',
        `Progress proyek dihitung terbobot dari Item & RAB menjadi ${rabProgressSummary.weightedPct}%.`
      );
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memperbarui progress dari RAB.');
      showToast('error', 'Gagal Menyimpan', msg);
    } finally {
      setSavingTimeline(false);
    }
  };

  // Material Usage Handlers (inside Project)
  const selectedUsageStock = useMemo(
    () => warehouseStock.find((s) => s.id === usageStockId) || null,
    [warehouseStock, usageStockId]
  );
  const usageQtyNum = parseFloat(usageQty || '0');
  const usageExceedsStock =
    selectedUsageStock !== null &&
    !Number.isNaN(usageQtyNum) &&
    usageQtyNum > Number(selectedUsageStock.quantity);
  const usageEstimatedCost =
    selectedUsageStock !== null && !Number.isNaN(usageQtyNum) && usageQtyNum > 0
      ? usageQtyNum * Number(selectedUsageStock.unit_price)
      : 0;

  const handleSubmitProjectUsage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    if (!selectedUsageStock) {
      showToast('error', 'Material Belum Dipilih', 'Pilih material dari stok gudang.');
      return;
    }
    if (Number.isNaN(usageQtyNum) || usageQtyNum <= 0) {
      showToast('error', 'Jumlah Tidak Valid', 'Jumlah pengambilan harus lebih dari 0.');
      return;
    }
    if (usageQtyNum > Number(selectedUsageStock.quantity)) {
      showToast(
        'error',
        'Stok Tidak Mencukupi',
        `Stok tersedia hanya ${formatNumber(selectedUsageStock.quantity)} ${selectedUsageStock.unit}.`
      );
      return;
    }

    setSavingUsage(true);
    try {
      await recordMaterialUsageTransaction({
        projectId: selectedProject.id,
        stock: selectedUsageStock,
        quantity: usageQtyNum,
        usageDate: usageDate || todayISODate(),
        takenBy: usageTakenBy,
        notes: usageNotes,
        userId,
      });
      showToast(
        'success',
        'Penggunaan Bahan Dicatat',
        `${formatNumber(usageQtyNum)} ${selectedUsageStock.unit} ${selectedUsageStock.item_name} diambil dari Gudang dan masuk ke realisasi biaya proyek.`
      );
      setUsageStockId('');
      setUsageQty('');
      setUsageTakenBy('');
      setUsageNotes('');
      await onReloadAll();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal mencatat penggunaan bahan.');
      showToast('error', 'Gagal Memproses', msg);
    } finally {
      setSavingUsage(false);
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

  const rabReferenceTotals = useMemo(() => {
    let materialsEstimate = 0;
    let serviceEstimate = 0;
    for (const item of rabItems) {
      const b = computeRabItemReferenceBreakdown(item);
      materialsEstimate += b.materialsTotal;
      serviceEstimate += b.serviceTotal;
    }
    const totalModalEstimate = materialsEstimate + serviceEstimate;
    return {
      materialsEstimate,
      serviceEstimate,
      totalModalEstimate,
      rabMarginProfit: totalRab - totalModalEstimate,
    };
  }, [rabItems, totalRab]);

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
  const rabProjectedProfitVsContract = projectValue - rabReferenceTotals.totalModalEstimate;

  return (
    <div className="space-y-6">
      {/* LIST VIEW */}
      {!selectedProject ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-xl font-bold text-slate-900">Daftar Proyek &amp; Kontrak</h2>
              <p className="text-sm text-slate-500 mt-0.5">
                Kelola data proyek, item RAB beserta bahan produksi, jasa tukang, serta laporan laba rugi.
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
                    {filteredProjects.map((p) => {
                      const schedule = getProjectScheduleSummary(p);
                      const parsed = parseProjectTimelineData(p.description);
                      const doneMilestones = parsed.milestones.filter(
                        (m) => m.status === ProjectMilestoneStatus.SELESAI
                      ).length;
                      const pct = Math.min(100, Math.max(0, p.progress));

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-4">
                            <button
                              type="button"
                              onClick={() => onSelectProject(p.id)}
                              className="text-left font-semibold text-blue-700 hover:text-blue-900 hover:underline cursor-pointer"
                            >
                              {p.name}
                            </button>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {p.address || 'Alamat belum diisi'}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-slate-700">{p.client_name}</td>
                          <td className="py-3.5 px-4 text-xs">
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-medium ${
                                  p.status === ProjectStatus.SELESAI
                                    ? 'text-emerald-700'
                                    : p.status === ProjectStatus.TERTUNDA
                                      ? 'text-amber-700'
                                      : 'text-blue-700'
                                }`}
                              >
                                {p.status}
                              </span>
                              <span className="text-slate-300">·</span>
                              <span
                                className={`font-medium tabular-nums ${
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
                              </span>
                            </div>
                            <p className="text-slate-500 mt-0.5 tabular-nums">
                              {formatDateID(p.start_date)} – {formatDateID(p.deadline)}
                              {parsed.milestones.length > 0 && (
                                <span className="ml-2 text-slate-600">
                                  ({doneMilestones}/{parsed.milestones.length} tahap)
                                </span>
                              )}
                            </p>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                            {formatRupiah(p.project_value)}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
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
                      );
                    })}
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
                  <span>
                    Klien: <strong className="text-slate-700">{selectedProject.client_name}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedProject.address || 'Alamat belum diisi'}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Status: <strong className="text-blue-700">{selectedProject.status}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    Jadwal: {formatDateID(selectedProject.start_date)} –{' '}
                    {formatDateID(selectedProject.deadline)}
                  </span>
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
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">Progress Proyek</p>
                <span className="text-xs font-bold text-blue-700 font-mono tabular-nums">
                  {selectedProject.progress}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    selectedProject.status === ProjectStatus.SELESAI ||
                    selectedProject.progress === 100
                      ? 'bg-emerald-600'
                      : selectedProject.status === ProjectStatus.TERTUNDA
                        ? 'bg-amber-500'
                        : 'bg-blue-700'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, selectedProject.progress))}%` }}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums">
                {selectedSchedule?.scheduleLabel || '—'}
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

          {/* Ringkasan Timeline & Progress Proyek */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                    <Calendar className="h-3.5 w-3.5 text-blue-700" />
                    <span>Timeline Proyek</span>
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      selectedSchedule?.tone === 'red'
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : selectedSchedule?.tone === 'emerald'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : selectedSchedule?.tone === 'amber'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-blue-50 text-blue-700 border border-blue-200'
                    }`}
                  >
                    {selectedSchedule?.scheduleLabel}
                  </span>
                  {rabProgressSummary.hasItems ? (
                    <span className="text-xs text-slate-500 tabular-nums">
                      · {rabProgressSummary.completedCount}/{rabProgressSummary.totalCount} item RAB
                      selesai (terbobot {rabProgressSummary.weightedPct}%)
                    </span>
                  ) : (
                    selectedTimelineData.milestones.length > 0 && (
                      <span className="text-xs text-slate-500 tabular-nums">
                        ·{' '}
                        {
                          selectedTimelineData.milestones.filter(
                            (m) => m.status === ProjectMilestoneStatus.SELESAI
                          ).length
                        }
                        /{selectedTimelineData.milestones.length} tahapan selesai
                      </span>
                    )
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
                      <span>Mulai: {formatDateID(selectedProject.start_date)}</span>
                      <span>Deadline: {formatDateID(selectedProject.deadline)}</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          selectedSchedule?.isOverdue ? 'bg-red-500' : 'bg-slate-600'
                        }`}
                        style={{ width: `${selectedSchedule?.elapsedPct || 0}%` }}
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1 tabular-nums">
                      <span>Progress Pekerjaan</span>
                      <span className="font-semibold text-slate-800">
                        {selectedProject.progress}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          selectedProject.status === ProjectStatus.SELESAI ||
                          selectedProject.progress === 100
                            ? 'bg-emerald-600'
                            : 'bg-blue-700'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, selectedProject.progress))}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>

                {selectedTimelineData.notes && (
                  <p className="text-xs text-slate-600 pt-0.5">
                    <span className="font-medium text-slate-700">Catatan Jadwal:</span>{' '}
                    {selectedTimelineData.notes}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setActiveTab('timeline')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer self-start lg:self-center shrink-0"
              >
                <Clock className="h-3.5 w-3.5 text-blue-700" />
                <span>Kelola Timeline &amp; Progress</span>
              </button>
            </div>
          </div>

          {/* Draggable / Reorderable Sub-Tabs */}
          <div className="space-y-1.5">
            <div className="border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex gap-2 sm:gap-3 overflow-x-auto pb-px" role="tablist">
                {tabOrder.map((tabId) => {
                  const tabMeta: Record<ProjectSubTab, { label: string }> = {
                    timeline: { label: 'Timeline & Progress' },
                    rab: { label: `Item & RAB (${rabItems.length})` },
                    workers: { label: `Jasa Tukang (${workerPayments.length})` },
                    usage: { label: `Penggunaan Bahan (${projectMaterialUsages.length})` },
                    profit: { label: 'Realisasi & Laba Rugi' },
                  };
                  const tab = tabMeta[tabId];
                  const isActive = activeTab === tabId;
                  const isDragging = draggedTabId === tabId;

                  return (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      draggable
                      onDragStart={(e) => {
                        setDraggedTabId(tabId);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', tabId);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                      }}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        if (draggedTabId && draggedTabId !== tabId) {
                          reorderProjectTabs(draggedTabId, tabId);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggedTabId(null);
                      }}
                      onDragEnd={() => setDraggedTabId(null)}
                      onClick={() => setActiveTab(tabId)}
                      title="Geser tab ini ke kiri/kanan untuk mengubah posisi"
                      className={`group inline-flex items-center gap-1.5 px-2.5 pb-3 pt-1 text-sm font-medium border-b-2 transition-all whitespace-nowrap cursor-pointer select-none ${
                        isActive
                          ? 'border-blue-700 text-blue-700'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      } ${isDragging ? 'opacity-45 bg-slate-100 rounded-t-md' : ''}`}
                    >
                      <GripVertical className="h-3.5 w-3.5 text-slate-300 group-hover:text-slate-500 cursor-grab active:cursor-grabbing shrink-0" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {tabOrder.join(',') !== DEFAULT_PROJECT_TAB_ORDER.join(',') && (
                <button
                  type="button"
                  onClick={resetTabOrder}
                  title="Kembalikan urutan tab ke bawaan"
                  className="hidden sm:inline-flex items-center gap-1 pb-2.5 text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset Tab</span>
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-400">
              Tips: Klik dan geser (drag) tab di atas untuk menyusun letak menu sesuai urutan kerja Anda.
            </p>
          </div>

          {loadingDetail ? (
            <div className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ) : (
            <>
              {/* SUB-TAB 0: TIMELINE & PROGRESS PROYEK (BERBASIS ITEM & RAB) */}
              {activeTab === 'timeline' && (
                <div className="space-y-5">
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Timeline &amp; Progress Berdasarkan Item &amp; RAB
                      </h3>
                      <p className="text-xs text-slate-500">
                        Setiap item pekerjaan yang diinput di tab Item &amp; RAB otomatis tampil lengkap dengan bobot biaya, daftar jadwal, dan tampilan kalender.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Switcher Tampilan Daftar vs Kalender */}
                      <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                        <button
                          type="button"
                          onClick={() => setTimelineViewMode('list')}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                            timelineViewMode === 'list'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <LayoutList className="h-3.5 w-3.5" />
                          <span>Daftar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setTimelineViewMode('calendar')}
                          className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                            timelineViewMode === 'calendar'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <Calendar className="h-3.5 w-3.5" />
                          <span>Kalender</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowScheduleModal(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Clock className="h-3.5 w-3.5 text-blue-700" />
                        <span>Jadwal &amp; Progress Proyek</span>
                      </button>

                      {rabProgressSummary.hasItems && (
                        <button
                          type="button"
                          onClick={handleApplyWeightedRabProgress}
                          disabled={savingTimeline}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          <span>Terapkan Bobot ({rabProgressSummary.weightedPct}%)</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('rab');
                          openNewRab();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Tambah Item RAB</span>
                      </button>
                    </div>
                  </div>

                  {rabItems.length === 0 && timelineViewMode === 'list' ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                      <Calendar className="h-9 w-9 text-slate-300 mx-auto" />
                      <p className="mt-2.5 text-sm font-semibold text-slate-800">
                        Belum ada Item &amp; RAB di proyek ini
                      </p>
                      <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                        Timeline dan progress proyek dihitung otomatis berdasarkan daftar Item &amp; RAB. Tambahkan item pekerjaan terlebih dahulu di tab Item &amp; RAB.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('rab');
                          openNewRab();
                        }}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Input Item &amp; RAB Sekarang</span>
                      </button>
                    </div>
                  ) : timelineViewMode === 'calendar' ? (
                    <ProjectTimelineCalendar
                      project={selectedProject}
                      rabItems={rabItems}
                      milestones={selectedTimelineData.milestones}
                      totalRab={totalRab}
                      onUpdateRabTimeline={(item, patch) => handleUpdateRabTimeline(item, patch)}
                      onOpenRabTab={() => {
                        setActiveTab('rab');
                        openNewRab();
                      }}
                    />
                  ) : (
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-slate-700 tabular-nums">
                          {rabProgressSummary.completedCount} dari {rabProgressSummary.totalCount}{' '}
                          item pekerjaan selesai
                        </span>
                        <span className="font-semibold text-blue-700 font-mono tabular-nums">
                          Progress Terbobot RAB: {rabProgressSummary.weightedPct}%
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                          {rabItems.map((item, idx) => {
                            const parsedMeta = parseRabTimelineMeta(item.notes);
                            const currentProgress =
                              rabProgressDrafts[item.id] !== undefined
                                ? rabProgressDrafts[item.id]
                                : parsedMeta.meta.progress;
                            const weightPct =
                              totalRab > 0
                                ? (Number(item.total_price || 0) / totalRab) * 100
                                : 100 / rabItems.length;
                            const isBusy = savingRabTimelineId === item.id;

                            return (
                              <div key={item.id} className="p-4 sm:p-5 space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                  <div className="flex items-start gap-3">
                                    <div
                                      className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                        parsedMeta.meta.status === ProjectMilestoneStatus.SELESAI
                                          ? 'bg-emerald-100 text-emerald-700'
                                          : parsedMeta.meta.status ===
                                              ProjectMilestoneStatus.BERJALAN
                                            ? 'bg-blue-100 text-blue-700'
                                            : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      {idx + 1}
                                    </div>
                                    <div>
                                      <div className="flex flex-wrap items-center gap-2">
                                        <span className="text-[11px] font-medium text-slate-500">
                                          {item.category}
                                        </span>
                                        <span className="text-slate-300">·</span>
                                        <span className="text-[11px] font-mono font-semibold text-blue-700 tabular-nums">
                                          Bobot {weightPct.toFixed(1)}%
                                        </span>
                                      </div>
                                      <p className="text-sm font-semibold text-slate-900 mt-0.5">
                                        {item.item_name}
                                      </p>
                                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                                        Vol: {formatNumber(item.volume)} {item.unit} · Anggaran:{' '}
                                        <span className="font-mono font-medium text-slate-700">
                                          {formatRupiah(item.total_price)}
                                        </span>
                                      </p>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 self-end sm:self-start">
                                    <select
                                      value={parsedMeta.meta.status}
                                      disabled={isBusy}
                                      onChange={(e) =>
                                        handleUpdateRabTimeline(item, {
                                          status: e.target.value as ProjectMilestoneStatus,
                                        })
                                      }
                                      aria-label={`Status ${item.item_name}`}
                                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer focus:outline-none ${
                                        parsedMeta.meta.status === ProjectMilestoneStatus.SELESAI
                                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                          : parsedMeta.meta.status ===
                                              ProjectMilestoneStatus.BERJALAN
                                            ? 'border-blue-200 bg-blue-50 text-blue-700'
                                            : 'border-slate-200 bg-white text-slate-600'
                                      }`}
                                    >
                                      {Object.values(ProjectMilestoneStatus).map((st) => (
                                        <option key={st} value={st}>
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center pt-1">
                                  <div className="md:col-span-3">
                                    <label className="block text-[11px] text-slate-500 mb-1">
                                      Mulai
                                    </label>
                                    <input
                                      type="date"
                                      value={parsedMeta.meta.start_date}
                                      disabled={isBusy}
                                      onChange={(e) =>
                                        handleUpdateRabTimeline(
                                          item,
                                          { start_date: e.target.value },
                                          false
                                        )
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                                    />
                                  </div>
                                  <div className="md:col-span-3">
                                    <label className="block text-[11px] text-slate-500 mb-1">
                                      Target Selesai
                                    </label>
                                    <input
                                      type="date"
                                      value={parsedMeta.meta.target_date}
                                      disabled={isBusy}
                                      onChange={(e) =>
                                        handleUpdateRabTimeline(
                                          item,
                                          { target_date: e.target.value },
                                          false
                                        )
                                      }
                                      className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                                    />
                                  </div>
                                  <div className="md:col-span-6">
                                    <div className="flex items-center justify-between text-[11px] mb-1">
                                      <span className="text-slate-500">Progress Item</span>
                                      <span className="font-mono font-bold text-slate-800 tabular-nums">
                                        {currentProgress}%
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="range"
                                        min="0"
                                        max="100"
                                        value={currentProgress}
                                        disabled={isBusy}
                                        onChange={(e) =>
                                          setRabProgressDrafts((prev) => ({
                                            ...prev,
                                            [item.id]: parseInt(e.target.value, 10) || 0,
                                          }))
                                        }
                                        onMouseUp={(e) => {
                                          const val = parseInt(
                                            (e.target as HTMLInputElement).value,
                                            10
                                          );
                                          setRabProgressDrafts((prev) => {
                                            const copy = { ...prev };
                                            delete copy[item.id];
                                            return copy;
                                          });
                                          handleUpdateRabTimeline(item, { progress: val });
                                        }}
                                        onTouchEnd={(e) => {
                                          const val = parseInt(
                                            (e.target as HTMLInputElement).value,
                                            10
                                          );
                                          setRabProgressDrafts((prev) => {
                                            const copy = { ...prev };
                                            delete copy[item.id];
                                            return copy;
                                          });
                                          handleUpdateRabTimeline(item, { progress: val });
                                        }}
                                        className="flex-1 accent-blue-700"
                                      />
                                      <div className="flex items-center gap-1">
                                        {[0, 50, 100].map((preset) => (
                                          <button
                                            key={preset}
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => {
                                              setRabProgressDrafts((prev) => {
                                                const copy = { ...prev };
                                                delete copy[item.id];
                                                return copy;
                                              });
                                              handleUpdateRabTimeline(item, { progress: preset });
                                            }}
                                            className={`rounded border px-1.5 py-0.5 text-[10px] font-mono font-medium cursor-pointer ${
                                              currentProgress === preset
                                                ? 'border-blue-700 bg-blue-50 text-blue-700'
                                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                            }`}
                                          >
                                            {preset}%
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Tahapan Tambahan Opsional (jika pernah dibuat atau ingin menambah milestone non-RAB) */}
                    {(selectedTimelineData.milestones.length > 0 || showMilestoneForm) && (
                      <div className="space-y-3 pt-2">
                        <div className="flex items-center justify-between">
                          <h4 className="text-sm font-semibold text-slate-800">
                            Catatan Tahapan Tambahan
                          </h4>
                          <button
                            type="button"
                            onClick={openNewMilestone}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Tambah Tahapan</span>
                          </button>
                        </div>

                        {showMilestoneForm && (
                          <form
                            onSubmit={handleSaveMilestone}
                            className="rounded-xl border border-blue-200 bg-white p-5 space-y-4"
                          >
                            <h4 className="text-sm font-semibold text-slate-900">
                              {editingMilestone
                                ? 'Edit Tahapan Timeline'
                                : 'Tambah Tahapan Timeline Baru'}
                            </h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div className="sm:col-span-2">
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  Nama Tahapan Pekerjaan
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={milestoneForm.title}
                                  onChange={(e) =>
                                    setMilestoneForm({ ...milestoneForm, title: e.target.value })
                                  }
                                  placeholder="Contoh: Tahap 1 — Pekerjaan Pondasi & Sloof"
                                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  Tanggal Mulai Tahap
                                </label>
                                <input
                                  type="date"
                                  value={milestoneForm.start_date}
                                  onChange={(e) =>
                                    setMilestoneForm({
                                      ...milestoneForm,
                                      start_date: e.target.value,
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  Target Selesai
                                </label>
                                <input
                                  type="date"
                                  value={milestoneForm.target_date}
                                  onChange={(e) =>
                                    setMilestoneForm({
                                      ...milestoneForm,
                                      target_date: e.target.value,
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  Status Tahapan
                                </label>
                                <select
                                  value={milestoneForm.status}
                                  onChange={(e) =>
                                    setMilestoneForm({
                                      ...milestoneForm,
                                      status: e.target.value as ProjectMilestoneStatus,
                                    })
                                  }
                                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                                >
                                  {Object.values(ProjectMilestoneStatus).map((st) => (
                                    <option key={st} value={st}>
                                      {st}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700 mb-1">
                                  Catatan (Opsional)
                                </label>
                                <input
                                  type="text"
                                  value={milestoneForm.notes}
                                  onChange={(e) =>
                                    setMilestoneForm({ ...milestoneForm, notes: e.target.value })
                                  }
                                  placeholder="Keterangan progres lapangan"
                                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                            </div>
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowMilestoneForm(false)}
                                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                              >
                                Batal
                              </button>
                              <button
                                type="submit"
                                disabled={savingMilestone}
                                className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                              >
                                {savingMilestone ? 'Menyimpan...' : 'Simpan Tahapan'}
                              </button>
                            </div>
                          </form>
                        )}

                        {selectedTimelineData.milestones.length > 0 && (
                          <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                            {selectedTimelineData.milestones.map((m, idx) => (
                              <div
                                key={m.id}
                                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60"
                              >
                                <div className="flex items-start gap-3">
                                  <div
                                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                                      m.status === ProjectMilestoneStatus.SELESAI
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : m.status === ProjectMilestoneStatus.BERJALAN
                                          ? 'bg-blue-100 text-blue-700'
                                          : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {idx + 1}
                                  </div>
                                  <div>
                                    <p
                                      className={`text-sm font-semibold ${
                                        m.status === ProjectMilestoneStatus.SELESAI
                                          ? 'text-slate-500 line-through'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {m.title}
                                    </p>
                                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                                      Jadwal: {formatDateID(m.start_date)} –{' '}
                                      {formatDateID(m.target_date)}
                                    </p>
                                    {m.notes && (
                                      <p className="text-xs text-slate-600 mt-1">{m.notes}</p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 self-end sm:self-center">
                                  <select
                                    value={m.status}
                                    onChange={(e) =>
                                      handleChangeMilestoneStatus(
                                        m,
                                        e.target.value as ProjectMilestoneStatus
                                      )
                                    }
                                    aria-label={`Status ${m.title}`}
                                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer focus:outline-none ${
                                      m.status === ProjectMilestoneStatus.SELESAI
                                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                        : m.status === ProjectMilestoneStatus.BERJALAN
                                          ? 'border-blue-200 bg-blue-50 text-blue-700'
                                          : 'border-slate-200 bg-white text-slate-600'
                                    }`}
                                  >
                                    {Object.values(ProjectMilestoneStatus).map((st) => (
                                      <option key={st} value={st}>
                                        {st}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => openEditMilestone(m)}
                                    aria-label={`Edit ${m.title}`}
                                    className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                                  >
                                    <Edit3 className="h-4 w-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMilestone(m)}
                                    aria-label={`Hapus ${m.title}`}
                                    className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                </div>
              )}

              {/* SUB-TAB 1: ITEM & RAB */}
              {activeTab === 'rab' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Rencana Anggaran Biaya (RAB) — Acuan Bahan &amp; Jasa Unit
                      </h3>
                      <p className="text-xs text-slate-500">
                        RAB hanya berfungsi sebagai acuan proyeksi laba rugi; harga bahan di sini tidak menjadi patokan harga beli di Belanja Bahan.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('materials')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Boxes className="h-3.5 w-3.5 text-blue-700" />
                        <span>Database Bahan ({productionMaterials.length})</span>
                        <ExternalLink className="h-3 w-3 text-slate-400" />
                      </button>
                      <button
                        type="button"
                        onClick={openNewRab}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Tambah Item RAB</span>
                      </button>
                    </div>
                  </div>

                  {showRabForm && (
                    <form
                      onSubmit={handleSaveRab}
                      className="rounded-xl border border-blue-200 bg-white p-5 space-y-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900">
                          {editingRab ? 'Edit Item RAB' : 'Tambah Item Pekerjaan RAB'}
                        </h4>
                        <span className="text-[11px] text-slate-500">
                          Acuan estimasi RAB (tidak memengaruhi harga beli gudang)
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Kategori Pekerjaan
                          </label>
                          <SearchableCombobox
                            required
                            value={rabForm.category}
                            options={rabCategoryOptions}
                            onSelect={(opt) => setRabForm({ ...rabForm, category: opt.label })}
                            onCreateNew={(typed) => {
                              const added = handleAddCustomRabCategory(typed);
                              if (added) {
                                setRabForm({ ...rabForm, category: added });
                              }
                            }}
                            createNewLabel={(typed) => `Tambah kategori "${typed}"`}
                            placeholder="Pilih / ketik kategori pekerjaan..."
                            emptyText="Kategori tidak ditemukan."
                            inputClassName="py-2 text-sm"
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
                              list="rab-unit-presets"
                              required
                              value={rabForm.unit}
                              onChange={(e) => setRabForm({ ...rabForm, unit: e.target.value })}
                              placeholder="m2 / m' / unit"
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                            />
                            <datalist id="rab-unit-presets">
                              <option value="m2" />
                              <option value="m'" />
                              <option value="unit" />
                              <option value="m3" />
                              <option value="ls" />
                              <option value="set" />
                              <option value="pcs" />
                            </datalist>
                          </div>
                        </div>
                        <div className="lg:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Harga Satuan RAB (Rp)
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
                        <div className="grid grid-cols-2 gap-2 lg:col-span-3">
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Tanggal Mulai (Timeline)
                            </label>
                            <input
                              type="date"
                              value={rabForm.start_date}
                              onChange={(e) =>
                                setRabForm({ ...rabForm, start_date: e.target.value })
                              }
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700 mb-1">
                              Target Selesai (Timeline)
                            </label>
                            <input
                              type="date"
                              value={rabForm.target_date}
                              onChange={(e) =>
                                setRabForm({ ...rabForm, target_date: e.target.value })
                              }
                              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                            />
                          </div>
                        </div>
                        <div className="lg:col-span-3">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Catatan Item (Opsional)
                          </label>
                          <input
                            type="text"
                            value={rabForm.notes}
                            onChange={(e) => setRabForm({ ...rabForm, notes: e.target.value })}
                            placeholder="Spesifikasi material / keterangan pekerjaan"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* Komposisi Bahan Produksi & Biaya Jasa Acuan Item di Dalam Form RAB */}
                      {(() => {
                        const draftVol = Math.max(0.01, parseFloat(rabForm.volume || '1') || 1);
                        const draftMatTotal = computeRabMaterialsTotal(rabMaterialsDraft);
                        const draftServiceUnit =
                          rabForm.service_unit.trim() || rabForm.unit.trim() || 'unit';
                        const parsedCustomSvcVol = parseFloat(rabForm.service_volume || '0');
                        const draftServiceVol =
                          !Number.isNaN(parsedCustomSvcVol) && parsedCustomSvcVol > 0
                            ? parsedCustomSvcVol
                            : draftVol;
                        const draftServiceRate = Math.max(
                          0,
                          parseFloat(rabForm.service_unit_price || '0') || 0
                        );
                        const draftServiceTotal = computeRabServiceTotal(
                          draftVol,
                          draftServiceRate,
                          draftServiceVol
                        );
                        const draftModalTotal = draftMatTotal + draftServiceTotal;
                        const draftModalPerUnit = Math.round(draftModalTotal / draftVol);
                        const draftRabSubtotal =
                          draftVol * Math.max(0, parseFloat(rabForm.unit_price || '0') || 0);
                        const draftEstProfit = draftRabSubtotal - draftModalTotal;

                        return (
                          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Boxes className="h-4 w-4 text-blue-700" />
                                <span className="text-xs font-semibold text-slate-800">
                                  Bahan Produksi Acuan ({rabMaterialsDraft.length}) &amp; Jasa Unit
                                </span>
                              </div>
                              {draftModalTotal > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRabForm({
                                      ...rabForm,
                                      unit_price: String(draftModalPerUnit),
                                    })
                                  }
                                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                                >
                                  Terapkan Modal (Bahan + Jasa) ke Harga Satuan (
                                  {formatRupiah(draftModalPerUnit)})
                                </button>
                              )}
                            </div>

                            {/* Biaya Jasa Pengerjaan (m2 / m' / unit) */}
                            <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-slate-800">
                                  Biaya Jasa Pengerjaan (Pengalian Satuan: m2, m&apos;, atau unit)
                                </span>
                                <div className="flex flex-wrap items-center gap-1">
                                  {(['m2', "m'", 'unit'] as const).map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        setRabForm({ ...rabForm, service_unit: preset })
                                      }
                                      className={`rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                                        draftServiceUnit === preset
                                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                                <div className="sm:col-span-3">
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Satuan Jasa
                                  </label>
                                  <input
                                    type="text"
                                    value={rabForm.service_unit}
                                    onChange={(e) =>
                                      setRabForm({ ...rabForm, service_unit: e.target.value })
                                    }
                                    placeholder={rabForm.unit || 'm2 / m\' / unit'}
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                                  />
                                </div>
                                <div className="sm:col-span-3">
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Qty Pengali ({draftServiceUnit})
                                  </label>
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={rabForm.service_volume}
                                    onChange={(e) =>
                                      setRabForm({ ...rabForm, service_volume: e.target.value })
                                    }
                                    placeholder={rabForm.volume || '1'}
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono focus:border-blue-700 focus:outline-none"
                                  />
                                </div>
                                <div className="sm:col-span-3">
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Tarif Jasa / {draftServiceUnit} (Rp)
                                  </label>
                                  <input
                                    type="number"
                                    min="0"
                                    value={rabForm.service_unit_price}
                                    onChange={(e) =>
                                      setRabForm({
                                        ...rabForm,
                                        service_unit_price: e.target.value,
                                      })
                                    }
                                    placeholder="0"
                                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono focus:border-blue-700 focus:outline-none"
                                  />
                                </div>
                                <div className="sm:col-span-3 text-left sm:text-right">
                                  <p className="text-[11px] text-slate-500 tabular-nums">
                                    {formatNumber(draftServiceVol)} {draftServiceUnit} ×{' '}
                                    {formatRupiah(draftServiceRate)}
                                  </p>
                                  <p className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                                    = {formatRupiah(draftServiceTotal)}
                                  </p>
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                              <div className="sm:col-span-4">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Cari / Pilih Bahan dari Bahan Produksi
                                </label>
                                <SearchableCombobox
                                  value={rabMatName}
                                  options={productionMaterialOptions}
                                  onSelect={(opt) => handleSelectDbMaterialInRabForm(opt.id)}
                                  onCreateNew={(typed) => {
                                    setRabMatSelectedDbId('');
                                    setRabMatName(typed);
                                  }}
                                  createNewLabel={(typed) =>
                                    `Tambah bahan baru "${typed}" ke Bahan Produksi`
                                  }
                                  placeholder="Ketik untuk mencari bahan..."
                                  emptyText="Belum ada bahan produksi yang cocok."
                                  inputClassName="py-1.5 text-xs"
                                />
                              </div>
                              <div className="sm:col-span-3">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Kategori Bahan
                                </label>
                                <SearchableCombobox
                                  value={rabMatCategory}
                                  options={materialCategoryOptions}
                                  onSelect={(opt) => setRabMatCategory(opt.label)}
                                  onCreateNew={(typed) => {
                                    const added = handleAddCustomMaterialCategory(typed);
                                    if (added) setRabMatCategory(added);
                                  }}
                                  createNewLabel={(typed) => `Tambah kategori "${typed}"`}
                                  placeholder="Pilih / tambah kategori..."
                                  emptyText="Kategori tidak ditemukan."
                                  inputClassName="py-1.5 text-xs"
                                />
                              </div>
                              <div className="sm:col-span-1">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Qty
                                </label>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={rabMatQty}
                                  onChange={(e) => setRabMatQty(e.target.value)}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-1">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Satuan
                                </label>
                                <input
                                  type="text"
                                  value={rabMatUnit}
                                  onChange={(e) => setRabMatUnit(e.target.value)}
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                  Harga Acuan (Rp)
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={rabMatPrice}
                                  onChange={(e) => setRabMatPrice(e.target.value)}
                                  placeholder="0"
                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono focus:border-blue-700 focus:outline-none"
                                />
                              </div>
                              <div className="sm:col-span-1">
                                <button
                                  type="button"
                                  disabled={addingRabMatToDb}
                                  onClick={handleAddDraftMaterialInRabForm}
                                  className="w-full inline-flex items-center justify-center rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            {rabMaterialsDraft.length > 0 && (
                              <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
                                {rabMaterialsDraft.map((mat) => (
                                  <div
                                    key={mat.id}
                                    className="px-3 py-2 flex items-center justify-between gap-2"
                                  >
                                    <span className="font-medium text-slate-800">
                                      {mat.name}{' '}
                                      {mat.category && (
                                        <span className="text-[11px] font-normal text-slate-500">
                                          [{mat.category}]
                                        </span>
                                      )}{' '}
                                      <span className="font-mono text-slate-500">
                                        ({formatNumber(mat.quantity)} {mat.unit} ×{' '}
                                        {formatRupiah(mat.unit_price)})
                                      </span>
                                    </span>
                                    <div className="flex items-center gap-3">
                                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                                        {formatRupiah(mat.quantity * mat.unit_price)}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setRabMaterialsDraft((prev) =>
                                            prev.filter((x) => x.id !== mat.id)
                                          )
                                        }
                                        className="text-slate-400 hover:text-red-700 cursor-pointer"
                                        aria-label={`Hapus ${mat.name}`}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                              <div>
                                <p className="text-[11px] text-slate-500">Acuan Bahan Item</p>
                                <p className="font-mono font-semibold text-slate-900">
                                  {formatRupiah(draftMatTotal)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500">
                                  Acuan Jasa ({formatNumber(draftServiceVol)} {draftServiceUnit})
                                </p>
                                <p className="font-mono font-semibold text-slate-900">
                                  {formatRupiah(draftServiceTotal)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500">Total Modal Acuan</p>
                                <p className="font-mono font-bold text-slate-900">
                                  {formatRupiah(draftModalTotal)}
                                </p>
                              </div>
                              <div>
                                <p className="text-[11px] text-slate-500">Proyeksi Laba Item</p>
                                <p
                                  className={`font-mono font-bold ${
                                    draftEstProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {formatRupiah(draftEstProfit)}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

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
                              <th className="py-3 px-4">Bahan &amp; Jasa (Acuan)</th>
                              <th className="py-3 px-4">Jadwal &amp; Progress</th>
                              <th className="py-3 px-4 text-right">Volume</th>
                              <th className="py-3 px-4 text-right">Harga Satuan</th>
                              <th className="py-3 px-4 text-right">Subtotal RAB</th>
                              <th className="py-3 px-4 text-right">Aksi</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {rabItems.map((item) => {
                              const { cleanNotes, meta } = parseRabTimelineMeta(item.notes);
                              const materials = meta.materials || [];
                              const breakdown = computeRabItemReferenceBreakdown(item);
                              const hasReferenceData =
                                materials.length > 0 || breakdown.serviceUnitPrice > 0;
                              return (
                                <tr key={item.id} className="hover:bg-slate-50/70">
                                  <td className="py-3 px-4 text-xs font-medium text-slate-600">
                                    {item.category}
                                  </td>
                                  <td className="py-3 px-4">
                                    <p className="font-medium text-slate-900">{item.item_name}</p>
                                    {cleanNotes && (
                                      <p className="text-xs text-slate-500 mt-0.5">{cleanNotes}</p>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => setManagingMaterialsRabItem(item)}
                                      className={`inline-flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium cursor-pointer transition-colors ${
                                        hasReferenceData
                                          ? 'border-blue-200 bg-blue-50 text-blue-900 hover:bg-blue-100'
                                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                                      }`}
                                    >
                                      <span className="inline-flex items-center gap-1.5">
                                        <Boxes className="h-3.5 w-3.5 shrink-0 text-blue-700" />
                                        <span>
                                          {materials.length > 0
                                            ? `${materials.length} Bahan · ${formatRupiah(breakdown.materialsTotal)}`
                                            : '+ Input Bahan & Jasa'}
                                        </span>
                                      </span>
                                      {breakdown.serviceUnitPrice > 0 && (
                                        <span className="text-[11px] font-mono text-slate-600 tabular-nums">
                                          Jasa: {formatRupiah(breakdown.serviceUnitPrice)}/
                                          {breakdown.serviceUnit} ×{' '}
                                          {formatNumber(breakdown.serviceVolume)}{' '}
                                          {breakdown.serviceUnit} (
                                          {formatRupiah(breakdown.serviceTotal)})
                                        </span>
                                      )}
                                    </button>
                                  </td>
                                  <td className="py-3 px-4 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => setActiveTab('timeline')}
                                      className="text-left hover:underline cursor-pointer"
                                    >
                                      <span
                                        className={`font-semibold tabular-nums ${
                                          meta.status === ProjectMilestoneStatus.SELESAI
                                            ? 'text-emerald-700'
                                            : meta.status === ProjectMilestoneStatus.BERJALAN
                                              ? 'text-blue-700'
                                              : 'text-slate-600'
                                        }`}
                                      >
                                        {meta.status} ({meta.progress}%)
                                      </span>
                                      {(meta.start_date || meta.target_date) && (
                                        <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                          {formatDateID(meta.start_date)} –{' '}
                                          {formatDateID(meta.target_date)}
                                        </p>
                                      )}
                                    </button>
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                    {formatNumber(item.volume)} {item.unit}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                                    {formatRupiah(item.unit_price)}
                                  </td>
                                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                                    <div>{formatRupiah(item.total_price)}</div>
                                    {hasReferenceData && (
                                      <div
                                        className={`text-[11px] font-medium mt-0.5 ${
                                          breakdown.estimatedProfit >= 0
                                            ? 'text-emerald-700'
                                            : 'text-red-700'
                                        }`}
                                      >
                                        Est. Laba: {formatRupiah(breakdown.estimatedProfit)}
                                      </div>
                                    )}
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
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-slate-200 bg-slate-50 text-xs text-slate-600">
                              <td colSpan={8} className="py-2.5 px-4">
                                <div className="flex flex-wrap items-center justify-between gap-3 tabular-nums">
                                  <span>
                                    Acuan Bahan:{' '}
                                    <strong className="font-mono text-slate-900">
                                      {formatRupiah(rabReferenceTotals.materialsEstimate)}
                                    </strong>{' '}
                                    · Acuan Jasa Unit:{' '}
                                    <strong className="font-mono text-slate-900">
                                      {formatRupiah(rabReferenceTotals.serviceEstimate)}
                                    </strong>{' '}
                                    · Total Modal Acuan:{' '}
                                    <strong className="font-mono text-slate-900">
                                      {formatRupiah(rabReferenceTotals.totalModalEstimate)}
                                    </strong>
                                  </span>
                                  <span>
                                    Proyeksi Laba Acuan RAB:{' '}
                                    <strong
                                      className={`font-mono ${
                                        rabReferenceTotals.rabMarginProfit >= 0
                                          ? 'text-emerald-700'
                                          : 'text-red-700'
                                      }`}
                                    >
                                      {formatRupiah(rabReferenceTotals.rabMarginProfit)}
                                    </strong>
                                  </span>
                                </div>
                              </td>
                            </tr>
                            <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-sm">
                              <td colSpan={6} className="py-3 px-4 text-right text-slate-700">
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

              {/* SUB-TAB 2: JASA TUKANG (BORONGAN PER ITEM & HARIAN ABSENSI) */}
              {activeTab === 'workers' && (
                <ProjectWorkersTab
                  projectId={selectedProject.id}
                  rabItems={rabItems}
                  workerPayments={workerPayments}
                  onReloadDetail={() => loadProjectDetail(selectedProject.id)}
                />
              )}

              {/* SUB-TAB 3: PENGGUNAAN BAHAN (AMBIL DARI STOK GUDANG) */}
              {activeTab === 'usage' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    <form
                      onSubmit={handleSubmitProjectUsage}
                      className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 space-y-4"
                    >
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          Ambil Bahan dari Stok Gudang
                        </h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Penggunaan bahan hanya dapat mengambil stok yang tersedia di Gudang dan
                          otomatis memotong stok serta masuk ke realisasi biaya proyek ini.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Cari / Pilih Material dari Stok Gudang
                          </label>
                          <SearchableCombobox
                            required
                            value={selectedUsageStock?.item_name || ''}
                            options={warehouseStockOptions}
                            onSelect={(opt) => setUsageStockId(opt.id)}
                            placeholder="Ketik & pilih material gudang..."
                            emptyText="Material gudang tidak ditemukan."
                            inputClassName="py-2 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Jumlah Diambil {selectedUsageStock ? `(${selectedUsageStock.unit})` : ''}
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={usageQty}
                            onChange={(e) => setUsageQty(e.target.value)}
                            placeholder="0"
                            className={`w-full rounded-lg border px-3 py-2 text-sm font-mono focus:outline-none ${
                              usageExceedsStock
                                ? 'border-red-500 bg-red-50 text-red-900 focus:border-red-600'
                                : 'border-slate-300 focus:border-blue-700'
                            }`}
                          />
                          {usageExceedsStock && selectedUsageStock && (
                            <p className="mt-1 text-xs font-medium text-red-600">
                              Melebihi stok gudang ({formatNumber(selectedUsageStock.quantity)}{' '}
                              {selectedUsageStock.unit}).
                            </p>
                          )}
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

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Diambil Oleh / Mandor
                          </label>
                          <input
                            type="text"
                            value={usageTakenBy}
                            onChange={(e) => setUsageTakenBy(e.target.value)}
                            placeholder="Contoh: Pak Budi"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            Keperluan / Catatan
                          </label>
                          <input
                            type="text"
                            value={usageNotes}
                            onChange={(e) => setUsageNotes(e.target.value)}
                            placeholder="Pekerjaan kolom lantai 1"
                            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-xs text-slate-500">Nilai Biaya ke Proyek</p>
                          <p className="text-lg font-bold font-mono tabular-nums text-slate-900">
                            {formatRupiah(usageEstimatedCost)}
                          </p>
                        </div>
                        <button
                          type="submit"
                          disabled={savingUsage || usageExceedsStock || warehouseStock.length === 0}
                          className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <ClipboardCheck className="h-4 w-4" />
                          <span>{savingUsage ? 'Memproses...' : 'Ambil & Catat Bahan'}</span>
                        </button>
                      </div>
                    </form>

                    <div className="rounded-xl border border-slate-200 bg-white p-5 h-fit space-y-3">
                      <h4 className="text-sm font-semibold text-slate-900">Info Stok Gudang</h4>
                      {!selectedUsageStock ? (
                        <p className="text-xs text-slate-500 leading-relaxed">
                          Pilih material di sebelah kiri untuk melihat sisa stok gudang dan estimasi
                          biaya yang dibebankan ke proyek ini.
                        </p>
                      ) : (
                        <div className="space-y-2.5 text-sm">
                          <div>
                            <p className="text-xs text-slate-500">Material</p>
                            <p className="font-semibold text-slate-900">
                              {selectedUsageStock.item_name}
                            </p>
                          </div>
                          <div className="flex justify-between py-2 border-y border-slate-100">
                            <span className="text-xs text-slate-500">Stok Tersedia</span>
                            <span className="font-mono font-bold tabular-nums text-slate-900">
                              {formatNumber(selectedUsageStock.quantity)} {selectedUsageStock.unit}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-xs text-slate-500">Harga Satuan</span>
                            <span className="font-mono tabular-nums text-slate-800">
                              {formatRupiah(selectedUsageStock.unit_price)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-xs text-slate-500">Sisa Setelah Diambil</span>
                            <span className="font-mono font-semibold tabular-nums text-blue-700">
                              {formatNumber(
                                Math.max(
                                  0,
                                  Number(selectedUsageStock.quantity) -
                                    (Number.isNaN(usageQtyNum) ? 0 : usageQtyNum)
                                )
                              )}{' '}
                              {selectedUsageStock.unit}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Tabel Riwayat Penggunaan Bahan Proyek Ini */}
                  <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900">
                          Daftar Bahan Terpakai di Proyek Ini
                        </h4>
                        <p className="text-xs text-slate-500">
                          Seluruh pengambilan material dari Gudang untuk {selectedProject.name}.
                        </p>
                      </div>
                      <span className="text-sm font-bold font-mono tabular-nums text-slate-900">
                        Total: {formatRupiah(totalMaterialCost)}
                      </span>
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
                              <th className="py-3 px-4">Material</th>
                              <th className="py-3 px-4">Pengambil &amp; Catatan</th>
                              <th className="py-3 px-4 text-right">Jumlah</th>
                              <th className="py-3 px-4 text-right">Harga Satuan</th>
                              <th className="py-3 px-4 text-right">Total Biaya</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-sm">
                            {projectMaterialUsages.map((u) => (
                              <tr key={u.id}>
                                <td className="py-3 px-4 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                  {formatDateID(u.usage_date)}
                                </td>
                                <td className="py-3 px-4 font-medium text-slate-900">
                                  {u.item_name}
                                </td>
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

              {/* SUB-TAB 4: REALISASI & LABA RUGI */}
              {activeTab === 'profit' && (
                <div className="space-y-6">
                  {/* Perbandingan Acuan RAB vs Realisasi Aktual */}
                  <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">
                        Perbandingan Acuan RAB vs Realisasi Aktual
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        RAB (bahan produksi &amp; biaya jasa unit) hanya digunakan sebagai acuan proyeksi laba rugi. Realisasi tetap dihitung dari harga beli aktual di Belanja Bahan &amp; Gudang serta Jasa Tukang sebenarnya.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {/* Kolom Acuan RAB */}
                      <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between border-b border-blue-200/70 pb-2">
                          <span className="font-semibold text-blue-950 text-sm">
                            Acuan / Estimasi RAB (Rencana)
                          </span>
                          <span className="font-mono font-semibold text-blue-800">
                            {rabItems.length} item RAB
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Total Anggaran Penawaran RAB</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(totalRab)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Estimasi Bahan Produksi (Acuan RAB)</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(rabReferenceTotals.materialsEstimate)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Estimasi Biaya Jasa Unit (Acuan RAB)</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(rabReferenceTotals.serviceEstimate)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-blue-200/70 font-semibold">
                          <span className="text-slate-800">Total Modal Acuan RAB (Bahan + Jasa)</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(rabReferenceTotals.totalModalEstimate)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Proyeksi Laba Acuan (vs Total RAB)</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              rabReferenceTotals.rabMarginProfit >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {formatRupiah(rabReferenceTotals.rabMarginProfit)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Proyeksi Laba Acuan (vs Nilai Kontrak)</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              rabProjectedProfitVsContract >= 0
                                ? 'text-emerald-700'
                                : 'text-red-700'
                            }`}
                          >
                            {formatRupiah(rabProjectedProfitVsContract)}
                          </span>
                        </div>
                      </div>

                      {/* Kolom Realisasi Aktual */}
                      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                          <span className="font-semibold text-slate-900 text-sm">
                            Realisasi Aktual Lapangan
                          </span>
                          <span className="font-mono font-semibold text-slate-700">
                            Harga Beli &amp; Upah Sebenarnya
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-600">Nilai Kontrak Proyek</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(projectValue)}
                          </span>
                        </div>
                        <div className="flex justify-between items-start gap-2">
                          <div>
                            <span className="text-slate-600">Realisasi Bahan (Stok Gudang)</span>
                            {rabReferenceTotals.materialsEstimate > 0 && (
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                Selisih vs Acuan:{' '}
                                <span
                                  className={
                                    totalMaterialCost <= rabReferenceTotals.materialsEstimate
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-red-700 font-medium'
                                  }
                                >
                                  {totalMaterialCost <= rabReferenceTotals.materialsEstimate
                                    ? `Hemat ${formatRupiah(
                                        rabReferenceTotals.materialsEstimate - totalMaterialCost
                                      )}`
                                    : `Lebih ${formatRupiah(
                                        totalMaterialCost - rabReferenceTotals.materialsEstimate
                                      )}`}
                                </span>
                              </p>
                            )}
                          </div>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(totalMaterialCost)}
                          </span>
                        </div>
                        <div className="flex justify-between items-start gap-2">
                          <div>
                            <span className="text-slate-600">
                              Realisasi Jasa Tukang (Borongan &amp; Harian)
                            </span>
                            {rabReferenceTotals.serviceEstimate > 0 && (
                              <p className="text-[11px] text-slate-500 tabular-nums">
                                Selisih vs Acuan:{' '}
                                <span
                                  className={
                                    totalWorkerContract <= rabReferenceTotals.serviceEstimate
                                      ? 'text-emerald-700 font-medium'
                                      : 'text-red-700 font-medium'
                                  }
                                >
                                  {totalWorkerContract <= rabReferenceTotals.serviceEstimate
                                    ? `Hemat ${formatRupiah(
                                        rabReferenceTotals.serviceEstimate - totalWorkerContract
                                      )}`
                                    : `Lebih ${formatRupiah(
                                        totalWorkerContract - rabReferenceTotals.serviceEstimate
                                      )}`}
                                </span>
                              </p>
                            )}
                          </div>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(totalWorkerContract)}
                          </span>
                        </div>
                        <div className="flex justify-between pt-2 border-t border-slate-200 font-semibold">
                          <span className="text-slate-800">Total Biaya Realisasi Aktual</span>
                          <span className="font-mono text-slate-900 tabular-nums">
                            {formatRupiah(totalRealizationCost)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="font-semibold text-slate-800">
                            {netProfit >= 0 ? 'Laba Bersih Aktual' : 'Rugi Aktual'}
                          </span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {formatRupiah(netProfit)} ({profitMarginPct.toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200">
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          Laporan Laba Rugi Proyek (Realisasi)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Rumus: Nilai Kontrak Proyek − (Total Realisasi Bahan + Total Jasa Tukang)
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
                            {projectMaterialUsages.length} kali pengambilan material dari gudang (berdasarkan harga beli aktual)
                          </p>
                        </div>
                        <span className="font-mono tabular-nums text-slate-900">
                          − {formatRupiah(totalMaterialCost)}
                        </span>
                      </div>
                      <div className="py-3 flex items-center justify-between">
                        <div>
                          <span className="text-slate-700">
                            Total Jasa Tukang (Borongan &amp; Harian)
                          </span>
                          <p className="text-xs text-slate-400 tabular-nums">
                            Sudah dibayarkan: {formatRupiah(totalWorkerPaid)} dari total tagihan{' '}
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
                        Data ditarik otomatis dari tab Penggunaan Bahan pada proyek ini.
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
              {projectModalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  <strong className="font-semibold">Error: </strong>
                  {projectModalError}
                </div>
              )}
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

      {/* MODAL BAHAN PRODUKSI PER ITEM RAB */}
      <RabMaterialsModal
        rabItem={managingMaterialsRabItem}
        productionMaterials={productionMaterials}
        userId={userId}
        onClose={() => setManagingMaterialsRabItem(null)}
        onSaveMaterials={handleSaveRabMaterialsFromModal}
        onReloadAll={onReloadAll}
        onOpenMaterialsPage={() => onNavigate('materials')}
      />

      {/* MODAL JADWAL & PROGRESS PROYEK */}
      {showScheduleModal && selectedProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Jadwal &amp; Progress Proyek
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">{selectedProject.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowScheduleModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTimelineProgress} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={timelineForm.start_date}
                    onChange={(e) =>
                      setTimelineForm({ ...timelineForm, start_date: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deadline Proyek
                  </label>
                  <input
                    type="date"
                    value={timelineForm.deadline}
                    onChange={(e) =>
                      setTimelineForm({ ...timelineForm, deadline: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Timeline
                </label>
                <select
                  value={timelineForm.status}
                  onChange={(e) =>
                    setTimelineForm({
                      ...timelineForm,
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
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Progress Pekerjaan (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={timelineForm.progress}
                    onChange={(e) =>
                      setTimelineForm({ ...timelineForm, progress: e.target.value })
                    }
                    className="w-16 rounded-md border border-slate-300 px-2 py-1 text-right text-xs font-mono font-semibold focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={Math.min(
                    100,
                    Math.max(0, parseInt(timelineForm.progress || '0', 10) || 0)
                  )}
                  onChange={(e) =>
                    setTimelineForm({ ...timelineForm, progress: e.target.value })
                  }
                  className="w-full accent-blue-700"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[0, 25, 50, 75, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setTimelineForm({
                          ...timelineForm,
                          progress: String(preset),
                          status:
                            preset === 100 ? ProjectStatus.SELESAI : timelineForm.status,
                        })
                      }
                      className={`rounded-md border px-2 py-1 text-[11px] font-mono font-medium cursor-pointer ${
                        Number(timelineForm.progress) === preset
                          ? 'border-blue-700 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Timeline / Jadwal
                </label>
                <textarea
                  rows={3}
                  value={timelineForm.notes}
                  onChange={(e) =>
                    setTimelineForm({ ...timelineForm, notes: e.target.value })
                  }
                  placeholder="Contoh: Pekerjaan struktur ditargetkan selesai akhir bulan ini..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowScheduleModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingTimeline}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingTimeline ? 'Menyimpan...' : 'Simpan Timeline & Progress'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
