import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';
import { config, hasBackend } from '@/lib/config';

let client: SupabaseClient | null = null;

/** The Supabase client, or null when the app runs without a backend (OpenStreetMap only). */
export function getSupabase(): SupabaseClient | null {
  if (!hasBackend()) return null;
  if (!client) {
    client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
      },
    });
  }
  return client;
}

export class BackendMissingError extends Error {
  constructor() {
    super('Travelling Guide server is not connected');
    this.name = 'BackendMissingError';
  }
}

export function requireSupabase(): SupabaseClient {
  const sb = getSupabase();
  if (!sb) throw new BackendMissingError();
  return sb;
}
