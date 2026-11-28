import { normalizeCatalogKey } from './catalog';
import { parseRabTimelineMeta } from './timeline';
import {
  MaterialUsage,
  Project,
  ProjectRabItem,
  ProjectStatus,
  WarehouseStock,
} from '../types/database';

export type LowStockRuleMode = 'percentage' | 'quantity';

export interface LowStockRuleConfig {
  mode: LowStockRuleMode;
  thresholdPct: number;
  bufferQty: number;
  includeInactiveFallback: boolean;
}

export const DEFAULT_LOW_STOCK_RULE_CONFIG: LowStockRuleConfig = {
  mode: 'percentage',
  thresholdPct: 100,
  bufferQty: 0,
  includeInactiveFallback: false,
};

const LOW_STOCK_CONFIG_STORAGE_KEY = 'konstruktrack_low_stock_config_v1';

export function loadLowStockRuleConfig(): LowStockRuleConfig {
  if (typeof window === 'undefined') return DEFAULT_LOW_STOCK_RULE_CONFIG;
  try {
    const raw = window.localStorage.getItem(LOW_STOCK_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_LOW_STOCK_RULE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<LowStockRuleConfig>;
    const mode: LowStockRuleMode =
      parsed.mode === 'quantity' ? 'quantity' : 'percentage';
    const thresholdPct =
      typeof parsed.thresholdPct === 'number' && !Number.isNaN(parsed.thresholdPct)
        ? Math.max(1, Math.min(500, parsed.thresholdPct))
        : 100;
    const bufferQty =
      typeof parsed.bufferQty === 'number' && !Number.isNaN(parsed.bufferQty)
        ? Math.max(0, parsed.bufferQty)
        : 0;
    const includeInactiveFallback = Boolean(parsed.includeInactiveFallback);
    return {
      mode,
      thresholdPct,
      bufferQty,
      includeInactiveFallback,
    };
  } catch {
    return DEFAULT_LOW_STOCK_RULE_CONFIG;
  }
}

export function saveLowStockRuleConfig(config: LowStockRuleConfig): LowStockRuleConfig {
  const sanitized: LowStockRuleConfig = {
    mode: config.mode === 'quantity' ? 'quantity' : 'percentage',
    thresholdPct: Math.max(1, Math.min(500, Number(config.thresholdPct) || 100)),
    bufferQty: Math.max(0, Number(config.bufferQty) || 0),
    includeInactiveFallback: Boolean(config.includeInactiveFallback),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOW_STOCK_CONFIG_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return sanitized;
}

export interface StockNeedEvaluation {
  grossRabNeed: number;
  usedQty: number;
  remainingNeed: number;
  projectCount: number;
  projectNames: string[];
  requiredThresholdQty: number;
  fulfillmentPct: number | null; // null if remainingNeed === 0
  differenceQty: number; // stock.quantity - remainingNeed
  isLow: boolean;
  reason: 'project_shortage' | 'manual_min_stock' | 'covered' | 'no_project_need';
}

export interface UnstockedProjectMaterialNeed {
  name: string;
  unit: string;
  grossRabNeed: number;
  usedQty: number;
  remainingNeed: number;
  projectNames: string[];
}

export interface WarehouseNeedsAnalysis {
  byStockId: Map<string, StockNeedEvaluation>;
  lowStockCount: number;
  unstockedNeeds: UnstockedProjectMaterialNeed[];
}

interface AggregatedProjectNeed {
  displayName: string;
  unit: string;
  grossRabNeed: number;
  usedQty: number;
  projectIds: Set<string>;
}

export function analyzeWarehouseAgainstProjectNeeds(
  warehouseStock: WarehouseStock[],
  projects: Project[],
  allRabItems: ProjectRabItem[],
  materialUsage: MaterialUsage[],
  config: LowStockRuleConfig
): WarehouseNeedsAnalysis {
  const activeProjectMap = new Map<string, Project>();
  for (const p of projects) {
    if (p.status !== ProjectStatus.SELESAI) {
      activeProjectMap.set(p.id, p);
    }
  }

  // Group project RAB needs by normalized material name
  const needsByNameKey = new Map<string, AggregatedProjectNeed>();

  for (const rab of allRabItems) {
    if (!activeProjectMap.has(rab.project_id)) continue;
    const { meta } = parseRabTimelineMeta(rab.notes);
    for (const mat of meta.materials || []) {
      const nameKey = normalizeCatalogKey(mat.name);
      if (!nameKey) continue;
      const qty = Math.max(0, Number(mat.quantity || 0));
      if (qty <= 0) continue;

      const existing = needsByNameKey.get(nameKey);
      if (existing) {
        existing.grossRabNeed += qty;
        existing.projectIds.add(rab.project_id);
      } else {
        needsByNameKey.set(nameKey, {
          displayName: mat.name.trim(),
          unit: mat.unit.trim() || 'pcs',
          grossRabNeed: qty,
          usedQty: 0,
          projectIds: new Set([rab.project_id]),
        });
      }
    }
  }

  // Subtract already-taken material usage on those active projects
  for (const usage of materialUsage) {
    if (!activeProjectMap.has(usage.project_id)) continue;
    const nameKey = normalizeCatalogKey(usage.item_name);
    if (!nameKey) continue;
    const entry = needsByNameKey.get(nameKey);
    if (entry) {
      entry.usedQty += Math.max(0, Number(usage.quantity || 0));
    }
  }

  const stockNameKeys = new Set<string>();
  const byStockId = new Map<string, StockNeedEvaluation>();
  let lowStockCount = 0;

  for (const stock of warehouseStock) {
    const nameKey = normalizeCatalogKey(stock.item_name);
    stockNameKeys.add(nameKey);

    const stockQty = Math.max(0, Number(stock.quantity || 0));
    const manualMin = Math.max(0, Number(stock.min_stock || 0));
    const agg = needsByNameKey.get(nameKey);

    const grossRabNeed = agg ? agg.grossRabNeed : 0;
    const usedQty = agg ? agg.usedQty : 0;
    const remainingNeed = Math.max(0, grossRabNeed - usedQty);
    const projectNames = agg
      ? Array.from(agg.projectIds)
          .map((id) => activeProjectMap.get(id)?.name || '')
          .filter(Boolean)
      : [];

    if (remainingNeed > 0) {
      const requiredThresholdQty =
        config.mode === 'percentage'
          ? (remainingNeed * Math.max(1, config.thresholdPct)) / 100
          : remainingNeed + Math.max(0, config.bufferQty);

      const fulfillmentPct = (stockQty / remainingNeed) * 100;
      const differenceQty = stockQty - remainingNeed;
      const isLow = stockQty <= 0 || stockQty < requiredThresholdQty;

      if (isLow) lowStockCount += 1;

      byStockId.set(stock.id, {
        grossRabNeed,
        usedQty,
        remainingNeed,
        projectCount: projectNames.length,
        projectNames,
        requiredThresholdQty,
        fulfillmentPct,
        differenceQty,
        isLow,
        reason: isLow ? 'project_shortage' : 'covered',
      });
    } else {
      const isLow = config.includeInactiveFallback && stockQty <= manualMin;
      if (isLow) lowStockCount += 1;

      byStockId.set(stock.id, {
        grossRabNeed,
        usedQty,
        remainingNeed: 0,
        projectCount: projectNames.length,
        projectNames,
        requiredThresholdQty: config.includeInactiveFallback ? manualMin : 0,
        fulfillmentPct: null,
        differenceQty: stockQty,
        isLow,
        reason: isLow ? 'manual_min_stock' : 'no_project_need',
      });
    }
  }

  // Materials needed in active projects' RAB that are not yet in warehouse_stock at all
  const unstockedNeeds: UnstockedProjectMaterialNeed[] = [];
  for (const [nameKey, agg] of needsByNameKey.entries()) {
    if (stockNameKeys.has(nameKey)) continue;
    const remainingNeed = Math.max(0, agg.grossRabNeed - agg.usedQty);
    if (remainingNeed <= 0) continue;
    const projectNames = Array.from(agg.projectIds)
      .map((id) => activeProjectMap.get(id)?.name || '')
      .filter(Boolean);
    unstockedNeeds.push({
      name: agg.displayName,
      unit: agg.unit,
      grossRabNeed: agg.grossRabNeed,
      usedQty: agg.usedQty,
      remainingNeed,
      projectNames,
    });
  }

  unstockedNeeds.sort((a, b) => b.remainingNeed - a.remainingNeed);

  return {
    byStockId,
    lowStockCount: lowStockCount + unstockedNeeds.length,
    unstockedNeeds,
  };
}
