export enum ProjectStatus {
  PERENCANAAN = 'Perencanaan',
  BERJALAN = 'Berjalan',
  TERTUNDA = 'Tertunda',
  SELESAI = 'Selesai',
}

export enum PurchaseStatus {
  BELUM_MASUK = 'Belum Masuk Gudang',
  SUDAH_MASUK = 'Sudah Masuk Gudang',
}

export enum WorkerPaymentStatus {
  BELUM_BAYAR = 'Belum Bayar',
  DP_TERMIN = 'DP / Termin',
  LUNAS = 'Lunas',
}

export enum ProjectMilestoneStatus {
  BELUM_MULAI = 'Belum Mulai',
  BERJALAN = 'Berjalan',
  SELESAI = 'Selesai',
}

export interface ProjectMilestone {
  id: string;
  title: string;
  start_date: string;
  target_date: string;
  status: ProjectMilestoneStatus;
  notes: string;
}

export interface Project {
  id: string;
  name: string;
  client_name: string;
  address: string;
  project_value: number;
  start_date: string | null;
  deadline: string | null;
  status: ProjectStatus;
  progress: number;
  description: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectRabItem {
  id: string;
  project_id: string;
  category: string;
  item_name: string;
  volume: number;
  unit: string;
  unit_price: number;
  total_price: number;
  notes: string;
  created_at: string;
}

export interface WorkerPaymentEntry {
  id: string;
  stage: string;
  amount: number;
  date: string;
  notes: string;
}

export interface WorkerPayment {
  id: string;
  project_id: string;
  worker_name: string;
  work_scope: string;
  contract_value: number;
  total_paid: number;
  payment_status: WorkerPaymentStatus;
  payment_history: WorkerPaymentEntry[];
  created_at: string;
  updated_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  contact_person: string;
  phone: string;
  address: string;
  category: string;
  created_at: string;
}

export interface Purchase {
  id: string;
  invoice_number: string;
  purchase_date: string;
  supplier_id: string;
  project_id: string | null;
  item_name: string;
  category: string;
  quantity: number;
  unit: string;
  unit_price: number;
  total_price: number;
  status: PurchaseStatus;
  received_at: string | null;
  notes: string;
  created_by: string | null;
  created_at: string;
  supplier?: Pick<Supplier, 'id' | 'name' | 'phone'> | null;
  project?: Pick<Project, 'id' | 'name'> | null;
}

export interface WarehouseStock {
  id: string;
  item_code: string;
  item_name: string;
  category: string;
  unit: string;
  quantity: number;
  min_stock: number;
  unit_price: number;
  updated_at: string;
  created_at: string;
}

export enum WorkerType {
  BORONGAN = 'borongan',
  HARIAN = 'harian',
}

export enum AttendanceStatus {
  HADIR = 'Hadir',
  SETENGAH_HARI = 'Setengah Hari',
  LEMBUR = 'Lembur',
  TIDAK_HADIR = 'Tidak Hadir',
}

export interface WorkerAttendanceEntry {
  id: string;
  date: string;
  status: AttendanceStatus;
  overtime_pay: number;
  notes: string;
}

export interface ProductionMaterial {
  id: string;
  name: string;
  category: string;
  unit: string;
  unit_price: number;
  notes: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RabProductionMaterial {
  id: string;
  material_id: string | null;
  name: string;
  category?: string;
  unit: string;
  quantity: number;
  unit_price: number;
}

export interface MaterialUsage {
  id: string;
  project_id: string;
  warehouse_stock_id: string | null;
  item_name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  total_cost: number;
  usage_date: string;
  taken_by: string;
  notes: string;
  created_by: string | null;
  created_at: string;
  project?: Pick<Project, 'id' | 'name'> | null;
}

export type AppModule =
  | 'dashboard'
  | 'projects'
  | 'materials'
  | 'purchasing'
  | 'gudang';
