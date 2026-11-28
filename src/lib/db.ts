import { cleanCatalogLabel, normalizeCatalogKey } from './catalog';
import { todayISODate } from './format';
import { extractErrorMessage, getSupabaseClient } from './supabase';
import {
  MaterialUsage,
  ProductionMaterial,
  Project,
  ProjectRabItem,
  Purchase,
  PurchaseStatus,
  Supplier,
  WarehouseStock,
  WorkerPayment,
} from '../types/database';

export interface AppUser {
  id: string;
  email: string;
}

export interface AppSession {
  user: AppUser;
  mode: 'supabase' | 'local';
}

interface LocalDbStore {
  projects: Project[];
  project_rab_items: ProjectRabItem[];
  worker_payments: WorkerPayment[];
  suppliers: Supplier[];
  purchases: Purchase[];
  warehouse_stock: WarehouseStock[];
  material_usage: MaterialUsage[];
  production_materials: ProductionMaterial[];
}

interface LocalAuthAccount {
  id: string;
  email: string;
  salt: string;
  passwordHash: string;
}

const LOCAL_DB_KEY = 'konstruktrack_local_db_v1';
const LOCAL_USERS_KEY = 'konstruktrack_local_users_v1';
const LOCAL_SESSION_KEY = 'konstruktrack_local_session_v1';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function readLocalDb(): LocalDbStore {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalDbStore>;
      return {
        projects: parsed.projects || [],
        project_rab_items: parsed.project_rab_items || [],
        worker_payments: parsed.worker_payments || [],
        suppliers: parsed.suppliers || [],
        purchases: parsed.purchases || [],
        warehouse_stock: parsed.warehouse_stock || [],
        material_usage: parsed.material_usage || [],
        production_materials: parsed.production_materials || [],
      };
    }
  } catch {
    // Ignore corrupt local storage and reset cleanly
  }
  return {
    projects: [],
    project_rab_items: [],
    worker_payments: [],
    suppliers: [],
    purchases: [],
    warehouse_stock: [],
    material_usage: [],
    production_materials: [],
  };
}

function writeLocalDb(store: LocalDbStore): void {
  localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(store));
}

function readLocalUsers(): LocalAuthAccount[] {
  try {
    const raw = localStorage.getItem(LOCAL_USERS_KEY);
    return raw ? (JSON.parse(raw) as LocalAuthAccount[]) : [];
  } catch {
    return [];
  }
}

export function isSupabaseMode(): boolean {
  return getSupabaseClient() !== null;
}

// ============================================================================
// AUTHENTICATION (SUPABASE OR LOCAL MODE)
// ============================================================================

export async function getActiveSession(): Promise<AppSession | null> {
  const client = getSupabaseClient();
  if (client) {
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) return null;
    return {
      user: {
        id: data.session.user.id,
        email: data.session.user.email || data.session.user.id,
      },
      mode: 'supabase',
    };
  }

  try {
    const raw = sessionStorage.getItem(LOCAL_SESSION_KEY);
    if (!raw) return null;
    const user = JSON.parse(raw) as AppUser;
    if (!user?.id || !user?.email) return null;
    return { user, mode: 'local' };
  } catch {
    return null;
  }
}

export async function signInAccount(email: string, password: string): Promise<AppSession> {
  const client = getSupabaseClient();
  const cleanEmail = email.trim().toLowerCase();

  if (client) {
    const { data, error } = await client.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) throw error;
    return {
      user: {
        id: data.user.id,
        email: data.user.email || cleanEmail,
      },
      mode: 'supabase',
    };
  }

  // Local mode login
  const users = readLocalUsers();
  const existing = users.find((u) => u.email === cleanEmail);
  if (!existing) {
    throw new Error(
      'Akun tidak ditemukan di Mode Lokal browser ini. Jika ingin login dengan akun cloud dari komputer lain, hubungkan Supabase Cloud lewat "Pengaturan Koneksi" atau buka Link 1-Klik terlebih dahulu.'
    );
  }
  const hashed = await hashPassword(password, existing.salt);
  if (hashed !== existing.passwordHash) {
    throw new Error('Email atau kata sandi tidak sesuai.');
  }

  const user: AppUser = { id: existing.id, email: existing.email };
  sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
  return { user, mode: 'local' };
}

