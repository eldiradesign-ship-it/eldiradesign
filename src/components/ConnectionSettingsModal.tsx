import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { Check, Copy, Database, KeyRound, RotateCcw, X } from 'lucide-react';
import schemaSql from '../../schema.sql?raw';
import {
  clearManualSupabaseConfig,
  getSupabaseConfig,
  saveManualSupabaseConfig,
  validateSupabaseInputs,
} from '../lib/supabase';
import { useToast } from './Toast';

interface ConnectionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfigUpdated: () => void;
}

export function ConnectionSettingsModal({
  isOpen,
  onClose,
  onConfigUpdated,
}: ConnectionSettingsModalProps) {
  const { showToast } = useToast();
  const [url, setUrl] = useState('');
  const [anonKey, setAnonKey] = useState('');
  const [source, setSource] = useState<'env' | 'manual' | 'none'>('none');
  const [testing, setTesting] = useState(false);
  const [activeTab, setActiveTab] = useState<'config' | 'sql'>('config');
  const [copiedSql, setCopiedSql] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = getSupabaseConfig();
    setUrl(cfg.url);
    setAnonKey(cfg.anonKey);
    setSource(cfg.source);
    setActiveTab('config');
  }, [isOpen]);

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

      if (!isEnvLocked) {
        saveManualSupabaseConfig(url, anonKey);
      }
      showToast('success', 'Koneksi Berhasil', 'Konfigurasi Supabase telah tersimpan dan siap digunakan.');
      onConfigUpdated();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal terhubung ke server Supabase.';
      showToast('error', 'Koneksi Gagal', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleResetManual = () => {
    clearManualSupabaseConfig();
    setUrl('');
    setAnonKey('');
    setSource('none');
    onConfigUpdated();
    showToast('info', 'Konfigurasi Dihapus', 'Pengaturan koneksi manual telah dikosongkan.');
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(schemaSql);
      setCopiedSql(true);
      showToast('success', 'SQL Disalin', 'Skema database & RLS siap ditempel ke SQL Editor Supabase.');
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
                Sumber aktif:{' '}
                <span className="font-medium text-slate-700">
                  {source === 'env'
                    ? 'Environment Variable (.env)'
                    : source === 'manual'
                      ? 'Konfigurasi Manual Browser'
                      : 'Belum Terkonfigurasi'}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="border-b border-slate-200 px-6 pt-3 flex gap-4 bg-slate-50">
          <button
            type="button"
            onClick={() => setActiveTab('config')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === 'config'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Kredensial Koneksi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sql')}
            className={`pb-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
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
            {isEnvLocked && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900">
                Aplikasi saat ini menggunakan <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> dan{' '}
                <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> dari environment variable.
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
                Gunakan hanya <strong>anon / public key</strong>. Jangan pernah memasukkan service_role key.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              {source === 'manual' ? (
                <button
                  type="button"
                  onClick={handleResetManual}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                  Hapus Koneksi Manual
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Batal
                </button>
                {!isEnvLocked && (
                  <button
                    type="submit"
                    disabled={testing}
                    className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
                  >
                    {testing ? 'Menguji Koneksi...' : 'Simpan & Uji Koneksi'}
                  </button>
                )}
              </div>
            </div>
          </form>
        ) : (
          <div className="p-6 flex flex-col gap-3 overflow-hidden flex-1">
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-slate-600">
                Salin SQL ini dan jalankan di menu <strong>SQL Editor</strong> pada dashboard Supabase Anda untuk
                membuat 7 tabel beserta kebijakan RLS.
              </p>
              <button
                type="button"
                onClick={handleCopySql}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 shrink-0 transition-colors"
              >
                {copiedSql ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedSql ? 'Tersalin' : 'Salin SQL'}
              </button>
            </div>
            <pre className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs font-mono text-slate-100 leading-relaxed max-h-[50vh]">
              {schemaSql}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
