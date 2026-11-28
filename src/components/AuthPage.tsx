import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Building2, Database, Lock, Mail, Settings, ShieldCheck } from 'lucide-react';
import {
  AppSession,
  enterQuickLocalMode,
  signInAccount,
  signUpAccount,
} from '../lib/db';
import {
  extractErrorMessage,
  getSupabaseConfig,
  setStorageConnectionMode,
} from '../lib/supabase';
import { useToast } from './Toast';

interface AuthPageProps {
  onOpenConnectionSettings: () => void;
  onAuthenticated: (session: AppSession) => void;
  onConfigUpdated: () => void;
  configRevision: number;
}

export function AuthPage({
  onOpenConnectionSettings,
  onAuthenticated,
  onConfigUpdated,
}: AuthPageProps) {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const config = getSupabaseConfig();
  const isSupabaseConfigured = config.activeMode === 'supabase' && config.hasSavedCredentials;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      showToast('error', 'Kata Sandi Terlalu Pendek', 'Minimal 6 karakter.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const sess = await signInAccount(email, password);
        showToast(
          'success',
          'Berhasil Masuk',
          sess.mode === 'supabase'
            ? 'Terhubung ke database Supabase.'
            : 'Masuk dalam Mode Lokal (penyimpanan browser).'
        );
        onAuthenticated(sess);
      } else {
        const res = await signUpAccount(email, password);
        if (res.session) {
          showToast('success', 'Akun Dibuat', 'Akun berhasil didaftarkan dan otomatis masuk.');
          onAuthenticated(res.session);
        } else if (res.needsConfirmation) {
          showToast(
            'info',
            'Registrasi Berhasil',
            'Silakan cek email Anda untuk konfirmasi sebelum masuk.'
          );
          setMode('login');
        }
      }
    } catch (err) {
      const msg = extractErrorMessage(err, 'Autentikasi gagal.');
      showToast('error', mode === 'login' ? 'Gagal Masuk' : 'Gagal Mendaftar', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLocalLogin = () => {
    const sess = enterQuickLocalMode(email);
    showToast(
      'success',
      'Masuk Mode Lokal',
      'Anda dapat langsung menggunakan aplikasi. Hubungkan Supabase kapan saja via Pengaturan Koneksi.'
    );
    onAuthenticated(sess);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto w-full max-w-md">
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">KonstrukTrack</h1>
            <p className="text-xs text-slate-500">Manajemen Proyek &amp; Inventaris Gudang</p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {mode === 'login' ? 'Masuk ke Sistem' : 'Daftar Akun Baru'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {isSupabaseConfigured
                  ? 'Akses data proyek dan gudang dilindungi autentikasi Supabase.'
                  : 'Mode Lokal siap digunakan langsung tanpa perlu setup database.'}
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0" />
          </div>

          {!isSupabaseConfigured && (
            <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Browser ini belum terhubung ke Supabase Cloud</p>
                  <p className="text-amber-900 mt-0.5 leading-relaxed">
                    Jika Anda ingin login memakai akun &amp; database yang sama dari komputer lain, hubungkan Supabase terlebih dahulu (atau buka Link 1-Klik dari komputer utama).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenConnectionSettings}
                className="inline-flex items-center gap-1.5 rounded-md bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 cursor-pointer"
              >
                <Database className="h-3.5 w-3.5" />
                <span>Hubungkan Supabase Sekarang</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 mb-5">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Daftar Akun
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                Email Pengguna
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@perusahaan.co.id"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                Kata Sandi
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading
                ? 'Memproses...'
                : mode === 'login'
                  ? isSupabaseConfigured
                    ? 'Masuk ke Supabase Cloud'
                    : 'Masuk (Mode Lokal Browser)'
                  : isSupabaseConfigured
                    ? 'Buat Akun Cloud'
                    : 'Buat Akun Lokal'}
            </button>
          </form>

          {!isSupabaseConfigured && (
            <div className="mt-4 pt-4 border-t border-slate-100 space-y-2">
              {config.hasSavedCredentials && (
                <button
                  type="button"
                  onClick={() => {
                    setStorageConnectionMode('supabase');
                    onConfigUpdated();
                    showToast('success', 'Supabase Diaktifkan', 'Koneksi tersimpan telah diaktifkan.');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors cursor-pointer"
                >
                  <Database className="h-4 w-4" />
                  <span>Aktifkan Supabase Tersimpan (1-Klik)</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleQuickLocalLogin}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <span>Masuk Langsung (Tanpa Database)</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <p className="text-[11px] text-center text-slate-500">
                Data disimpan sementara di browser. Anda dapat menghubungkan Supabase kapan saja.
              </p>
            </div>
          )}

          <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Penyimpanan:{' '}
              <strong className={isSupabaseConfigured ? 'text-emerald-700' : 'text-slate-700'}>
                {isSupabaseConfigured ? 'Supabase Cloud' : 'Mode Lokal Browser'}
              </strong>
            </span>
            <button
              type="button"
              onClick={onOpenConnectionSettings}
              className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
            >
              <Settings className="h-3.5 w-3.5" />
              Pengaturan Koneksi
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
