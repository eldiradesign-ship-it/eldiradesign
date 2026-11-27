import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { AlertCircle, Database } from 'lucide-react';
import { AuthPage } from './components/AuthPage';
import { ConnectionSettingsModal } from './components/ConnectionSettingsModal';
import { DashboardView } from './components/DashboardView';
import { Layout } from './components/Layout';
import { MaterialUsageModule } from './components/MaterialUsageModule';
import { ProjectsModule } from './components/ProjectsModule';
import { PurchasingModule } from './components/PurchasingModule';
import { ToastProvider, useToast } from './components/Toast';
import { WarehouseReceivingModule } from './components/WarehouseReceivingModule';
import { getSupabaseClient } from './lib/supabase';
import {
  AppModule,
  MaterialUsage,
  Project,
  Purchase,
  PurchaseStatus,
  Supplier,
  WarehouseStock,
} from './types/database';

function AppShell() {
  const { showToast } = useToast();
  const [configRevision, setConfigRevision] = useState(0);
  const [session, setSession] = useState<Session | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [connModalOpen, setConnModalOpen] = useState(false);

  const [activeModule, setActiveModule] = useState<AppModule>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStock[]>([]);
  const [materialUsage, setMaterialUsage] = useState<MaterialUsage[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  // Sync Supabase Auth Session
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setSession(null);
      setAuthChecking(false);
      return;
    }

    let active = true;
    setAuthChecking(true);

    client.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setSession(null);
        } else {
          setSession(data.session);
        }
        setAuthChecking(false);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setAuthChecking(false);
      });

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (!nextSession) {
        setProjects([]);
        setSuppliers([]);
        setPurchases([]);
        setWarehouseStock([]);
        setMaterialUsage([]);
        setSelectedProjectId(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [configRevision]);

  const loadAllData = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !session) return;

    setDataLoading(true);
    setSchemaError(null);
    try {
      const [projRes, supRes, purRes, stockRes, usageRes] = await Promise.all([
        client.from('projects').select('*').order('created_at', { ascending: false }),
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
      ]);

      const firstError =
        projRes.error || supRes.error || purRes.error || stockRes.error || usageRes.error;

      if (firstError) {
        throw firstError;
      }

      setProjects((projRes.data || []) as Project[]);
      setSuppliers((supRes.data || []) as Supplier[]);
      setPurchases((purRes.data || []) as Purchase[]);
      setWarehouseStock((stockRes.data || []) as WarehouseStock[]);
      setMaterialUsage((usageRes.data || []) as MaterialUsage[]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data dari Supabase.';
      if (
        msg.toLowerCase().includes('relation') ||
        msg.toLowerCase().includes('does not exist') ||
        msg.toLowerCase().includes('schema cache')
      ) {
        setSchemaError(
          'Tabel database belum ditemukan di Supabase Anda. Jalankan script schema.sql di SQL Editor Supabase terlebih dahulu.'
        );
      }
      showToast('error', 'Gagal Memuat Data', msg);
    } finally {
      setDataLoading(false);
    }
  }, [session, showToast]);

  useEffect(() => {
    if (session) {
      loadAllData();
    }
  }, [session, loadAllData]);

  const handleLogout = async () => {
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setSession(null);
    showToast('info', 'Berhasil Keluar', 'Sesi Anda telah diakhiri dengan aman.');
  };

  const pendingReceiveCount = useMemo(
    () => purchases.filter((p) => p.status === PurchaseStatus.BELUM_MASUK).length,
    [purchases]
  );

  const lowStockCount = useMemo(
    () => warehouseStock.filter((s) => Number(s.quantity) <= Number(s.min_stock)).length,
    [warehouseStock]
  );

  const handleOpenProjectFromDashboard = (projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveModule('projects');
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="h-8 w-8 rounded-full border-2 border-slate-300 border-t-blue-700 animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Memeriksa sesi autentikasi...</p>
        </div>
      </div>
    );
  }

  return (
    <>
      {!session ? (
        <AuthPage
          onOpenConnectionSettings={() => setConnModalOpen(true)}
          configRevision={configRevision}
        />
      ) : (
        <Layout
          activeModule={activeModule}
          onSelectModule={(mod) => {
            setActiveModule(mod);
            if (mod !== 'projects') setSelectedProjectId(null);
          }}
          userEmail={session.user.email || session.user.id}
          onLogout={handleLogout}
          onOpenConnectionSettings={() => setConnModalOpen(true)}
          onRefreshData={loadAllData}
          refreshing={dataLoading}
          pendingReceiveCount={pendingReceiveCount}
          lowStockCount={lowStockCount}
        >
          {schemaError && (
            <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-amber-900">
                    Skema Tabel Supabase Belum Terpasang
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5">{schemaError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConnModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-amber-800 cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <Database className="h-3.5 w-3.5" />
                <span>Lihat &amp; Salin SQL</span>
              </button>
            </div>
          )}

          {activeModule === 'dashboard' && (
            <DashboardView
              projects={projects}
              warehouseStock={warehouseStock}
              purchases={purchases}
              loading={dataLoading}
              onNavigate={setActiveModule}
              onOpenProject={handleOpenProjectFromDashboard}
            />
          )}

          {activeModule === 'projects' && (
            <ProjectsModule
              projects={projects}
              materialUsage={materialUsage}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              onReloadAll={loadAllData}
              userId={session.user.id}
            />
          )}

          {activeModule === 'purchasing' && (
            <PurchasingModule
              suppliers={suppliers}
              projects={projects}
              purchases={purchases}
              onReloadAll={loadAllData}
              userId={session.user.id}
            />
          )}

          {activeModule === 'warehouse' && (
            <WarehouseReceivingModule
              purchases={purchases}
              warehouseStock={warehouseStock}
              onReloadAll={loadAllData}
            />
          )}

          {activeModule === 'usage' && (
            <MaterialUsageModule
              projects={projects}
              warehouseStock={warehouseStock}
              materialUsage={materialUsage}
              onReloadAll={loadAllData}
              userId={session.user.id}
            />
          )}
        </Layout>
      )}

      <ConnectionSettingsModal
        isOpen={connModalOpen}
        onClose={() => setConnModalOpen(false)}
        onConfigUpdated={() => setConfigRevision((n) => n + 1)}
      />
    </>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