export async function signUpAccount(
  email: string,
  password: string
): Promise<{ session: AppSession | null; needsConfirmation: boolean }> {
  const client = getSupabaseClient();
  const cleanEmail = email.trim().toLowerCase();

  if (client) {
    const { data, error } = await client.auth.signUp({
      email: cleanEmail,
      password,
    });
    if (error) throw error;
    if (data.session && data.user) {
      return {
        session: {
          user: { id: data.user.id, email: data.user.email || cleanEmail },
          mode: 'supabase',
        },
        needsConfirmation: false,
      };
    }
    return { session: null, needsConfirmation: true };
  }

  // Local mode registration
  const users = readLocalUsers();
  if (users.some((u) => u.email === cleanEmail)) {
    throw new Error('Email sudah terdaftar di mode lokal. Silakan masuk menggunakan tab Masuk.');
  }
  const salt = generateId();
  const passwordHash = await hashPassword(password, salt);
  const newUser: LocalAuthAccount = {
    id: generateId(),
    email: cleanEmail,
    salt,
    passwordHash,
  };
  localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify([...users, newUser]));

  const appUser: AppUser = { id: newUser.id, email: newUser.email };
  sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(appUser));
  return {
    session: { user: appUser, mode: 'local' },
    needsConfirmation: false,
  };
}

export function enterQuickLocalMode(emailInput?: string): AppSession {
  const email = (emailInput || '').trim() || 'pengguna@lokal.app';
  const user: AppUser = { id: 'local-user', email };
  sessionStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(user));
  return { user, mode: 'local' };
}

export async function signOutAccount(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
  sessionStorage.removeItem(LOCAL_SESSION_KEY);
}

// ============================================================================
// DATA OPERATIONS (SUPABASE OR LOCAL MODE)
// ============================================================================

function isMissingTableError(err: unknown): boolean {
  const msg = extractErrorMessage(err, '').toLowerCase();
  return (
    msg.includes('relation') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('42p01') ||
    msg.includes('pgrst205')
  );
}

export async function fetchAllAppData(): Promise<{
  projects: Project[];
  allRabItems: ProjectRabItem[];
  suppliers: Supplier[];
  purchases: Purchase[];
  warehouseStock: WarehouseStock[];
  materialUsage: MaterialUsage[];
  productionMaterials: ProductionMaterial[];
  materialsUsingLocalFallback: boolean;
}> {
  const client = getSupabaseClient();
  if (client) {
    const [projRes, rabRes, supRes, purRes, stockRes, usageRes, matRes] = await Promise.all([
      client.from('projects').select('*').order('created_at', { ascending: false }),
      client.from('project_rab_items').select('*').order('created_at', { ascending: true }),
      client.from('suppliers').select('*').order('name', { ascending: true }),
      client
        .from('purchases')
        .select('*, supplier:suppliers(id, name, phone), project:projects(id, name)')
        .order('purchase_date', { ascending: false })
        .order('created_at', { ascending: false }),
      client.from('warehouse_stock').select('*').order('item_name', { ascending: true }),
      client
        .from('material_usage')
        .select('*, project:projects(id, name)')
        .order('usage_date', { ascending: false })
        .order('created_at', { ascending: false }),
      client.from('production_materials').select('*').order('name', { ascending: true }),
    ]);

    const firstError =
      projRes.error ||
      rabRes.error ||
      supRes.error ||
      purRes.error ||
      stockRes.error ||
      usageRes.error;
    if (firstError) throw firstError;

    let productionMaterials: ProductionMaterial[] = [];
    let materialsUsingLocalFallback = false;

    if (matRes.error) {
      if (isMissingTableError(matRes.error)) {
        const localDb = readLocalDb();
        productionMaterials = [...localDb.production_materials].sort((a, b) =>
          a.name.localeCompare(b.name)
        );
        materialsUsingLocalFallback = true;
      } else {
        throw matRes.error;
      }
    } else {
      productionMaterials = (matRes.data || []) as ProductionMaterial[];
    }

    return {
      projects: (projRes.data || []) as Project[],
      allRabItems: (rabRes.data || []) as ProjectRabItem[],
      suppliers: (supRes.data || []) as Supplier[],
      purchases: (purRes.data || []) as Purchase[],
      warehouseStock: (stockRes.data || []) as WarehouseStock[],
      materialUsage: (usageRes.data || []) as MaterialUsage[],
      productionMaterials,
      materialsUsingLocalFallback,
    };
  }

  const db = readLocalDb();
  const supplierMap = new Map(db.suppliers.map((s) => [s.id, s]));
  const projectMap = new Map(db.projects.map((p) => [p.id, p]));

  const purchases: Purchase[] = db.purchases
    .map((p) => {
      const sup = supplierMap.get(p.supplier_id);
      const proj = p.project_id ? projectMap.get(p.project_id) : null;
      return {
        ...p,
        supplier: sup ? { id: sup.id, name: sup.name, phone: sup.phone } : null,
        project: proj ? { id: proj.id, name: proj.name } : null,
      };
    })
    .sort((a, b) => b.purchase_date.localeCompare(a.purchase_date));

  const materialUsage: MaterialUsage[] = db.material_usage
    .map((u) => {
      const proj = projectMap.get(u.project_id);
      return {
        ...u,
        project: proj ? { id: proj.id, name: proj.name } : null,
      };
    })
    .sort((a, b) => b.usage_date.localeCompare(a.usage_date));

  return {
    projects: [...db.projects].sort((a, b) => b.created_at.localeCompare(a.created_at)),
    allRabItems: [...db.project_rab_items],
    suppliers: [...db.suppliers].sort((a, b) => a.name.localeCompare(b.name)),
    purchases,
    warehouseStock: [...db.warehouse_stock].sort((a, b) => a.item_name.localeCompare(b.item_name)),
    materialUsage,
    productionMaterials: [...db.production_materials].sort((a, b) =>
      a.name.localeCompare(b.name)
    ),
    materialsUsingLocalFallback: false,
  };
}

