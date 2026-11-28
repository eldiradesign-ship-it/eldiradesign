-- ==============================================================================
-- SKEMA DATABASE & ROW LEVEL SECURITY (RLS) - KONSTRUKTRACK
-- Copy & paste seluruh script ini ke SQL Editor di Dashboard Supabase Anda,
-- lalu klik "Run".
-- ==============================================================================

-- 0. Aktifkan ekstensi UUID jika belum aktif
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ==============================================================================
-- 1. TABEL PROJECTS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  client_name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  project_value NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (project_value >= 0),
  start_date DATE,
  deadline DATE,
  status TEXT NOT NULL DEFAULT 'Berjalan' CHECK (status IN ('Perencanaan', 'Berjalan', 'Tertunda', 'Selesai')),
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0 AND progress <= 100),
  description TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- 2. TABEL PROJECT RAB ITEMS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.project_rab_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'Umum',
  item_name TEXT NOT NULL,
  volume NUMERIC(15, 2) NOT NULL DEFAULT 1 CHECK (volume > 0),
  unit TEXT NOT NULL DEFAULT 'ls',
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_price NUMERIC(15, 2) GENERATED ALWAYS AS (volume * unit_price) STORED,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_rab_items_project_id ON public.project_rab_items(project_id);

-- ==============================================================================
-- 3. TABEL WORKER PAYMENTS (JASA TUKANG BORONGAN & HARIAN)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.worker_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  worker_name TEXT NOT NULL,
  work_scope TEXT NOT NULL DEFAULT '',
  contract_value NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (contract_value >= 0),
  total_paid NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (total_paid >= 0),
  payment_status TEXT NOT NULL DEFAULT 'Belum Bayar' CHECK (payment_status IN ('Belum Bayar', 'DP / Termin', 'Lunas')),
  payment_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_worker_payments_project_id ON public.worker_payments(project_id);

-- ==============================================================================
-- 4. TABEL SUPPLIERS
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  contact_person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Material Bangunan',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- 5. TABEL PURCHASES (BELANJA BAHAN)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL,
  purchase_date DATE NOT NULL DEFAULT CURRENT_DATE,
  supplier_id UUID NOT NULL REFERENCES public.suppliers(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Material Umum',
  quantity NUMERIC(15, 2) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_price NUMERIC(15, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  status TEXT NOT NULL DEFAULT 'Belum Masuk Gudang' CHECK (status IN ('Belum Masuk Gudang', 'Sudah Masuk Gudang')),
  received_at TIMESTAMPTZ,
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchases_supplier_id ON public.purchases(supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchases_project_id ON public.purchases(project_id);
CREATE INDEX IF NOT EXISTS idx_purchases_status ON public.purchases(status);
CREATE INDEX IF NOT EXISTS idx_purchases_date ON public.purchases(purchase_date DESC);

-- ==============================================================================
-- 6. TABEL WAREHOUSE STOCK (STOK GUDANG)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.warehouse_stock (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_code TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Material Umum',
  unit TEXT NOT NULL,
  quantity NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  min_stock NUMERIC(15, 2) NOT NULL DEFAULT 5 CHECK (min_stock >= 0),
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_warehouse_item_unit UNIQUE (item_name, unit)
);

-- ==============================================================================
-- 7. TABEL MATERIAL USAGE (PENGGUNAAN BAHAN)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.material_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  warehouse_stock_id UUID REFERENCES public.warehouse_stock(id) ON DELETE SET NULL,
  item_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity NUMERIC(15, 2) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  total_cost NUMERIC(15, 2) GENERATED ALWAYS AS (quantity * unit_price) STORED,
  usage_date DATE NOT NULL DEFAULT CURRENT_DATE,
  taken_by TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_material_usage_project_id ON public.material_usage(project_id);
CREATE INDEX IF NOT EXISTS idx_material_usage_stock_id ON public.material_usage(warehouse_stock_id);
CREATE INDEX IF NOT EXISTS idx_material_usage_date ON public.material_usage(usage_date DESC);

-- ==============================================================================
-- 8. TABEL PRODUCTION MATERIALS (DATABASE BAHAN PRODUKSI)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.production_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Material Bangunan',
  unit TEXT NOT NULL DEFAULT 'pcs',
  unit_price NUMERIC(15, 2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_production_materials_name ON public.production_materials(name);

-- ==============================================================================
-- 9. TRIGGER OTOMATIS UPDATED_AT
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_worker_payments_updated_at ON public.worker_payments;
CREATE TRIGGER trg_worker_payments_updated_at
  BEFORE UPDATE ON public.worker_payments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_warehouse_stock_updated_at ON public.warehouse_stock;
CREATE TRIGGER trg_warehouse_stock_updated_at
  BEFORE UPDATE ON public.warehouse_stock
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_production_materials_updated_at ON public.production_materials;
CREATE TRIGGER trg_production_materials_updated_at
  BEFORE UPDATE ON public.production_materials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ==============================================================================
-- 10. AKTIFKAN ROW LEVEL SECURITY (RLS) UNTUK SEMUA TABEL
-- Hanya pengguna yang sudah login (authenticated) yang diizinkan membaca & mengubah data.
-- ==============================================================================
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_rab_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worker_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_materials ENABLE ROW LEVEL SECURITY;

-- Kebijakan RLS untuk: projects
DROP POLICY IF EXISTS "Authenticated users full access on projects" ON public.projects;
CREATE POLICY "Authenticated users full access on projects"
  ON public.projects FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: project_rab_items
DROP POLICY IF EXISTS "Authenticated users full access on project_rab_items" ON public.project_rab_items;
CREATE POLICY "Authenticated users full access on project_rab_items"
  ON public.project_rab_items FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: worker_payments
DROP POLICY IF EXISTS "Authenticated users full access on worker_payments" ON public.worker_payments;
CREATE POLICY "Authenticated users full access on worker_payments"
  ON public.worker_payments FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: suppliers
DROP POLICY IF EXISTS "Authenticated users full access on suppliers" ON public.suppliers;
CREATE POLICY "Authenticated users full access on suppliers"
  ON public.suppliers FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: purchases
DROP POLICY IF EXISTS "Authenticated users full access on purchases" ON public.purchases;
CREATE POLICY "Authenticated users full access on purchases"
  ON public.purchases FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: warehouse_stock
DROP POLICY IF EXISTS "Authenticated users full access on warehouse_stock" ON public.warehouse_stock;
CREATE POLICY "Authenticated users full access on warehouse_stock"
  ON public.warehouse_stock FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: material_usage
DROP POLICY IF EXISTS "Authenticated users full access on material_usage" ON public.material_usage;
CREATE POLICY "Authenticated users full access on material_usage"
  ON public.material_usage FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);

-- Kebijakan RLS untuk: production_materials
DROP POLICY IF EXISTS "Authenticated users full access on production_materials" ON public.production_materials;
CREATE POLICY "Authenticated users full access on production_materials"
  ON public.production_materials FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);
