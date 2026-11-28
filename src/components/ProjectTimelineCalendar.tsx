import React, { useMemo, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { formatDateID, formatNumber, formatRupiah, todayISODate } from '../lib/format';
import { parseRabTimelineMeta, RabTimelineMeta } from '../lib/timeline';
import {
  Project,
  ProjectMilestone,
  ProjectMilestoneStatus,
  ProjectRabItem,
} from '../types/database';

interface ProjectTimelineCalendarProps {
  project: Project;
  rabItems: ProjectRabItem[];
  milestones: ProjectMilestone[];
  totalRab: number;
  onUpdateRabTimeline: (item: ProjectRabItem, patch: Partial<RabTimelineMeta>) => Promise<void>;
  onOpenRabTab: () => void;
}

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function toISODateLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getInitialMonthDate(project: Project, rabItems: ProjectRabItem[]): Date {
  const candidates: string[] = [];
  if (project.start_date) candidates.push(project.start_date);
  for (const item of rabItems) {
    const { meta } = parseRabTimelineMeta(item.notes);
    if (meta.start_date) candidates.push(meta.start_date);
    else if (meta.target_date) candidates.push(meta.target_date);
  }
  if (project.deadline) candidates.push(project.deadline);

  const first = candidates[0] || todayISODate();
  const parsed = new Date(`${first.split('T')[0]}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
}

export function ProjectTimelineCalendar({
  project,
  rabItems,
  milestones,
  totalRab,
  onUpdateRabTimeline,
  onOpenRabTab,
}: ProjectTimelineCalendarProps) {
  const [currentMonth, setCurrentMonth] = useState<Date>(() =>
    getInitialMonthDate(project, rabItems)
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [dayModalIso, setDayModalIso] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const todayIso = todayISODate();

  const parsedRabItems = useMemo(() => {
    return rabItems.map((item) => {
      const { cleanNotes, meta } = parseRabTimelineMeta(item.notes);
      const start = meta.start_date || meta.target_date;
      const end = meta.target_date || meta.start_date;
      const normalizedStart = start && end && start > end ? end : start;
      const normalizedEnd = start && end && start > end ? start : end;
      return {
        item,
        cleanNotes,
        meta,
        rangeStart: normalizedStart,
        rangeEnd: normalizedEnd,
      };
    });
  }, [rabItems]);

  const unscheduledRabItems = useMemo(
    () => parsedRabItems.filter((r) => !r.rangeStart && !r.rangeEnd),
    [parsedRabItems]
  );

  const calendarDays = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const lastOfMonth = new Date(year, month + 1, 0);

    // Convert JS getDay() (0=Sun..6=Sat) to Monday-first (0=Mon..6=Sun)
    const startWeekday = (firstOfMonth.getDay() + 6) % 7;
    const totalDaysInMonth = lastOfMonth.getDate();

    const cells: Array<{ date: Date; iso: string; inCurrentMonth: boolean }> = [];

    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      cells.push({ date: d, iso: toISODateLocal(d), inCurrentMonth: false });
    }

    for (let day = 1; day <= totalDaysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({ date: d, iso: toISODateLocal(d), inCurrentMonth: true });
    }

    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const trailing = 7 - remainder;
      for (let i = 1; i <= trailing; i++) {
        const d = new Date(year, month + 1, i);
        cells.push({ date: d, iso: toISODateLocal(d), inCurrentMonth: false });
      }
    }

    return cells;
  }, [currentMonth]);

  const monthLabel = useMemo(() => {
    return new Intl.DateTimeFormat('id-ID', {
      month: 'long',
      year: 'numeric',
    }).format(currentMonth);
  }, [currentMonth]);

  const selectedEntry = useMemo(
    () => parsedRabItems.find((r) => r.item.id === selectedItemId) || null,
    [parsedRabItems, selectedItemId]
  );

  const [editMetaForm, setEditMetaForm] = useState<RabTimelineMeta>({
    start_date: '',
    target_date: '',
    progress: 0,
    status: ProjectMilestoneStatus.BELUM_MULAI,
  });

  const openEditRabItemModal = (item: ProjectRabItem) => {
    const { meta } = parseRabTimelineMeta(item.notes);
    setEditMetaForm({ ...meta });
    setSelectedItemId(item.id);
    setDayModalIso(null);
  };

  const handleSaveModalMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    setSavingItem(true);
    try {
      await onUpdateRabTimeline(selectedEntry.item, editMetaForm);
      setSelectedItemId(null);
    } finally {
      setSavingItem(false);
    }
  };

  const getItemsForDay = (iso: string) => {
    const matchingRab = parsedRabItems.filter(
      (r) => r.rangeStart && r.rangeEnd && iso >= r.rangeStart && iso <= r.rangeEnd
    );
    const matchingMilestones = milestones.filter((m) => {
      const start = m.start_date || m.target_date;
      const end = m.target_date || m.start_date;
      if (!start && !end) return false;
      const s = start <= end ? start : end;
      const e = start <= end ? end : start;
      return iso >= s && iso <= e;
    });
    return { matchingRab, matchingMilestones };
  };

  const dayModalData = useMemo(() => {
    if (!dayModalIso) return null;
    return {
      iso: dayModalIso,
      ...getItemsForDay(dayModalIso),
    };
  }, [dayModalIso, parsedRabItems, milestones]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {/* Calendar Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 bg-slate-50/70">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCurrentMonth(
                  new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1)
                )
              }
              aria-label="Bulan sebelumnya"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h4 className="text-sm font-bold text-slate-900 min-w-[140px] text-center capitalize">
              {monthLabel}
            </h4>
            <button
              type="button"
              onClick={() =>
                setCurrentMonth(
                  new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1)
                )
              }
              aria-label="Bulan berikutnya"
              className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
              }}
              className="ml-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Hari Ini
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-slate-200 border border-slate-300" />
              Belum Mulai
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-blue-100 border border-blue-300" />
              Berjalan
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-emerald-100 border border-emerald-300" />
              Selesai
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-red-100 border border-red-300" />
              Deadline Proyek
            </span>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
          {WEEKDAYS.map((day) => (
            <div key={day} className="py-2.5 border-r last:border-r-0 border-slate-200">
              {day}
            </div>
          ))}
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7">
          {calendarDays.map((cell) => {
            const { matchingRab, matchingMilestones } = getItemsForDay(cell.iso);
            const isToday = cell.iso === todayIso;
            const isProjectStart = project.start_date === cell.iso;
            const isProjectDeadline = project.deadline === cell.iso;
            const totalEvents = matchingRab.length + matchingMilestones.length;
            const visibleRab = matchingRab.slice(0, 3);
            const overflowCount = Math.max(0, totalEvents - visibleRab.length);

            return (
              <div
                key={cell.iso}
                className={`min-h-[116px] border-b border-r last:border-r-0 border-slate-100 p-1.5 flex flex-col gap-1 ${
                  cell.inCurrentMonth ? 'bg-white' : 'bg-slate-50/60 text-slate-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1 px-0.5">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-mono tabular-nums ${
                      isToday
                        ? 'bg-blue-700 text-white font-bold'
                        : cell.inCurrentMonth
                          ? 'text-slate-800 font-medium'
                          : 'text-slate-400'
                    }`}
                  >
                    {cell.date.getDate()}
                  </span>

                  <div className="flex items-center gap-1 overflow-hidden">
                    {isProjectStart && (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800 whitespace-nowrap">
                        Mulai
                      </span>
                    )}
                    {isProjectDeadline && (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 whitespace-nowrap">
                        Deadline
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1 flex-1">
                  {visibleRab.map(({ item, meta }) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => openEditRabItemModal(item)}
                      title={`${item.item_name} (${meta.status} · ${meta.progress}%)`}
                      className={`w-full text-left rounded border px-1.5 py-1 text-[11px] leading-tight truncate cursor-pointer transition-opacity hover:opacity-90 ${
                        meta.status === ProjectMilestoneStatus.SELESAI
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : meta.status === ProjectMilestoneStatus.BERJALAN
                            ? 'border-blue-200 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-slate-100 text-slate-700'
                      }`}
                    >
                      <span className="font-medium">{item.item_name}</span>{' '}
                      <span className="font-mono text-[10px] opacity-80">({meta.progress}%)</span>
                    </button>
                  ))}

                  {overflowCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setDayModalIso(cell.iso)}
                      className="w-full text-left px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:underline cursor-pointer"
                    >
                      +{overflowCount} agenda lainnya
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Unscheduled RAB Items Helper */}
      {unscheduledRabItems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              <Calendar className="h-4 w-4 text-amber-700" />
              <span>
                {unscheduledRabItems.length} Item RAB belum memiliki tanggal jadwal di kalender:
              </span>
            </div>
            {rabItems.length === 0 && (
              <button
                type="button"
                onClick={onOpenRabTab}
                className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
              >
                Buka Item &amp; RAB
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {unscheduledRabItems.map(({ item, meta }) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openEditRabItemModal(item)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-amber-50 cursor-pointer"
              >
                <span>{item.item_name}</span>
                <span className="text-[11px] font-mono text-slate-500">({meta.progress}%)</span>
                <span className="text-[11px] text-blue-700 font-semibold">· Atur Tanggal</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Modal Day Overflow */}
      {dayModalData && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h4 className="text-sm font-semibold text-slate-900">
                Agenda Tanggal {formatDateID(dayModalData.iso)}
              </h4>
              <button
                type="button"
                onClick={() => setDayModalIso(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {dayModalData.matchingRab.map(({ item, meta }) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => openEditRabItemModal(item)}
                  className="w-full text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{item.item_name}</span>
                    <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                      {meta.progress}%
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {item.category} · {meta.status} · {formatDateID(meta.start_date)} –{' '}
                    {formatDateID(meta.target_date)}
                  </p>
                </button>
              ))}
              {dayModalData.matchingMilestones.map((m) => (
                <div key={m.id} className="rounded-lg border border-slate-200 p-3 bg-slate-50">
                  <p className="text-sm font-semibold text-slate-900">{m.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tahapan Tambahan · {m.status}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Quick Edit Schedule & Progress for Selected RAB Item */}
      {selectedEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  {selectedEntry.item.category} · Bobot{' '}
                  {totalRab > 0
                    ? ((Number(selectedEntry.item.total_price || 0) / totalRab) * 100).toFixed(1)
                    : (100 / Math.max(1, rabItems.length)).toFixed(1)}
                  %
                </p>
                <h4 className="text-sm font-semibold text-slate-900 mt-0.5">
                  {selectedEntry.item.item_name}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  {formatNumber(selectedEntry.item.volume)} {selectedEntry.item.unit} ·{' '}
                  {formatRupiah(selectedEntry.item.total_price)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItemId(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveModalMeta} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={editMetaForm.start_date}
                    onChange={(e) =>
                      setEditMetaForm({ ...editMetaForm, start_date: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Selesai
                  </label>
                  <input
                    type="date"
                    value={editMetaForm.target_date}
                    onChange={(e) =>
                      setEditMetaForm({ ...editMetaForm, target_date: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Status Item Pekerjaan
                </label>
                <select
                  value={editMetaForm.status}
                  onChange={(e) => {
                    const nextStatus = e.target.value as ProjectMilestoneStatus;
                    setEditMetaForm({
                      ...editMetaForm,
                      status: nextStatus,
                      progress:
                        nextStatus === ProjectMilestoneStatus.SELESAI
                          ? 100
                          : nextStatus === ProjectMilestoneStatus.BELUM_MULAI
                            ? 0
                            : editMetaForm.progress === 0 || editMetaForm.progress === 100
                              ? 50
                              : editMetaForm.progress,
                    });
                  }}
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
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    Progress Item (%)
                  </label>
                  <span className="text-xs font-mono font-bold text-blue-700 tabular-nums">
                    {editMetaForm.progress}%
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={editMetaForm.progress}
                  onChange={(e) => {
                    const p = parseInt(e.target.value, 10) || 0;
                    setEditMetaForm({
                      ...editMetaForm,
                      progress: p,
                      status:
                        p >= 100
                          ? ProjectMilestoneStatus.SELESAI
                          : p <= 0
                            ? ProjectMilestoneStatus.BELUM_MULAI
                            : ProjectMilestoneStatus.BERJALAN,
                    });
                  }}
                  className="w-full accent-blue-700"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[0, 25, 50, 75, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setEditMetaForm({
                          ...editMetaForm,
                          progress: preset,
                          status:
                            preset === 100
                              ? ProjectMilestoneStatus.SELESAI
                              : preset === 0
                                ? ProjectMilestoneStatus.BELUM_MULAI
                                : ProjectMilestoneStatus.BERJALAN,
                        })
                      }
                      className={`rounded-md border px-2 py-1 text-[11px] font-mono font-medium cursor-pointer ${
                        editMetaForm.progress === preset
                          ? 'border-blue-700 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSelectedItemId(null)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingItem}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {savingItem ? 'Menyimpan...' : 'Simpan Jadwal & Progress'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