// --- PROJECTS ---
export async function saveProjectRecord(
  editingId: string | null,
  payload: Omit<Project, 'id' | 'created_by' | 'created_at' | 'updated_at'>,
  userId: string
): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    if (editingId) {
      const { error } = await client.from('projects').update(payload).eq('id', editingId);
      if (error) throw error;
    } else {
      const { error } = await client.from('projects').insert({ ...payload, created_by: userId });
      if (error) throw error;
    }
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  if (editingId) {
    db.projects = db.projects.map((p) =>
      p.id === editingId ? { ...p, ...payload, updated_at: now } : p
    );
  } else {
    db.projects.unshift({
      ...payload,
      id: generateId(),
      created_by: userId,
      created_at: now,
      updated_at: now,
    });
  }
  writeLocalDb(db);
}

export async function deleteProjectRecord(projectId: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('projects').delete().eq('id', projectId);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.projects = db.projects.filter((p) => p.id !== projectId);
  db.project_rab_items = db.project_rab_items.filter((r) => r.project_id !== projectId);
  db.worker_payments = db.worker_payments.filter((w) => w.project_id !== projectId);
  db.material_usage = db.material_usage.filter((m) => m.project_id !== projectId);
  db.purchases = db.purchases.map((p) =>
    p.project_id === projectId ? { ...p, project_id: null } : p
  );
  writeLocalDb(db);
}

export async function fetchProjectDetailRecords(projectId: string): Promise<{
  rabItems: ProjectRabItem[];
  workerPayments: WorkerPayment[];
}> {
  const client = getSupabaseClient();
  if (client) {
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
    return {
      rabItems: (rabRes.data || []) as ProjectRabItem[],
      workerPayments: (workerRes.data || []) as WorkerPayment[],
    };
  }

  const db = readLocalDb();
  return {
    rabItems: db.project_rab_items.filter((r) => r.project_id === projectId),
    workerPayments: db.worker_payments.filter((w) => w.project_id === projectId),
  };
}

// --- RAB ITEMS ---
export async function saveRabItemRecord(
  editingId: string | null,
  payload: Omit<ProjectRabItem, 'id' | 'total_price' | 'created_at'>
): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    if (editingId) {
      const { error } = await client.from('project_rab_items').update(payload).eq('id', editingId);
      if (error) throw error;
    } else {
      const { error } = await client.from('project_rab_items').insert(payload);
      if (error) throw error;
    }
    return;
  }

  const db = readLocalDb();
  const total_price = payload.volume * payload.unit_price;
  if (editingId) {
    db.project_rab_items = db.project_rab_items.map((r) =>
      r.id === editingId ? { ...r, ...payload, total_price } : r
    );
  } else {
    db.project_rab_items.push({
      ...payload,
      id: generateId(),
      total_price,
      created_at: new Date().toISOString(),
    });
  }
  writeLocalDb(db);
}

export async function deleteRabItemRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('project_rab_items').delete().eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.project_rab_items = db.project_rab_items.filter((r) => r.id !== id);
  writeLocalDb(db);
}

// --- WORKER PAYMENTS ---
export async function createWorkerPaymentRecord(
  payload: Omit<WorkerPayment, 'id' | 'created_at' | 'updated_at'>
): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('worker_payments').insert(payload);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  db.worker_payments.push({
    ...payload,
    id: generateId(),
    created_at: now,
    updated_at: now,
  });
  writeLocalDb(db);
}

export async function updateWorkerPaymentRecord(
  id: string,
  payload: Partial<
    Pick<
      WorkerPayment,
      'worker_name' | 'work_scope' | 'contract_value' | 'total_paid' | 'payment_status' | 'payment_history'
    >
  >
): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('worker_payments').update(payload).eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.worker_payments = db.worker_payments.map((w) =>
    w.id === id ? { ...w, ...payload, updated_at: new Date().toISOString() } : w
  );
  writeLocalDb(db);
}

export async function deleteWorkerPaymentRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('worker_payments').delete().eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.worker_payments = db.worker_payments.filter((w) => w.id !== id);
  writeLocalDb(db);
}

