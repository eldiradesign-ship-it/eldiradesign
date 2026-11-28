const CUSTOM_MATERIAL_CATEGORIES_KEY = 'konstruktrack_custom_material_categories_v1';
const CUSTOM_RAB_CATEGORIES_KEY = 'konstruktrack_custom_rab_categories_v1';

export const DEFAULT_MATERIAL_CATEGORIES = [
  'Material Bangunan',
  'Semen & Perekat',
  'Besi & Baja',
  'Pasir, Batu & Bata',
  'Kayu & Triplek',
  'Cat & Finishing',
  'Pipa & Sanitasi',
  'Listrik & Penerangan',
  'Atap & Plafon',
  'Material Umum',
  'Lainnya',
];

export const DEFAULT_RAB_WORK_CATEGORIES = [
  'Pekerjaan Persiapan',
  'Pekerjaan Tanah & Pondasi',
  'Pekerjaan Struktur',
  'Pekerjaan Dinding & Plesteran',
  'Pekerjaan Lantai & Keramik',
  'Pekerjaan Plafon & Atap',
  'Pekerjaan Pintu & Jendela',
  'Pekerjaan Listrik & Plumbing',
  'Pekerjaan Finishing & Cat',
  'Pekerjaan Interior & Furniture',
  'Umum',
];

export function normalizeCatalogKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function cleanCatalogLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function dedupeCatalogStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    if (!raw) continue;
    const cleaned = cleanCatalogLabel(raw);
    if (!cleaned) continue;
    const key = normalizeCatalogKey(cleaned);
    if (!seen.has(key)) {
      seen.set(key, cleaned);
    }
  }
  return Array.from(seen.values());
}

function readStoredStringList(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return dedupeCatalogStrings(
      parsed.filter((item): item is string => typeof item === 'string')
    );
  } catch {
    return [];
  }
}

function writeStoredStringList(storageKey: string, items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(dedupeCatalogStrings(items)));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCustomMaterialCategories(): string[] {
  // Also migrate any categories saved under the previous purchasing-only key
  const legacy = readStoredStringList('konstruktrack_custom_purchase_categories_v1');
  const current = readStoredStringList(CUSTOM_MATERIAL_CATEGORIES_KEY);
  return dedupeCatalogStrings([...current, ...legacy]);
}

export function saveCustomMaterialCategory(
  rawName: string,
  existingCategories: string[]
): { label: string; created: boolean } | null {
  const clean = cleanCatalogLabel(rawName);
  if (!clean) return null;
  const key = normalizeCatalogKey(clean);
  const existing = existingCategories.find((c) => normalizeCatalogKey(c) === key);
  if (existing) {
    return { label: existing, created: false };
  }
  const current = loadCustomMaterialCategories();
  writeStoredStringList(CUSTOM_MATERIAL_CATEGORIES_KEY, [...current, clean]);
  return { label: clean, created: true };
}

export function loadCustomRabCategories(): string[] {
  return readStoredStringList(CUSTOM_RAB_CATEGORIES_KEY);
}

export function saveCustomRabCategory(
  rawName: string,
  existingCategories: string[]
): { label: string; created: boolean } | null {
  const clean = cleanCatalogLabel(rawName);
  if (!clean) return null;
  const key = normalizeCatalogKey(clean);
  const existing = existingCategories.find((c) => normalizeCatalogKey(c) === key);
  if (existing) {
    return { label: existing, created: false };
  }
  const current = loadCustomRabCategories();
  writeStoredStringList(CUSTOM_RAB_CATEGORIES_KEY, [...current, clean]);
  return { label: clean, created: true };
}
