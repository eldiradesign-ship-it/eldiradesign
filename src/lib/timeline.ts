import { todayISODate } from './format';
import {
  Project,
  ProjectMilestone,
  ProjectMilestoneStatus,
  ProjectRabItem,
  ProjectStatus,
  RabProductionMaterial,
} from '../types/database';

const MILESTONE_MARKER = '<!--KONSTRUKTRACK_MILESTONES-->';
const RAB_META_MARKER = '<!--KONSTRUKTRACK_RAB_META-->';

export interface RabTimelineMeta {
  start_date: string;
  target_date: string;
  progress: number;
  status: ProjectMilestoneStatus;
  materials?: RabProductionMaterial[];
  service_unit_price?: number;
  service_unit?: string;
  service_volume?: number;
}

function sanitizeRabMaterials(raw: unknown): RabProductionMaterial[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && typeof m === 'object' && typeof (m as { name?: unknown }).name === 'string')
    .map((m) => {
      const obj = m as Record<string, unknown>;
      const qty = Number(obj.quantity ?? 0);
      const price = Number(obj.unit_price ?? 0);
      const category =
        typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim() : undefined;
      return {
        id: String(obj.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        material_id: typeof obj.material_id === 'string' && obj.material_id ? obj.material_id : null,
        name: String(obj.name || '').trim(),
        ...(category ? { category } : {}),
        unit: typeof obj.unit === 'string' && obj.unit.trim() ? obj.unit.trim() : 'pcs',
        quantity: Number.isNaN(qty) || qty < 0 ? 0 : qty,
        unit_price: Number.isNaN(price) || price < 0 ? 0 : price,
      };
    })
    .filter((m) => m.name.length > 0);
}

export function computeRabMaterialsTotal(materials?: RabProductionMaterial[]): number {
  if (!materials || materials.length === 0) return 0;
  return materials.reduce(
    (sum, m) => sum + Math.max(0, Number(m.quantity || 0)) * Math.max(0, Number(m.unit_price || 0)),
    0
  );
}

export function computeRabServiceTotal(
  volume: number,
  serviceUnitPrice?: number,
  serviceVolume?: number
): number {
  const overrideVol = Number(serviceVolume || 0);
  const vol = overrideVol > 0 ? overrideVol : Math.max(0, Number(volume || 0));
  const rate = Math.max(0, Number(serviceUnitPrice || 0));
  return Math.round(vol * rate);
}

export function computeRabItemReferenceBreakdown(item: ProjectRabItem): {
  materialsTotal: number;
  serviceUnitPrice: number;
  serviceUnit: string;
  serviceVolume: number;
  serviceTotal: number;
  totalModalEstimate: number;
  rabSubtotal: number;
  estimatedProfit: number;
} {
  const { meta } = parseRabTimelineMeta(item.notes);
  const materialsTotal = computeRabMaterialsTotal(meta.materials);
  const serviceUnitPrice = Math.max(0, Number(meta.service_unit_price || 0));
  const serviceUnit = (meta.service_unit && meta.service_unit.trim()) || item.unit || 'unit';
  const itemVol = Math.max(0, Number(item.volume || 0));
  const serviceVolume =
    meta.service_volume !== undefined && meta.service_volume > 0 ? meta.service_volume : itemVol;
  const serviceTotal = computeRabServiceTotal(itemVol, serviceUnitPrice, meta.service_volume);
  const totalModalEstimate = materialsTotal + serviceTotal;
  const rabSubtotal = Number(item.total_price || 0);
  return {
    materialsTotal,
    serviceUnitPrice,
    serviceUnit,
    serviceVolume,
    serviceTotal,
    totalModalEstimate,
    rabSubtotal,
    estimatedProfit: rabSubtotal - totalModalEstimate,
  };
}

