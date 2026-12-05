import { createClient, SupabaseClient } from '@supabase/supabase-js';

const STORAGE_URL_KEY = 'konstruktrack_supabase_url';
const STORAGE_ANON_KEY = 'konstruktrack_supabase_anon_key';
const STORAGE_MODE_KEY = 'konstruktrack_storage_mode'; // 'supabase' | 'local'

const DEFAULT_SUPABASE_URL = 'https://tqtetmprkkvccezenjad.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_Ezbu4nu_K51dCMAIgxAqTA_FdduOWVu';

export interface SupabaseConfigInfo {
  url: string;
  anonKey: string;
  source: 'env' | 'manual' | 'builtin' | 'none';
  activeMode: 'supabase' | 'local';
  hasSavedCredentials: boolean;
}

function cleanValue(val: string | undefined | null): string {
  return (val || '').trim();
}

function getPreferredMode(): 'supabase' | 'local' {
  try {
    const mode = localStorage.getItem(STORAGE_MODE_KEY);
    if (mode === 'local') return 'local';
  } catch {
    // Ignore storage errors
  }
  return 'supabase';
}

export function getSupabaseConfig(): SupabaseConfigInfo {
  const envUrl = cleanValue(import.meta.env.VITE_SUPABASE_URL as string | undefined);
  const envKey = cleanValue(import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined);
  const preferredMode = getPreferredMode();

  if (envUrl && envKey) {
    return {
      url: envUrl,
      anonKey: envKey,
      source: 'env',
      activeMode: preferredMode,
      hasSavedCredentials: true,
    };
  }

  try {
    const manualUrl = cleanValue(localStorage.getItem(STORAGE_URL_KEY));
    const manualKey = cleanValue(localStorage.getItem(STORAGE_ANON_KEY));
    if (manualUrl && manualKey) {
      return {
        url: manualUrl,
        anonKey: manualKey,
        source: 'manual',
        activeMode: preferredMode,
        hasSavedCredentials: true,
      };
    }
  } catch {
    // Ignore storage access errors
  }

  const builtinUrl = cleanValue(DEFAULT_SUPABASE_URL);
  const builtinKey = cleanValue(DEFAULT_SUPABASE_ANON_KEY);
  if (builtinUrl && builtinKey) {
    return {
      url: builtinUrl,
      anonKey: builtinKey,
      source: 'builtin',
      activeMode: preferredMode,
      hasSavedCredentials: true,
    };
  }

  return {
    url: '',
    anonKey: '',
    source: 'none',
    activeMode: 'local',
    hasSavedCredentials: false,
  };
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
    // Non-JWT publishable keys (sb_publishable_...) are also valid
  }

  return null;
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey || cfg.activeMode === 'local') {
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
  localStorage.setItem(STORAGE_MODE_KEY, 'supabase');
  cachedClient = null;
  cachedSignature = '';
}

export function setStorageConnectionMode(mode: 'supabase' | 'local'): void {
  localStorage.setItem(STORAGE_MODE_KEY, mode);
  cachedClient = null;
  cachedSignature = '';
}

export function clearManualSupabaseConfig(): void {
  localStorage.removeItem(STORAGE_URL_KEY);
  localStorage.removeItem(STORAGE_ANON_KEY);
  localStorage.removeItem(STORAGE_MODE_KEY);
  cachedClient = null;
  cachedSignature = '';
}

export function generateOneClickConnectLink(url: string, anonKey: string): string {
  const payload = JSON.stringify({ u: url.trim(), k: anonKey.trim() });
  const bytes = new TextEncoder().encode(payload);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64Url = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${window.location.origin}/#sb_connect=${base64Url}`;
}

export function consumeConnectionHashFromUrl(): {
  applied: boolean;
  error?: string;
} {
  try {
    const hash = window.location.hash || '';
    if (!hash.startsWith('#sb_connect=')) {
      return { applied: false };
    }
    const token = hash.slice('#sb_connect='.length);
    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const decoded = JSON.parse(new TextDecoder().decode(bytes)) as { u?: string; k?: string };
    const url = (decoded.u || '').trim();
    const key = (decoded.k || '').trim();
    const validationErr = validateSupabaseInputs(url, key);
    window.history.replaceState(null, '', window.location.pathname + window.location.search);

    if (validationErr) {
      return { applied: false, error: validationErr };
    }
    saveManualSupabaseConfig(url, key);
    return { applied: true };
  } catch {
    return { applied: false, error: 'Link koneksi 1-klik tidak valid.' };
  }
}

export function parseEnvOrConfigText(raw: string): { url?: string; anonKey?: string } {
  const urlMatch = raw.match(/(?:VITE_SUPABASE_URL|SUPABASE_URL|url)\s*[:=]\s*["']?(https:\/\/[^\s"']+)["']?/i);
  const keyMatch = raw.match(
    /(?:VITE_SUPABASE_ANON_KEY|SUPABASE_ANON_KEY|anonKey|anon_key)\s*[:=]\s*["']?([^\s"',}]+)["']?/i
  );
  return {
    url: urlMatch?.[1]?.trim(),
    anonKey: keyMatch?.[1]?.trim(),
  };
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err || fallback;
  if (err instanceof Error) return err.message || fallback;

  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const message = typeof obj.message === 'string' ? obj.message : '';
    const details = typeof obj.details === 'string' ? obj.details : '';
    const hint = typeof obj.hint === 'string' ? obj.hint : '';
    const code = typeof obj.code === 'string' ? obj.code : '';

    const lowerMsg = message.toLowerCase();
    if (
      code === '42P01' ||
      code === 'PGRST205' ||
      lowerMsg.includes('does not exist') ||
      lowerMsg.includes('schema cache')
    ) {
      return `Tabel/kolom database belum sesuai atau belum dibuat (${code || message}). Jalankan ulang script schema.sql di SQL Editor Supabase.`;
    }
    if (code === '42501' || lowerMsg.includes('row-level security')) {
      return `Ditolak oleh Row Level Security (${message}). Jalankan kebijakan RLS pada schema.sql di SQL Editor Supabase.`;
    }

    const parts = [message, details, hint].filter(Boolean);
    if (parts.length > 0) {
      return code ? `[${code}] ${parts.join(' — ')}` : parts.join(' — ');
    }
  }

  return fallback;
}
