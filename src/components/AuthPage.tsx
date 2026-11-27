import React, { useState } from 'react';
import { Building2, Database, Lock, Mail, Settings, ShieldCheck } from 'lucide-react';
import { getSupabaseClient, getSupabaseConfig } from '../lib/supabase';
import { useToast } from './Toast';

interface AuthPageProps {
  onOpenConnectionSettings: () => void;
  configRevision: number;
}

export function AuthPage({ onOpenConnectionSettings }: AuthPageProps) {
  const { showToast } = useToast();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const config = getSupabaseConfig();
  const isConfigured = config.source !== 'none';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const client = getSupabaseClient();
    if (!client) {
      showToast(
        'warning',
        'Koneksi Belum Diatur',
        'Silakan isi Project URL dan Anon Key Supabase terlebih dahulu.'
      );
      onOpenConnectionSettings();
      return;
    }

    if (password.length < 6) {
      showToast('error', 'Kata Sandi Terlalu Pendek', 'Minimal 6 karakter.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        showToast('success', 'Berhasil Masuk', 'Selamat datang di Sistem Manajemen Proyek & Gudang.');
      } else {
        const { data, error } = await client.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (data.session) {
          showToast('success', 'Akun Dibuat', 'Akun berhasil didaftarkan dan otomatis masuk.');
        } else {
          showToast(
            'info',
            'Registrasi Berhasil',
            'Silakan cek email Anda untuk konfirmasi sebelum masuk, atau login jika konfirmasi dinonaktifkan.'
          );
          setMode('login');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Autentikasi gagal.';
      showToast('error', mode === 'login' ? 'Gagal Masuk' : 'Gagal Mendaftar', msg);
    } finally {
      setLoading(false);
    }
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
          <div className="flex items-center justify-between gap-2 mb-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {mode === 'login' ? 'Masuk ke Sistem' : 'Daftar Akun Baru'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Akses data proyek dan gudang dilindungi autentikasi.
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0" />
          </div>

          {!isConfigured && (
            <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3.5">
              <p className="text-xs font-medium text-amber-900">
                Koneksi Supabase belum terkonfigurasi.
              </p>
              <p className="text-xs text-amber-800 mt-1">
                Isi environment variable atau klik tombol pengaturan di bawah untuk memasukkan URL &amp; Anon Key.
              </p>
              <button
                type="button"
                onClick={onOpenConnectionSettings}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-amber-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 transition-colors"
              >
                <Database className="h-3.5 w-3.5" />
                Atur Koneksi Sekarang
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 mb-5">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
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
              className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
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
                  ? 'Masuk ke Dashboard'
                  : 'Buat Akun'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              Status DB:{' '}
              <strong className={isConfigured ? 'text-emerald-700' : 'text-amber-700'}>
                {isConfigured ? 'Terkonfigurasi' : 'Belum Diatur'}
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