// --- SUPPLIERS ---
export async function saveSupplierRecord(
  editingId: string | null,
  payload: Omit<Supplier, 'id' | 'created_at'>
): Promise<string | undefined> {
  const client = getSupabaseClient();
  if (client) {
    if (editingId) {
      const { error } = await client.from('suppliers').update(payload).eq('id', editingId);
      if (error) throw error;
      return editingId;
    } else {
      const { data, error } = await client.from('suppliers').insert(payload).select().single();
      if (error) throw error;
      return data?.id;
    }
  }

  const db = readLocalDb();
  if (editingId) {
    db.suppliers = db.suppliers.map((s) => (s.id === editingId ? { ...s, ...payload } : s));
    writeLocalDb(db);
    return editingId;
  }
  const id = generateId();
  db.suppliers.push({
    ...payload,
    id,
    created_at: new Date().toISOString(),
  });
  writeLocalDb(db);
  return id;
}

export async function deleteSupplierRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('suppliers').delete().eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  if (db.purchases.some((p) => p.supplier_id === id)) {
    throw new Error('Supplier tidak bisa dihapus karena sudah memiliki riwayat pembelanjaan.');
  }
  db.suppliers = db.suppliers.filter((s) => s.id !== id);
  writeLocalDb(db);
}

// --- PURCHASES (DIRECT TO WAREHOUSE STOCK) ---
export async function createPurchaseRecords(
  rows: Array<
    Omit<Purchase, 'id' | 'total_price' | 'received_at' | 'created_at' | 'supplier' | 'project'>
  >
): Promise<void> {
  const client = getSupabaseClient();
  const now = new Date().toISOString();

  if (client) {
    const purchaseRows = rows.map((row) => ({
      ...row,
      status: PurchaseStatus.SUDAH_MASUK,
      received_at: now,
    }));

    const { error: purchaseErr } = await client.from('purchases').insert(purchaseRows);
    if (purchaseErr) throw purchaseErr;

    // Fetch current warehouse stock once to match existing items (normalized item_name + unit)
    const { data: currentStockData, error: stockFetchErr } = await client
      .from('warehouse_stock')
      .select('*');
    if (stockFetchErr) throw stockFetchErr;

    const currentStock = (currentStockData || []) as WarehouseStock[];
    const syncedMaterialsPayload: Array<{
      name: string;
      category: string;
      unit: string;
      unit_price: number;
    }> = [];

    for (const item of purchaseRows) {
      const cleanName = cleanCatalogLabel(item.item_name);
      const cleanUnit = cleanCatalogLabel(item.unit) || 'pcs';
      const existing = currentStock.find(
        (s) =>
          normalizeCatalogKey(s.item_name) === normalizeCatalogKey(cleanName) &&
          normalizeCatalogKey(s.unit) === normalizeCatalogKey(cleanUnit)
      );

      const incomingQty = Number(item.quantity);
      const incomingPrice = Number(item.unit_price);
      let finalAvgPrice = incomingPrice;

      if (existing) {
        const oldQty = Number(existing.quantity);
        const oldPrice = Number(existing.unit_price);
        const newQty = oldQty + incomingQty;
        const weightedPrice =
          newQty > 0 ? (oldQty * oldPrice + incomingQty * incomingPrice) / newQty : incomingPrice;
        finalAvgPrice = Math.round(weightedPrice * 100) / 100;

        const { error: updErr } = await client
          .from('warehouse_stock')
          .update({
            quantity: newQty,
            unit_price: finalAvgPrice,
          })
          .eq('id', existing.id);
        if (updErr) throw updErr;

        existing.quantity = newQty;
        existing.unit_price = finalAvgPrice;
      } else {
        const code = `MAT-${Math.floor(1000 + Math.random() * 9000)}`;
        const { data: insertedStock, error: insErr } = await client
          .from('warehouse_stock')
          .insert({
            item_code: code,
            item_name: cleanName,
            category: item.category || 'Material Umum',
            unit: cleanUnit,
            quantity: incomingQty,
            min_stock: 5,
            unit_price: incomingPrice,
          })
          .select()
          .single();
        if (insErr) throw insErr;
        if (insertedStock) currentStock.push(insertedStock as WarehouseStock);
      }

      syncedMaterialsPayload.push({
        name: cleanName,
        category: item.category || 'Material Umum',
        unit: cleanUnit,
        unit_price: finalAvgPrice,
      });
    }

    await syncProductionMaterialsFromPurchases(syncedMaterialsPayload, purchaseRows[0]?.created_by || '');
    return;
  }

  const db = readLocalDb();
  const newItems: Purchase[] = rows.map((row) => ({
    ...row,
    id: generateId(),
    status: PurchaseStatus.SUDAH_MASUK,
    total_price: row.quantity * row.unit_price,
    received_at: now,
    created_at: now,
  }));
  db.purchases.unshift(...newItems);

  for (const item of newItems) {
    const cleanName = cleanCatalogLabel(item.item_name);
    const cleanUnit = cleanCatalogLabel(item.unit) || 'pcs';
    const incomingQty = Number(item.quantity);
    const incomingPrice = Number(item.unit_price);
    const targetIdx = db.warehouse_stock.findIndex(
      (s) =>
        normalizeCatalogKey(s.item_name) === normalizeCatalogKey(cleanName) &&
        normalizeCatalogKey(s.unit) === normalizeCatalogKey(cleanUnit)
    );

    let finalAvgPrice = incomingPrice;

    if (targetIdx >= 0) {
      const oldItem = db.warehouse_stock[targetIdx];
      const oldQty = Number(oldItem.quantity);
      const oldPrice = Number(oldItem.unit_price);
      const newQty = oldQty + incomingQty;
      const weightedPrice =
        newQty > 0 ? (oldQty * oldPrice + incomingQty * incomingPrice) / newQty : incomingPrice;
      finalAvgPrice = Math.round(weightedPrice * 100) / 100;

      db.warehouse_stock[targetIdx] = {
        ...oldItem,
        quantity: newQty,
        unit_price: finalAvgPrice,
        updated_at: now,
      };
    } else {
      db.warehouse_stock.push({
        id: generateId(),
        item_code: `MAT-${Math.floor(1000 + Math.random() * 9000)}`,
        item_name: cleanName,
        category: item.category || 'Material Umum',
        unit: cleanUnit,
        quantity: incomingQty,
        min_stock: 5,
        unit_price: incomingPrice,
        created_at: now,
        updated_at: now,
      });
    }

    const matIdx = db.production_materials.findIndex(
      (m) => normalizeCatalogKey(m.name) === normalizeCatalogKey(cleanName)
    );
    if (matIdx >= 0) {
      db.production_materials[matIdx] = {
        ...db.production_materials[matIdx],
        unit_price: finalAvgPrice,
        updated_at: now,
      };
    } else {
      db.production_materials.push({
        id: generateId(),
        name: cleanName,
        category: item.category || 'Material Umum',
        unit: cleanUnit,
        unit_price: finalAvgPrice,
        notes: 'Ditambahkan otomatis dari Belanja Bahan',
        created_by: item.created_by || null,
        created_at: now,
        updated_at: now,
      });
    }
  }

  writeLocalDb(db);
}