export function parseRabTimelineMeta(notes: string | null | undefined): {
  cleanNotes: string;
  meta: RabTimelineMeta & {
    materials: RabProductionMaterial[];
    service_unit_price: number;
    service_unit: string;
    service_volume?: number;
  };
} {
  const raw = notes || '';
  const idx = raw.indexOf(RAB_META_MARKER);
  const defaultMeta: RabTimelineMeta & {
    materials: RabProductionMaterial[];
    service_unit_price: number;
    service_unit: string;
    service_volume?: number;
  } = {
    start_date: '',
    target_date: '',
    progress: 0,
    status: ProjectMilestoneStatus.BELUM_MULAI,
    materials: [],
    service_unit_price: 0,
    service_unit: '',
    service_volume: undefined,
  };

  if (idx === -1) {
    return { cleanNotes: raw.trim(), meta: defaultMeta };
  }

  const cleanNotes = raw.slice(0, idx).trim();
  const jsonPart = raw.slice(idx + RAB_META_MARKER.length).trim();

  try {
    const parsed = JSON.parse(jsonPart);
    if (!parsed || typeof parsed !== 'object') {
      return { cleanNotes, meta: defaultMeta };
    }
    const rawProgress = Number(parsed.progress ?? 0);
    const progress = Number.isNaN(rawProgress)
      ? 0
      : Math.min(100, Math.max(0, Math.round(rawProgress)));

    let status = Object.values(ProjectMilestoneStatus).includes(parsed.status)
      ? (parsed.status as ProjectMilestoneStatus)
      : ProjectMilestoneStatus.BELUM_MULAI;

    if (progress >= 100) {
      status = ProjectMilestoneStatus.SELESAI;
    } else if (progress > 0 && status === ProjectMilestoneStatus.BELUM_MULAI) {
      status = ProjectMilestoneStatus.BERJALAN;
    }

    const rawServicePrice = Number(parsed.service_unit_price ?? 0);
    const serviceUnitPrice =
      Number.isNaN(rawServicePrice) || rawServicePrice < 0 ? 0 : rawServicePrice;

    const serviceUnit =
      typeof parsed.service_unit === 'string' ? parsed.service_unit.trim() : '';

    const rawServiceVol = Number(parsed.service_volume ?? 0);
    const serviceVolume =
      !Number.isNaN(rawServiceVol) && rawServiceVol > 0 ? rawServiceVol : undefined;

    return {
      cleanNotes,
      meta: {
        start_date: typeof parsed.start_date === 'string' ? parsed.start_date : '',
        target_date: typeof parsed.target_date === 'string' ? parsed.target_date : '',
        progress,
        status,
        materials: sanitizeRabMaterials(parsed.materials),
        service_unit_price: serviceUnitPrice,
        service_unit: serviceUnit,
        service_volume: serviceVolume,
      },
    };
  } catch {
    return { cleanNotes, meta: defaultMeta };
  }
}

export function serializeRabTimelineMeta(
  cleanNotes: string,
  meta: RabTimelineMeta
): string {
  const trimmedNotes = cleanNotes.trim();
  const normalizedProgress = Math.min(100, Math.max(0, Math.round(meta.progress || 0)));
  const normalizedStatus =
    normalizedProgress >= 100
      ? ProjectMilestoneStatus.SELESAI
      : normalizedProgress > 0 && meta.status === ProjectMilestoneStatus.BELUM_MULAI
        ? ProjectMilestoneStatus.BERJALAN
        : meta.status;
  const cleanMaterials = sanitizeRabMaterials(meta.materials);
  const serviceUnitPrice = Math.max(0, Number(meta.service_unit_price || 0));
  const serviceUnit = (meta.service_unit || '').trim();
  const serviceVolume =
    meta.service_volume !== undefined && Number(meta.service_volume) > 0
      ? Number(meta.service_volume)
      : undefined;

  const hasCustomMeta =
    Boolean(meta.start_date) ||
    Boolean(meta.target_date) ||
    normalizedProgress > 0 ||
    normalizedStatus !== ProjectMilestoneStatus.BELUM_MULAI ||
    cleanMaterials.length > 0 ||
    serviceUnitPrice > 0 ||
    Boolean(serviceUnit) ||
    serviceVolume !== undefined;

  if (!hasCustomMeta) {
    return trimmedNotes;
  }

  const serialized = JSON.stringify({
    start_date: meta.start_date || '',
    target_date: meta.target_date || '',
    progress: normalizedProgress,
    status: normalizedStatus,
    ...(cleanMaterials.length > 0 ? { materials: cleanMaterials } : {}),
    ...(serviceUnitPrice > 0 ? { service_unit_price: serviceUnitPrice } : {}),
    ...(serviceUnit ? { service_unit: serviceUnit } : {}),
    ...(serviceVolume !== undefined ? { service_volume: serviceVolume } : {}),
  });

  return trimmedNotes
    ? `${trimmedNotes}\n\n${RAB_META_MARKER}\n${serialized}`
    : `${RAB_META_MARKER}\n${serialized}`;
}

export function computeWeightedRabProgress(rabItems: ProjectRabItem[]): {
  weightedPct: number;
  completedCount: number;
  totalCount: number;
  hasItems: boolean;
} {
  if (!rabItems || rabItems.length === 0) {
    return { weightedPct: 0, completedCount: 0, totalCount: 0, hasItems: false };
  }

  const totalRab = rabItems.reduce((sum, item) => sum + Math.max(0, Number(item.total_price || 0)), 0);
  let completedCount = 0;
  let weightedSum = 0;

  for (const item of rabItems) {
    const { meta } = parseRabTimelineMeta(item.notes);
    const itemPct =
      meta.status === ProjectMilestoneStatus.SELESAI ? 100 : Math.min(100, Math.max(0, meta.progress));
    if (itemPct >= 100 || meta.status === ProjectMilestoneStatus.SELESAI) {
      completedCount += 1;
    }

    if (totalRab > 0) {
      const weight = Math.max(0, Number(item.total_price || 0)) / totalRab;
      weightedSum += weight * itemPct;
    } else {
      weightedSum += itemPct / rabItems.length;
    }
  }

  return {
    weightedPct: Math.min(100, Math.max(0, Math.round(weightedSum))),
    completedCount,
    totalCount: rabItems.length,
    hasItems: true,
  };
}

