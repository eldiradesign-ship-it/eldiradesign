import { createClient, SupabaseClient } from '@supabase/supabase-js';

const STORAGE_URL_KEY = 'konstruktrack_supabase_url';
const STORAGE_ANON_KEY = 'konstruktrack_supabase_anon_key';

export interface SupabaseConfigInfo {
  url: string;
  anonKey: string;
  source: 'env' | 'manual' | 'none';
}

function cleanValue(val: string | undefined | null): string {
  return (val || '').trim();
}

export function getSupabaseConfig(): SupabaseConfigInfo {
  const envUrl = cleanValue(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const envKey = cleanValue(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);

  if (envUrl && envKey) {
    return { url: envUrl, anonKey: envKey, source: 'env' };
  }

  try {
    const manualUrl = cleanValue(localStorage.getItem(STORAGE_URL_KEY));
    const manualKey = cleanValue(localStorage.getItem(STORAGE_ANON_KEY));
    if (manualUrl && manualKey) {
      return { url: manualUrl, anonKey: manualKey, source: 'manual' };
    }
  } catch {
    // Ignore storage access errors in restricted environments
  }

  return { url: '', anonKey: '', source: 'none' };
}

export function validateSupabaseInputs(url: string, anonKey: string): string | null {
  const trimmedUrl = url.trim();
  const trimmedKey = anonKey.trim();

  if (!trimmedUrl) return 'Project URL Supabase wajib diisi.';
  try {
    const parsed = new URL(trimmedUrl);
    if (parsed.protocol !== 'https:') {
      return 'Project URL Supabase harus menggunakan protokol https://.';
    }
  } catch {
    return 'Format Project URL Supabase tidak valid (contoh: https://xyzproject.supabase.co).';
  }

  if (!trimmedKey || trimmedKey.length < 20) {
    return 'Anon Public Key Supabase wajib diisi dengan benar.';
  }

  // Prevent accidentally pasting a service_role JWT key in the browser
  try {
    const parts = trimmedKey.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
      if (payload?.role === 'service_role') {
        return 'Demi keamanan, jangan gunakan service_role key di browser. Gunakan anon public key.';
      }
    }
  } catch {
    // Non-JWT publishable keys (sb_publishable_...) are also valid in newer Supabase projects
  }

  return null;
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    cachedClient = null;
    cachedSignature = '';
    return null;
  }

  const signature = `${cfg.url}::${cfg.anonKey}`;
  if (cachedClient && cachedSignature === signature) {
    return cachedClient;
  }

  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  cachedSignature = signature;
  return cachedClient;
}

export function saveManualSupabaseConfig(url: string, anonKey: string): void {
  localStorage.setItem(STORAGE_URL_KEY, url.trim());
  localStorage.setItem(STORAGE_ANON_KEY, anonKey.trim());
  cachedClient = null;
  cachedSignature = '';
}

export function clearManualSupabaseConfig(): void {
  localStorage.removeItem(STORAGE_URL_KEY);
  localStorage.removeItem(STORAGE_ANON_KEY);
  cachedClient = null;
  cachedSignature = '';
}
