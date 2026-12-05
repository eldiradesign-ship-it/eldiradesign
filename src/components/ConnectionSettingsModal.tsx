import React, { useEffect, useRef, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  Check,
  Copy,
  Database,
  FileUp,
  KeyRound,
  Link2,
  Power,
  RotateCcw,
  X,
} from 'lucide-react';
import schemaSql from '../../schema.sql?raw';
import {
  clearManualSupabaseConfig,
  extractErrorMessage,
  generateOneClickConnectLink,
  getSupabaseConfig,
  parseEnvOrConfigText,
  saveManualSupabaseConfig,
  setStorageConnectionMode,
  validateSupabaseInputs,
} from '../lib/supabase';
import { useToast } from './Toast';

interface ConnectionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigUpdated: () => void;
  initialTab?: 'config' | 'sql';
}

const PRODUCTION_MATERIALS_SQL = `-- SQL Tambahan Khusus Tabel production_materials (Aman dijalankan pada database yang sudah aktif)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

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

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_production_materials_updated_at ON public.production_materials;
CREATE TRIGGER trg_production_materials_updated_at
  BEFORE UPDATE ON public.production_materials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.production_materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users full access on production_materials" ON public.production_materials;
CREATE POLICY "Authenticated users full access on production_materials"
  ON public.production_materials FOR ALL
  TO authenticated
  USING (auth.uid() IS NOT NULL)
  WITH CHECK (auth.uid() IS NOT NULL);`;