export async function updateWarehouseMinStock(id: string, minStock: number): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client
      .from('warehouse_stock')
      .update({ min_stock: minStock })
      .eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.warehouse_stock = db.warehouse_stock.map((s) =>
    s.id === id ? { ...s, min_stock: minStock, updated_at: new Date().toISOString() } : s
  );
  writeLocalDb(db);
}

export async function deletePurchaseRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('purchases').delete().eq('id', id);
    if (error) throw error;
    return;
  }

  const db = readLocalDb();
  db.purchases = db.purchases.filter((p) => p.id !== id);
  writeLocalDb(db);
}

// --- WAREHOUSE RECEIVING & STOCK OPNAME ---
export async function receivePurchaseToWarehouseRecord(
  purchase: Purchase,
  warehouseStock: WarehouseStock[]
): Promise<void> {
  const client = getSupabaseClient();
  const existing = warehouseStock.find(
    (s) =>
      s.item_name.trim().toLowerCase() === purchase.item_name.trim().toLowerCase() &&
      s.unit.trim().toLowerCase() === purchase.unit.trim().toLowerCase()
  );

  const incomingQty = Number(purchase.quantity);
  const incomingPrice = Number(purchase.unit_price);

  if (client) {
    if (existing) {
      const oldQty = Number(existing.quantity);
      const oldPrice = Number(existing.unit_price);
      const newQty = oldQty + incomingQty;
      const weightedPrice =
        newQty > 0 ? (oldQty * oldPrice + incomingQty * incomingPrice) / newQty : incomingPrice;

      const { error: stockErr } = await client
        .from('warehouse_stock')
        .update({
          quantity: newQty,
          unit_price: Math.round(weightedPrice * 100) / 100,
        })
        .eq('id', existing.id);
      if (stockErr) throw stockErr;
    } else {
      const code = `MAT-${Math.floor(1000 + Math.random() * 9000)}`;
      const { error: insertErr } = await client.from('warehouse_stock').insert({
        item_code: code,
        item_name: purchase.item_name.trim(),
        category: purchase.category || 'Material Umum',
        unit: purchase.unit.trim(),
        quantity: incomingQty,
        min_stock: 5,
        unit_price: incomingPrice,
      });
      if (insertErr) throw insertErr;
    }

    const { error: purchaseErr } = await client
      .from('purchases')
      .update({
        status: PurchaseStatus.SUDAH_MASUK,
        received_at: new Date().toISOString(),
      })
      .eq('id', purchase.id);
    if (purchaseErr) throw purchaseErr;
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  const targetIdx = db.warehouse_stock.findIndex(
    (s) =>
      s.item_name.trim().toLowerCase() === purchase.item_name.trim().toLowerCase() &&
      s.unit.trim().toLowerCase() === purchase.unit.trim().toLowerCase()
  );

  if (targetIdx >= 0) {
    const oldItem = db.warehouse_stock[targetIdx];
    const oldQty = Number(oldItem.quantity);
    const oldPrice = Number(oldItem.unit_price);
    const newQty = oldQty + incomingQty;
    const weightedPrice =
      newQty > 0 ? (oldQty * oldPrice + incomingQty * incomingPrice) / newQty : incomingPrice;

    db.warehouse_stock[targetIdx] = {
      ...oldItem,
      quantity: newQty,
      unit_price: Math.round(weightedPrice * 100) / 100,
      updated_at: now,
    };
  } else {
    db.warehouse_stock.push({
      id: generateId(),
      item_code: `MAT-${Math.floor(1000 + Math.random() * 9000)}`,
      item_name: purchase.item_name.trim(),
      category: purchase.category || 'Material Umum',
      unit: purchase.unit.trim(),
      quantity: incomingQty,
      min_stock: 5,
      unit_price: incomingPrice,
      created_at: now,
      updated_at: now,
    });
  }

  db.purchases = db.purchases.map((p) =>
    p.id === purchase.id
      ? { ...p, status: PurchaseStatus.SUDAH_MASUK, received_at: now }
      : p
  );
  writeLocalDb(db);
}

export async function saveWarehouseStockRecord(
  editingId: string | null,
  payload: Omit<WarehouseStock, 'id' | 'created_at' | 'updated_at'>
): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    if (editingId) {
      const { error } = await client.from('warehouse_stock').update(payload).eq('id', editingId);
      if (error) throw error;
    } else {
      const { error } = await client.from('warehouse_stock').insert(payload);
      if (error) throw error;
    }
    return;
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  if (editingId) {
    db.warehouse_stock = db.warehouse_stock.map((s) =>
      s.id === editingId ? { ...s, ...payload, updated_at: now } : s
    );
  } else {
    db.warehouse_stock.push({
      ...payload,
      id: generateId(),
      created_at: now,
      updated_at: now,
    });
  }
  writeLocalDb(db);
}

