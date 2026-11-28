import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Database } from 'lucide-react';
import { AuthPage } from './components/AuthPage';
import { ConnectionSettingsModal } from './components/ConnectionSettingsModal';
import { DashboardView } from './components/DashboardView';
import { GudangModule } from './components/GudangModule';
import { Layout } from './components/Layout';
import { ProductionMaterialsModule } from './components/ProductionMaterialsModule';
import { ProjectsModule } from './components/ProjectsModule';
import { PurchasingModule } from './components/PurchasingModule';
import { ToastProvider, useToast } from './components/Toast';
import {
  AppSession,
  fetchAllAppData,
  getActiveSession,
  signOutAccount,
} from './lib/db';
import {
  analyzeWarehouseAgainstProjectNeeds,
  loadLowStockRuleConfig,
  LowStockRuleConfig,
} from './lib/stockAlert';
import {
  consumeConnectionHashFromUrl,
  extractErrorMessage,
  getSupabaseClient,
  getSupabaseConfig,
  setStorageConnectionMode,
} from './lib/supabase';
import {
  AppModule,
  MaterialUsage,
  ProductionMaterial,
  Project,
  ProjectRabItem,
  Purchase,
  Supplier,
  WarehouseStock,
} from './types/database';

function AppShell() {
  const { showToast } = useToast();
  const [configRevision, setConfigRevision] = useState(0);
  const [session, setSession] = useState<AppSession | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [connModalInitialTab, setConnModalInitialTab] = useState<'config' | 'sql'>('config');

  const openConnectionModal = (tab: 'config' | 'sql' = 'config') => {
    setConnModalInitialTab(tab);
    setConnModalOpen(true);
  };

  const [activeModule, setActiveModule] = useState<AppModule>('dashboard');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [allRabItems, setAllRabItems] = useState<ProjectRabItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [warehouseStock, setWarehouseStock] = useState<WarehouseStock[]>([]);
  const [materialUsage, setMaterialUsage] = useState<MaterialUsage[]>([]);
  const [productionMaterials, setProductionMaterials] = useState<ProductionMaterial[]>([]);
  const [materialsFallback, setMaterialsFallback] = useState(false);
  const [lowStockConfig, setLowStockConfig] = useState<LowStockRuleConfig>(() =>
    loadLowStockRuleConfig()
  );
  const [dataLoading, setDataLoading] = useState(false);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  // Process #sb_connect= 1-click connection hash once on mount
  useEffect(() => {
    const res = consumeConnectionHashFromUrl();
    if (res.applied) {
      showToast('success', 'Koneksi Otomatis Aktif', 'Konfigurasi Supabase diterapkan dari link 1-klik.');
      setConfigRevision((n) => n + 1);
    } else if (res.error) {
      showToast('error', 'Link Koneksi Tidak Valid', res.error);
    }
  }, [showToast]);

  // Sync Session (Supabase or Local Mode)
  useEffect(() => {
    let active = true;
    setAuthChecking(true);

    getActiveSession()
      .then((activeSession) => {
        if (!active) return;
        setSession(activeSession);
        setAuthChecking(false);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setAuthChecking(false);
      });

    const client = getSupabaseClient();
    if (!client) {
      return () => {
        active = false;
      };
    }

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      if (nextSession) {
        setSession({
          user: {
            id: nextSession.user.id,
            email: nextSession.user.email || nextSession.user.id,
          },
          mode: 'supabase',
        });
      } else {
        setSession(null);
        setProjects([]);
        setAllRabItems([]);
        setSuppliers([]);
        setPurchases([]);
        setWarehouseStock([]);
        setMaterialUsage([]);
        setProductionMaterials([]);
        setSelectedProjectId(null);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [configRevision]);

  const loadAllData = useCallback(async () => {
    if (!session) return;

    setDataLoading(true);
    setSchemaError(null);
    try {
      const bundle = await fetchAllAppData();
      setProjects(bundle.projects);
      setAllRabItems(bundle.allRabItems);
      setSuppliers(bundle.suppliers);
      setPurchases(bundle.purchases);
      setWarehouseStock(bundle.warehouseStock);
      setMaterialUsage(bundle.materialUsage);
      setProductionMaterials(bundle.productionMaterials);
      setMaterialsFallback(bundle.materialsUsingLocalFallback);
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal memuat data.');
      const lower = msg.toLowerCase();
      if (
        lower.includes('relation') ||
        lower.includes('does not exist') ||
        lower.includes('schema cache') ||
        lower.includes('schema.sql') ||
        lower.includes('42p01') ||
        lower.includes('pgrst205')
      ) {
        setSchemaError(msg);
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
    await signOutAccount();
    setSession(null);
    setProjects([]);
    setAllRabItems([]);
    setSuppliers([]);
    setPurchases([]);
    setWarehouseStock([]);
    setMaterialUsage([]);
    setProductionMaterials([]);
    setSelectedProjectId(null);
    showToast('info', 'Berhasil Keluar', 'Sesi Anda telah diakhiri dengan aman.');
  };

  const lowStockCount = useMemo(
    () =>
      analyzeWarehouseAgainstProjectNeeds(
        warehouseStock,
        projects,
        allRabItems,
        materialUsage,
        lowStockConfig
      ).lowStockCount,
    [warehouseStock, projects, allRabItems, materialUsage, lowStockConfig]
  );

  const handleOpenProjectFromDashboard = (projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveModule('projects');
  };

  const supabaseConfig = getSupabaseConfig();

  const handleQuickConnectSupabase = () => {
    setStorageConnectionMode('supabase');
    setConfigRevision((n) => n + 1);
    showToast('info', 'Menghubungkan ke Supabase', 'Mengaktifkan profil koneksi tersimpan.');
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
          onOpenConnectionSettings={() => openConnectionModal('config')}
          onAuthenticated={(nextSession) => setSession(nextSession)}
          onConfigUpdated={() => setConfigRevision((n) => n + 1)}
          configRevision={configRevision}
        />
      ) : (
        <Layout
          activeModule={activeModule}
          onSelectModule={(mod) => {
            setActiveModule(mod);
            if (mod !== 'projects') setSelectedProjectId(null);
          }}
          userEmail={session.user.email}
          storageMode={session.mode}
          hasSavedSupabaseConfig={supabaseConfig.hasSavedCredentials}
          onQuickConnectSupabase={handleQuickConnectSupabase}
          onLogout={handleLogout}
          onOpenConnectionSettings={() => openConnectionModal('config')}
          onRefreshData={loadAllData}
          refreshing={dataLoading}
          lowStockCount={lowStockCount}
        >
          {schemaError && session.mode === 'supabase' && (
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
                onClick={() => openConnectionModal('sql')}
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
              loading={dataLoading}
              onNavigate={setActiveModule}
              onOpenProject={handleOpenProjectFromDashboard}
            />
          )}

          {activeModule === 'projects' && (
            <ProjectsModule
              projects={projects}
              warehouseStock={warehouseStock}
              materialUsage={materialUsage}
              productionMaterials={productionMaterials}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              onReloadAll={loadAllData}
              onNavigate={setActiveModule}
              userId={session.user.id}
            />
          )}

          {activeModule === 'materials' && (
            <ProductionMaterialsModule
              productionMaterials={productionMaterials}
              warehouseStock={warehouseStock}
              usingLocalFallback={materialsFallback}
              onReloadAll={loadAllData}
              onOpenConnectionSettings={() => openConnectionModal('sql')}
              userId={session.user.id}
            />
          )}

          {activeModule === 'purchasing' && (
            <PurchasingModule
              suppliers={suppliers}
              projects={projects}
              purchases={purchases}
              productionMaterials={productionMaterials}
              onReloadAll={loadAllData}
              userId={session.user.id}
            />
          )}

          {activeModule === 'gudang' && (
            <GudangModule
              projects={projects}
              allRabItems={allRabItems}
              warehouseStock={warehouseStock}
              materialUsage={materialUsage}
              lowStockConfig={lowStockConfig}
              onUpdateLowStockConfig={setLowStockConfig}
              onReloadAll={loadAllData}
              onNavigate={setActiveModule}
            />
          )}
        </Layout>
      )}

      <ConnectionSettingsModal
        isOpen={connModalOpen}
        onClose={() => setConnModalOpen(false)}
        onConfigUpdated={() => setConfigRevision((n) => n + 1)}
        initialTab={connModalInitialTab}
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