export function ConnectionSettingsModal({
  isOpen,
  onClose,
  onConfigUpdated,
  initialTab = 'config',
}: ConnectionSettingsModalProps) {
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [source, setSource] = useState<'env' | 'manual' | 'builtin' | 'none'>('none');
  const [activeMode, setActiveMode] = useState<'supabase' | 'local'>('local');
  const [testing, setTesting] = useState(false);
  const [activeTab, setActiveTab] = useState<'config' | 'sql'>(initialTab);
  const [sqlMode, setSqlMode] = useState<'materials' | 'full'>('materials');
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEnv, setCopiedEnv] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = getSupabaseConfig();
    setUrl(cfg.url);
    setAnonKey(cfg.anonKey);
    setSource(cfg.source);
    setActiveMode(cfg.activeMode);
    setActiveTab(initialTab);
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const isEnvLocked = source === 'env';

  const handleSaveAndTest = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateSupabaseInputs(url, anonKey);
    if (validationErr) {
      showToast('error', 'Input Tidak Valid', validationErr);
      return;
    }

    setTesting(true);
    try {
      const testClient = createClient(url.trim(), anonKey.trim(), {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await testClient.auth.getSession();
      if (error && !error.message.toLowerCase().includes('session')) {
        throw error;
      }

      if (isEnvLocked) {
        setStorageConnectionMode('supabase');
      } else {
        saveManualSupabaseConfig(url, anonKey);
      }
      showToast('success', 'Koneksi Berhasil', 'Terhubung ke Supabase Cloud.');
      onConfigUpdated();
      onClose();
    } catch (err) {
      const msg = extractErrorMessage(err, 'Gagal terhubung ke server Supabase.');
      showToast('error', 'Koneksi Gagal', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleQuickSwitchMode = (targetMode: 'supabase' | 'local') => {
    setStorageConnectionMode(targetMode);
    showToast(
      'info',
      targetMode === 'supabase' ? 'Mode Supabase Aktif' : 'Beralih ke Mode Lokal',
      targetMode === 'supabase'
        ? 'Menggunakan konfigurasi Supabase yang tersimpan.'
        : 'Kredensial Supabase tetap disimpan untuk koneksi 1-klik berikutnya.'
    );
    onConfigUpdated();
    onClose();
  };

  const handleResetManual = () => {
    clearManualSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setSource('none');
    setActiveMode('local');
    onConfigUpdated();
    showToast('info', 'Koneksi Dihapus', 'Kredensial manual dihapus dan kembali ke Mode Lokal.');
  };

  const handleCopyOneClickLink = async () => {
    const validationErr = validateSupabaseInputs(url, anonKey);
    if (validationErr) {
      showToast('error', 'Belum Bisa Buat Link', validationErr);
      return;
    }
    try {
      const link = generateOneClickConnectLink(url, anonKey);
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      showToast(
        'success',
        'Link Koneksi 1-Klik Disalin',
        'Simpan/buka link ini di komputer lain untuk terhubung otomatis tanpa mengetik ulang.'
      );
      window.setTimeout(() => setCopiedLink(false), 3000);
    } catch {
      showToast('error', 'Gagal Menyalin Link', 'Browser membatasi akses clipboard.');
    }
  };

  const handleCopyEnvText = async () => {
    const validationErr = validateSupabaseInputs(url, anonKey);
    if (validationErr) {
      showToast('error', 'Belum Bisa Salin .env', validationErr);
      return;
    }
    try {
      const envContent = `VITE_SUPABASE_URL=${url.trim()}\nVITE_SUPABASE_ANON_KEY=${anonKey.trim()}`;
      await navigator.clipboard.writeText(envContent);
      setCopiedEnv(true);
      showToast(
        'success',
        'Format .env Disalin',
        'Tempel di Environment Variables Vercel / hosting lalu lakukan Redeploy agar semua komputer otomatis terhubung.'
      );
      window.setTimeout(() => setCopiedEnv(false), 3000);
    } catch {
      showToast('error', 'Gagal Menyalin', 'Browser membatasi akses clipboard.');
    }
  };

  const handleImportEnvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseEnvOrConfigText(text);
      if (!parsed.url && !parsed.anonKey) {
        showToast(
          'warning',
          'Format Tidak Dikenali',
          'File tidak memuat VITE_SUPABASE_URL atau VITE_SUPABASE_ANON_KEY.'
        );
        return;
      }
      if (parsed.url) setUrl(parsed.url);
      if (parsed.anonKey) setAnonKey(parsed.anonKey);
      showToast('success', 'Kredensial Terbaca', 'Klik "Simpan & Hubungkan" untuk mengaktifkan.');
    } catch {
      showToast('error', 'Gagal Membaca File', 'Pastikan file berformat teks (.env / .txt / .json).');
    } finally {
      e.target.value = '';
    }
  };

  const activeSqlText = sqlMode === 'materials' ? PRODUCTION_MATERIALS_SQL : schemaSql;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(activeSqlText);
      setCopiedSql(true);
      showToast(
        'success',
        'SQL Disalin',
        sqlMode === 'materials'
          ? 'Tempel di Supabase Dashboard → SQL Editor → New Query → Run.'
          : 'Skema lengkap 8 tabel siap dijalankan di SQL Editor Supabase.'
      );
      window.setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      showToast('error', 'Gagal Menyalin', 'Silakan salin manual dari kotak SQL atau file schema.sql.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conn-modal-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-700 border border-blue-100">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h2 id="conn-modal-title" className="text-base font-semibold text-slate-900">
                Pengaturan Koneksi Supabase
              </h2>
              <p className="text-xs text-slate-500">
                Mode aktif:{' '}
                <strong className={activeMode === 'supabase' ? 'text-emerald-700' : 'text-slate-700'}>
                  {activeMode === 'supabase' ? 'Supabase Cloud' : 'Mode Lokal Browser'}
                </strong>
                {source === 'env' && ' · Dari Environment Variable'}
                {source === 'manual' && ' · Profil Tersimpan'}
                {source === 'builtin' && ' · Tersimpan Bawaan Aplikasi'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-200 px-6 pt-3 flex gap-4 bg-slate-50">
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'config'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Kredensial &amp; Akses Multi-Perangkat
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sql')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'sql'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Skema SQL &amp; RLS (schema.sql)
          </button>
        </div>

        {activeTab === 'config' ? (
          <form onSubmit={handleSaveAndTest} className="p-6 space-y-4 overflow-y-auto">
            {/* Quick 1-click actions bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                {!isEnvLocked && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".env,.txt,.json"
                      onChange={handleImportEnvFile}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Muat File .env</span>
                    </button>
                  </>
                )}

                {url && anonKey && (
                  <>
                    <button
                      type="button"
                      onClick={handleCopyOneClickLink}
                      className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100 cursor-pointer"
                    >
                      {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                      <span>{copiedLink ? 'Link Disalin' : 'Salin Link 1-Klik'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleCopyEnvText}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      {copiedEnv ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedEnv ? 'Env Disalin' : 'Salin Format .env'}</span>
                    </button>
                  </>
                )}
              </div>

              {source !== 'none' && (
                <button
                  type="button"
                  onClick={() =>
                    handleQuickSwitchMode(activeMode === 'supabase' ? 'local' : 'supabase')
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    activeMode === 'supabase'
                      ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      : 'bg-emerald-700 text-white hover:bg-emerald-800'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>
                    {activeMode === 'supabase'
                      ? 'Gunakan Mode Lokal'
                      : 'Aktifkan Supabase (1-Klik)'}
                  </span>
                </button>
              )}
            </div>

            {isEnvLocked && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
                Aplikasi membaca <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> dan{' '}
                <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> dari environment variable. Semua komputer otomatis terhubung ke database yang sama.
              </div>
            )}

            {source === 'builtin' && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-950">
                Project URL &amp; Anon Public Key sudah <strong>tersimpan permanen di aplikasi</strong>. Browser atau komputer mana pun yang membuka aplikasi ini otomatis terhubung ke Supabase tanpa perlu setting koneksi ulang.
              </div>
            )}

            {!isEnvLocked && source !== 'builtin' && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700 space-y-1">
                <p className="font-semibold text-slate-900">
                  Agar bisa login dengan username &amp; password yang sama di komputer lain:
                </p>
                <p>
                  1. <strong>Cara Permanen (Vercel/Hosting):</strong> Klik <em>Salin Format .env</em> lalu pasang{' '}
                  <code className="font-mono text-[11px]">VITE_SUPABASE_URL</code> &amp;{' '}
                  <code className="font-mono text-[11px]">VITE_SUPABASE_ANON_KEY</code> di Environment Variables hosting, lalu Redeploy.
                </p>
                <p>
                  2. <strong>Cara Cepat (Tanpa Redeploy):</strong> Klik <em>Salin Link 1-Klik</em>, lalu buka link tersebut di komputer baru sebelum login.
                </p>
              </div>
            )}

            <div>
              <label htmlFor="supabase-url" className="block text-sm font-medium text-slate-700 mb-1.5">
                Project URL Supabase
              </label>
              <input
                id="supabase-url"
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                disabled={isEnvLocked}
                placeholder="https://kodeproyekanda.supabase.co"
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
            </div>

            <div>
              <label htmlFor="supabase-key" className="block text-sm font-medium text-slate-700 mb-1.5">
                Anon Public Key
              </label>
              <textarea
                id="supabase-key"
                rows={3}
                value={anonKey}
                onChange={(e) => setAnonKey(e.target.value)}
                disabled={isEnvLocked}
                placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                required
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 disabled:bg-slate-100 disabled:text-slate-500"
              />
              <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                Gunakan hanya <strong>anon / public key</strong>. Simpan <strong>Link 1-Klik</strong> untuk langsung terhubung di browser lain.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              {source === 'manual' ? (
                <button
                  type="button"
                  onClick={handleResetManual}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Hapus Kredensial
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Tutup
                </button>
                {!isEnvLocked && (
                  <button
                    type="submit"
                    disabled={testing}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {testing ? 'Menguji Koneksi...' : 'Simpan & Hubungkan'}
                  </button>
                )}
              </div>
            </div>
          </form>
        ) : (
          <div className="p-6 flex flex-col gap-3 overflow-hidden flex-1">
            <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-950 space-y-1">
              <p className="font-semibold">Cara Menjalankan SQL di Supabase:</p>
              <p>
                1. Pilih jenis SQL di bawah lalu klik <strong>Salin SQL</strong>.
              </p>
              <p>
                2. Buka <strong>Supabase Dashboard → SQL Editor → New Query</strong>, tempel (Paste), lalu klik <strong>Run</strong>.
              </p>
              <p>
                3. Kembali ke aplikasi dan klik <strong>Muat Ulang</strong> di pojok kanan atas.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setSqlMode('materials')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    sqlMode === 'materials'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Khusus Tabel production_materials
                </button>
                <button
                  type="button"
                  onClick={() => setSqlMode('full')}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    sqlMode === 'full'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  SQL Lengkap (8 Tabel)
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 shrink-0 transition-colors cursor-pointer"
              >
                {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSql ? 'SQL Tersalin' : 'Salin SQL'}
              </button>
            </div>

            <pre className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs font-mono text-slate-100 leading-relaxed max-h-[45vh]">
              {activeSqlText}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
