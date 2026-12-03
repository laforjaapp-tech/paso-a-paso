// Crea el cliente de Supabase con la librería LOCAL (lib/supabase-2.119.0.js, cargada en index.html).
// Si falta la clave pública, devuelve null y la app muestra un aviso en vez de romperse.
import { SUPABASE_URL, SUPABASE_CLAVE_ANON, clavePendiente } from './config.mjs';

export function crearCliente() {
  if (clavePendiente()) return null;
  const lib = globalThis.supabase;
  if (!lib?.createClient) throw new Error('No cargó la librería de Supabase (lib/supabase-2.119.0.js).');
  return lib.createClient(SUPABASE_URL, SUPABASE_CLAVE_ANON, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'paso-a-paso-sesion' },
  });
}
