import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim();
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

const validateConfiguration = (): string | null => {
  if (!supabaseUrl || !supabasePublishableKey) return 'SupabaseのURLと公開キーを設定してください。';
  try {
    const url = new URL(supabaseUrl);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
      return 'SupabaseのURLにはHTTPSを指定してください。';
    }
    if (url.hostname.includes('your-project-ref') || supabasePublishableKey.includes('your_key')) {
      return 'Supabaseの接続情報がサンプルのままです。';
    }
  } catch {
    return 'SupabaseのURLの形式が正しくありません。';
  }
  if (supabasePublishableKey.startsWith('sb_secret_')) return 'ブラウザにはSupabaseの公開キーを設定してください。';
  return null;
};

export const supabaseConfigurationError = validateConfiguration();
export const isSupabaseConfigured = supabaseConfigurationError === null;

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabasePublishableKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;