// --- MATERIAL USAGE ---
export async function recordMaterialUsageTransaction(params: {
  projectId: string;
  stock: WarehouseStock;
  quantity: number;
  usageDate: string;
  takenBy: string;
  notes: string;
  userId: string;
}): Promise<void> {
  const { projectId, stock, quantity, usageDate, takenBy, notes, userId } = params;
  const client = getSupabaseClient();

  if (client) {
    const remainingQty = Number(stock.quantity) - quantity;
    const { data: updatedStock, error: updateErr } = await client
      .from('warehouse_stock')
      .update({ quantity: remainingQty })
      .eq('id', stock.id)
      .gte('quantity', quantity)
      .select()
      .single();

    if (updateErr || !updatedStock) {
      throw new Error(
        updateErr
          ? extractErrorMessage(updateErr, 'Stok gudang tidak mencukupi.')
          : 'Stok gudang telah berubah atau tidak mencukupi. Muat ulang data lalu coba lagi.'
      );
    }

    const { error: usageErr } = await client.from('material_usage').insert({
      project_id: projectId,
      warehouse_stock_id: stock.id,
      item_name: stock.item_name,
      unit: stock.unit,
      quantity,
      unit_price: Number(stock.unit_price),
      usage_date: usageDate || todayISODate(),
      taken_by: takenBy.trim(),
      notes: notes.trim(),
      created_by: userId,
    });

    if (usageErr) throw usageErr;
    return;
  }

  const db = readLocalDb();
  const idx = db.warehouse_stock.findIndex((s) => s.id === stock.id);
  if (idx < 0 || Number(db.warehouse_stock[idx].quantity) < quantity) {
    throw new Error('Stok gudang tidak mencukupi.');
  }

  const now = new Date().toISOString();
  db.warehouse_stock[idx] = {
    ...db.warehouse_stock[idx],
    quantity: Number(db.warehouse_stock[idx].quantity) - quantity,
    updated_at: now,
  };

  const unitPrice = Number(stock.unit_price);
  db.material_usage.unshift({
    id: generateId(),
    project_id: projectId,
    warehouse_stock_id: stock.id,
    item_name: stock.item_name,
    unit: stock.unit,
    quantity,
    unit_price: unitPrice,
    total_cost: quantity * unitPrice,
    usage_date: usageDate || todayISODate(),
    taken_by: takenBy.trim(),
    notes: notes.trim(),
    created_by: userId,
    created_at: now,
  });

  writeLocalDb(db);
}

