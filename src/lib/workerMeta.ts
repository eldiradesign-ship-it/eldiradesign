import {
  AttendanceStatus,
  WorkerAttendanceEntry,
  WorkerPaymentStatus,
  WorkerType,
} from '../types/database';

const WORKER_META_MARKER = '<!--KONSTRUKTRACK_WORKER_META-->';

export interface BoronganWorkerMeta {
  worker_type: WorkerType.BORONGAN;
  rab_item_id: string | null;
  item_name: string;
  volume: number;
  unit: string;
  unit_rate: number;
}

export interface HarianWorkerMeta {
  worker_type: WorkerType.HARIAN;
  daily_rate: number;
  attendance: WorkerAttendanceEntry[];
}

export type WorkerMeta = BoronganWorkerMeta | HarianWorkerMeta;

function sanitizeAttendance(raw: unknown): WorkerAttendanceEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((entry) => entry && typeof entry === 'object' && typeof (entry as { date?: unknown }).date === 'string')
    .map((entry) => {
      const obj = entry as Record<string, unknown>;
      const status = Object.values(AttendanceStatus).includes(obj.status as AttendanceStatus)
        ? (obj.status as AttendanceStatus)
        : AttendanceStatus.HADIR;
      const overtime = Number(obj.overtime_pay ?? 0);
      return {
        id: String(obj.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`),
        date: String(obj.date || ''),
        status,
        overtime_pay: Number.isNaN(overtime) || overtime < 0 ? 0 : overtime,
        notes: typeof obj.notes === 'string' ? obj.notes : '',
      };
    })
    .filter((entry) => entry.date.length > 0)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function parseWorkerMeta(
  workScope: string | null | undefined,
  fallbackContractValue = 0
): {
  cleanScope: string;
  meta: WorkerMeta;
} {
  const raw = workScope || '';
  const idx = raw.indexOf(WORKER_META_MARKER);

  if (idx === -1) {
    const cleanScope = raw.trim();
    return {
      cleanScope,
      meta: {
        worker_type: WorkerType.BORONGAN,
        rab_item_id: null,
        item_name: cleanScope || 'Pekerjaan Borongan',
        volume: 1,
        unit: 'ls',
        unit_rate: Math.max(0, Number(fallbackContractValue || 0)),
      },
    };
  }

  const cleanScope = raw.slice(0, idx).trim();
  const jsonPart = raw.slice(idx + WORKER_META_MARKER.length).trim();

  try {
    const parsed = JSON.parse(jsonPart) as Record<string, unknown>;
    if (parsed && parsed.worker_type === WorkerType.HARIAN) {
      const dailyRate = Number(parsed.daily_rate ?? 0);
      return {
        cleanScope,
        meta: {
          worker_type: WorkerType.HARIAN,
          daily_rate: Number.isNaN(dailyRate) || dailyRate < 0 ? 0 : dailyRate,
          attendance: sanitizeAttendance(parsed.attendance),
        },
      };
    }

    const vol = Number(parsed?.volume ?? 1);
    const rate = Number(parsed?.unit_rate ?? fallbackContractValue);
    return {
      cleanScope,
      meta: {
        worker_type: WorkerType.BORONGAN,
        rab_item_id:
          typeof parsed?.rab_item_id === 'string' && parsed.rab_item_id
            ? parsed.rab_item_id
            : null,
        item_name:
          typeof parsed?.item_name === 'string' && parsed.item_name.trim()
            ? parsed.item_name.trim()
            : cleanScope || 'Pekerjaan Borongan',
        volume: Number.isNaN(vol) || vol <= 0 ? 1 : vol,
        unit:
          typeof parsed?.unit === 'string' && parsed.unit.trim() ? parsed.unit.trim() : 'ls',
        unit_rate: Number.isNaN(rate) || rate < 0 ? Math.max(0, fallbackContractValue) : rate,
      },
    };
  } catch {
    return {
      cleanScope,
      meta: {
        worker_type: WorkerType.BORONGAN,
        rab_item_id: null,
        item_name: cleanScope || 'Pekerjaan Borongan',
        volume: 1,
        unit: 'ls',
        unit_rate: Math.max(0, Number(fallbackContractValue || 0)),
      },
    };
  }
}

export function serializeWorkerMeta(cleanScope: string, meta: WorkerMeta): string {
  const trimmedScope = cleanScope.trim();
  const payload =
    meta.worker_type === WorkerType.HARIAN
      ? {
          worker_type: WorkerType.HARIAN,
          daily_rate: Math.max(0, Number(meta.daily_rate || 0)),
          attendance: sanitizeAttendance(meta.attendance),
        }
      : {
          worker_type: WorkerType.BORONGAN,
          rab_item_id: meta.rab_item_id || null,
          item_name: meta.item_name.trim() || trimmedScope,
          volume: Math.max(0.01, Number(meta.volume || 1)),
          unit: meta.unit.trim() || 'ls',
          unit_rate: Math.max(0, Number(meta.unit_rate || 0)),
        };

  const serialized = JSON.stringify(payload);
  return trimmedScope
    ? `${trimmedScope}\n\n${WORKER_META_MARKER}\n${serialized}`
    : `${WORKER_META_MARKER}\n${serialized}`;
}

export function computeAttendanceWage(
  dailyRate: number,
  entry: Pick<WorkerAttendanceEntry, 'status' | 'overtime_pay'>
): number {
  const rate = Math.max(0, Number(dailyRate || 0));
  switch (entry.status) {
    case AttendanceStatus.HADIR:
      return rate;
    case AttendanceStatus.SETENGAH_HARI:
      return Math.round(rate * 0.5);
    case AttendanceStatus.LEMBUR:
      return rate + Math.max(0, Number(entry.overtime_pay || 0));
    case AttendanceStatus.TIDAK_HADIR:
    default:
      return 0;
  }
}

export function computeTotalHarianWages(
  dailyRate: number,
  attendance: WorkerAttendanceEntry[]
): number {
  return attendance.reduce((sum, entry) => sum + computeAttendanceWage(dailyRate, entry), 0);
}

export function summarizeHarianAttendance(attendance: WorkerAttendanceEntry[]): {
  hadir: number;
  setengahHari: number;
  lembur: number;
  tidakHadir: number;
  effectiveDays: number;
} {
  let hadir = 0;
  let setengahHari = 0;
  let lembur = 0;
  let tidakHadir = 0;
  let effectiveDays = 0;

  for (const item of attendance) {
    if (item.status === AttendanceStatus.HADIR) {
      hadir += 1;
      effectiveDays += 1;
    } else if (item.status === AttendanceStatus.SETENGAH_HARI) {
      setengahHari += 1;
      effectiveDays += 0.5;
    } else if (item.status === AttendanceStatus.LEMBUR) {
      lembur += 1;
      effectiveDays += 1;
    } else {
      tidakHadir += 1;
    }
  }

  return { hadir, setengahHari, lembur, tidakHadir, effectiveDays };
}

export function deriveWorkerPaymentStatus(
  totalDue: number,
  totalPaid: number
): WorkerPaymentStatus {
  if (totalPaid <= 0) return WorkerPaymentStatus.BELUM_BAYAR;
  if (totalDue > 0 && totalPaid >= totalDue) return WorkerPaymentStatus.LUNAS;
  if (totalDue === 0 && totalPaid > 0) return WorkerPaymentStatus.LUNAS;
  return WorkerPaymentStatus.DP_TERMIN;
}