export function parseProjectTimelineData(description: string | null | undefined): {
  notes: string;
  milestones: ProjectMilestone[];
} {
  const raw = description || '';
  const idx = raw.indexOf(MILESTONE_MARKER);
  if (idx === -1) {
    return { notes: raw.trim(), milestones: [] };
  }

  const notes = raw.slice(0, idx).trim();
  const jsonPart = raw.slice(idx + MILESTONE_MARKER.length).trim();

  try {
    const parsed = JSON.parse(jsonPart);
    if (!Array.isArray(parsed)) {
      return { notes, milestones: [] };
    }
    const milestones: ProjectMilestone[] = parsed
      .filter((item) => item && typeof item === 'object' && typeof item.title === 'string')
      .map((item) => ({
        id: String(item.id || `${Date.now()}-${Math.random()}`),
        title: String(item.title),
        start_date: typeof item.start_date === 'string' ? item.start_date : '',
        target_date: typeof item.target_date === 'string' ? item.target_date : '',
        status: Object.values(ProjectMilestoneStatus).includes(item.status)
          ? (item.status as ProjectMilestoneStatus)
          : ProjectMilestoneStatus.BELUM_MULAI,
        notes: typeof item.notes === 'string' ? item.notes : '',
      }));
    return { notes, milestones };
  } catch {
    return { notes, milestones: [] };
  }
}

export function serializeProjectTimelineData(
  notes: string,
  milestones: ProjectMilestone[]
): string {
  const cleanNotes = notes.trim();
  if (!milestones || milestones.length === 0) {
    return cleanNotes;
  }
  const serialized = JSON.stringify(milestones);
  return cleanNotes
    ? `${cleanNotes}\n\n${MILESTONE_MARKER}\n${serialized}`
    : `${MILESTONE_MARKER}\n${serialized}`;
}

export interface ProjectScheduleSummary {
  daysRemaining: number | null;
  totalDurationDays: number | null;
  elapsedPct: number;
  isOverdue: boolean;
  scheduleLabel: string;
  tone: 'emerald' | 'red' | 'amber' | 'blue' | 'slate';
}

function parseDateMidnight(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const clean = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
  const ms = new Date(`${clean}T00:00:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function getProjectScheduleSummary(project: Project): ProjectScheduleSummary {
  const todayMs = parseDateMidnight(todayISODate()) || Date.now();
  const startMs = parseDateMidnight(project.start_date);
  const deadlineMs = parseDateMidnight(project.deadline);
  const dayMs = 1000 * 60 * 60 * 24;

  let totalDurationDays: number | null = null;
  let elapsedPct = 0;

  if (startMs !== null && deadlineMs !== null && deadlineMs >= startMs) {
    totalDurationDays = Math.max(1, Math.round((deadlineMs - startMs) / dayMs) + 1);
    const elapsedDays = Math.round((todayMs - startMs) / dayMs);
    elapsedPct = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDurationDays) * 100)));
  }

  if (project.status === ProjectStatus.SELESAI) {
    return {
      daysRemaining: deadlineMs !== null ? Math.round((deadlineMs - todayMs) / dayMs) : null,
      totalDurationDays,
      elapsedPct: 100,
      isOverdue: false,
      scheduleLabel: 'Proyek Selesai',
      tone: 'emerald',
    };
  }

  if (deadlineMs === null) {
    return {
      daysRemaining: null,
      totalDurationDays,
      elapsedPct,
      isOverdue: false,
      scheduleLabel: 'Belum ada deadline',
      tone: 'slate',
    };
  }

  const daysRemaining = Math.round((deadlineMs - todayMs) / dayMs);

  if (daysRemaining < 0) {
    return {
      daysRemaining,
      totalDurationDays,
      elapsedPct: 100,
      isOverdue: true,
      scheduleLabel: `Terlambat ${Math.abs(daysRemaining)} hari`,
      tone: 'red',
    };
  }

  if (daysRemaining === 0) {
    return {
      daysRemaining: 0,
      totalDurationDays,
      elapsedPct: 100,
      isOverdue: false,
      scheduleLabel: 'Deadline hari ini',
      tone: 'amber',
    };
  }

  if (daysRemaining <= 7) {
    return {
      daysRemaining,
      totalDurationDays,
      elapsedPct,
      isOverdue: false,
      scheduleLabel: `${daysRemaining} hari tersisa`,
      tone: 'amber',
    };
  }

  return {
    daysRemaining,
    totalDurationDays,
    elapsedPct,
    isOverdue: false,
    scheduleLabel: `${daysRemaining} hari tersisa`,
    tone: project.status === ProjectStatus.TERTUNDA ? 'amber' : 'blue',
  };
}