// --- PRODUCTION MATERIALS DATABASE ---
async function syncProductionMaterialsFromPurchases(
  items: Array<{ name: string; category: string; unit: string; unit_price: number }>,
  userId: string
): Promise<void> {
  if (items.length === 0) return;
  const client = getSupabaseClient();
  if (!client) return;

  const { data: existingData, error: fetchErr } = await client
    .from('production_materials')
    .select('*');

  if (fetchErr) {
    if (isMissingTableError(fetchErr)) {
      const db = readLocalDb();
      const now = new Date().toISOString();
      for (const item of items) {
        const cleanName = cleanCatalogLabel(item.name);
        const key = normalizeCatalogKey(cleanName);
        const idx = db.production_materials.findIndex((m) => normalizeCatalogKey(m.name) === key);
        if (idx >= 0) {
          db.production_materials[idx] = {
            ...db.production_materials[idx],
            unit_price: item.unit_price,
            updated_at: now,
          };
        } else {
          db.production_materials.push({
            id: generateId(),
            name: cleanName,
            category: item.category || 'Material Umum',
            unit: item.unit || 'pcs',
            unit_price: item.unit_price,
            notes: 'Ditambahkan otomatis dari Belanja Bahan',
            created_by: userId || null,
            created_at: now,
            updated_at: now,
          });
        }
      }
      writeLocalDb(db);
      return;
    }
    throw fetchErr;
  }

  const existingList = (existingData || []) as ProductionMaterial[];
  for (const item of items) {
    const cleanName = cleanCatalogLabel(item.name);
    const key = normalizeCatalogKey(cleanName);
    const matched = existingList.find((m) => normalizeCatalogKey(m.name) === key);
    if (matched) {
      const { error: updErr } = await client
        .from('production_materials')
        .update({ unit_price: item.unit_price })
        .eq('id', matched.id);
      if (updErr) throw updErr;
      matched.unit_price = item.unit_price;
    } else {
      const { data: inserted, error: insErr } = await client
        .from('production_materials')
        .insert({
          name: cleanName,
          category: item.category || 'Material Umum',
          unit: item.unit || 'pcs',
          unit_price: item.unit_price,
          notes: 'Ditambahkan otomatis dari Belanja Bahan',
          created_by: userId || null,
        })
        .select()
        .single();
      if (insErr) throw insErr;
      if (inserted) existingList.push(inserted as ProductionMaterial);
    }
  }
}

export async function ensureProductionMaterialsSynced(
  items: Array<{
    name: string;
    category?: string;
    unit: string;
    unit_price: number;
    notes?: string;
  }>,
  userId: string
): Promise<ProductionMaterial[]> {
  if (items.length === 0) return [];

  const dedupedItems: Array<{
    name: string;
    category: string;
    unit: string;
    unit_price: number;
    notes: string;
  }> = [];
  const seenKeys = new Set<string>();
  for (const item of items) {
    const cleanName = cleanCatalogLabel(item.name);
    if (!cleanName) continue;
    const key = normalizeCatalogKey(cleanName);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    dedupedItems.push({
      name: cleanName,
      category: cleanCatalogLabel(item.category || '') || 'Material Bangunan',
      unit: cleanCatalogLabel(item.unit) || 'pcs',
      unit_price: Math.max(0, Number(item.unit_price || 0)),
      notes: item.notes?.trim() || 'Ditambahkan otomatis dari Item RAB',
    });
  }

  if (dedupedItems.length === 0) return [];

  const client = getSupabaseClient();
  if (client) {
    const { data: existingData, error: fetchErr } = await client
      .from('production_materials')
      .select('*');

    if (!fetchErr) {
      const existingList = (existingData || []) as ProductionMaterial[];
      const existingMap = new Map<string, ProductionMaterial>();
      for (const m of existingList) {
        existingMap.set(normalizeCatalogKey(m.name), m);
      }

      const toInsert = dedupedItems
        .filter((item) => !existingMap.has(normalizeCatalogKey(item.name)))
        .map((item) => ({
          name: item.name,
          category: item.category,
          unit: item.unit,
          unit_price: item.unit_price,
          notes: item.notes,
          created_by: userId || null,
        }));

      if (toInsert.length > 0) {
        const { data: insertedRows, error: insErr } = await client
          .from('production_materials')
          .insert(toInsert)
          .select();
        if (insErr) throw insErr;
        for (const row of (insertedRows || []) as ProductionMaterial[]) {
          existingMap.set(normalizeCatalogKey(row.name), row);
        }
      }

      return dedupedItems
        .map((item) => existingMap.get(normalizeCatalogKey(item.name)))
        .filter((m): m is ProductionMaterial => Boolean(m));
    } else if (!isMissingTableError(fetchErr)) {
      throw fetchErr;
    }
  }

  const db = readLocalDb();
  const now = new Date().toISOString();
  const existingMap = new Map<string, ProductionMaterial>();
  for (const m of db.production_materials) {
    existingMap.set(normalizeCatalogKey(m.name), m);
  }

  let changed = false;
  for (const item of dedupedItems) {
    const key = normalizeCatalogKey(item.name);
    if (!existingMap.has(key)) {
      const created: ProductionMaterial = {
        id: generateId(),
        name: item.name,
        category: item.category,
        unit: item.unit,
        unit_price: item.unit_price,
        notes: item.notes,
        created_by: userId || null,
        created_at: now,
        updated_at: now,
      };
      db.production_materials.push(created);
      existingMap.set(key, created);
      changed = true;
    }
  }
  if (changed) writeLocalDb(db);

  return dedupedItems
    .map((item) => existingMap.get(normalizeCatalogKey(item.name)))
    .filter((m): m is ProductionMaterial => Boolean(m));
}

export async function saveProductionMaterialRecord(
  editingId: string | null,
  payload: Omit<ProductionMaterial, 'id' | 'created_by' | 'created_at' | 'updated_at'>,
  userId: string
): Promise<ProductionMaterial> {
  const cleanPayload = {
    ...payload,
    name: cleanCatalogLabel(payload.name),
    category: cleanCatalogLabel(payload.category || '') || 'Material Bangunan',
    unit: cleanCatalogLabel(payload.unit || '') || 'pcs',
  };
  const targetKey = normalizeCatalogKey(cleanPayload.name);

  const client = getSupabaseClient();
  if (client) {
    const { data: existingList, error: checkErr } = await client
      .from('production_materials')
      .select('id, name');

    if (!checkErr && existingList) {
      const duplicate = (existingList as Array<{ id: string; name: string }>).find(
        (m) => normalizeCatalogKey(m.name) === targetKey && m.id !== editingId
      );
      if (duplicate) {
        throw new Error(
          `Bahan "${duplicate.name}" sudah terdaftar di Database Bahan Produksi (tidak boleh double).`
        );
      }
    }

    if (editingId) {
      const { data, error } = await client
        .from('production_materials')
        .update(cleanPayload)
        .eq('id', editingId)
        .select()
        .single();
      if (!error && data) return data as ProductionMaterial;
      if (error && !isMissingTableError(error)) throw error;
    } else {
      const { data, error } = await client
        .from('production_materials')
        .insert({ ...cleanPayload, created_by: userId })
        .select()
        .single();
      if (!error && data) return data as ProductionMaterial;
      if (error && !isMissingTableError(error)) throw error;
    }
  }

  const db = readLocalDb();
  const duplicateLocal = db.production_materials.find(
    (m) => normalizeCatalogKey(m.name) === targetKey && m.id !== editingId
  );
  if (duplicateLocal) {
    throw new Error(
      `Bahan "${duplicateLocal.name}" sudah terdaftar di Database Bahan Produksi (tidak boleh double).`
    );
  }

  const now = new Date().toISOString();
  if (editingId) {
    let updated: ProductionMaterial | null = null;
    db.production_materials = db.production_materials.map((m) => {
      if (m.id === editingId) {
        updated = { ...m, ...cleanPayload, updated_at: now };
        return updated;
      }
      return m;
    });
    if (!updated) {
      updated = {
        ...cleanPayload,
        id: editingId,
        created_by: userId,
        created_at: now,
        updated_at: now,
      };
      db.production_materials.push(updated);
    }
    writeLocalDb(db);
    return updated;
  }

  const created: ProductionMaterial = {
    ...cleanPayload,
    id: generateId(),
    created_by: userId,
    created_at: now,
    updated_at: now,
  };
  db.production_materials.push(created);
  writeLocalDb(db);
  return created;
}

export async function deleteProductionMaterialRecord(id: string): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    const { error } = await client.from('production_materials').delete().eq('id', id);
    if (!error) return;
    if (!isMissingTableError(error)) throw error;
  }

  const db = readLocalDb();
  db.production_materials = db.production_materials.filter((m) => m.id !== id);
  writeLocalDb(db);
}

export function getLocalFallbackProductionMaterials(): ProductionMaterial[] {
  return readLocalDb().production_materials;
}

export async function syncLocalFallbackMaterialsToCloud(userId: string): Promise<number> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Aplikasi belum terhubung ke Supabase Cloud.');
  }

  const db = readLocalDb();
  const localItems = db.production_materials;
  if (localItems.length === 0) return 0;

  const { data: existingData, error: fetchErr } = await client
    .from('production_materials')
    .select('name, unit');
  if (fetchErr) throw fetchErr;

  const existingKeys = new Set(
    (existingData || []).map(
      (item: { name: string; unit: string }) =>
        `${item.name.trim().toLowerCase()}__${item.unit.trim().toLowerCase()}`
    )
  );

  const toInsert = localItems
    .filter(
      (m) => !existingKeys.has(`${m.name.trim().toLowerCase()}__${m.unit.trim().toLowerCase()}`)
    )
    .map((m) => ({
      name: m.name.trim(),
      category: m.category || 'Material Bangunan',
      unit: m.unit.trim() || 'pcs',
      unit_price: Number(m.unit_price || 0),
      notes: m.notes || '',
      created_by: userId,
    }));

  if (toInsert.length > 0) {
    const { error: insertErr } = await client.from('production_materials').insert(toInsert);
    if (insertErr) throw insertErr;
  }

  db.production_materials = [];
  writeLocalDb(db);
  return toInsert.length;
}

