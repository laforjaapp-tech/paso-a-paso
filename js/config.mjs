// Configuración de la app. La clave pública (anon) la pone el dueño al publicar.
// La clave anon es PÚBLICA por diseño: la seguridad la dan las reglas (RLS) y las funciones del servidor.
// NUNCA poner aquí la clave service_role.
export const SUPABASE_URL = 'https://uikyfgmdwksqfqvlzyku.supabase.co';
export const SUPABASE_CLAVE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVpa3lmZ21kd2tzcWZxdmx6eWt1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYyMzI2MDYsImV4cCI6MjExMTgwODYwNn0.vN3FaX_q2lb4ORrgnjJZVHrmUnOSGHMk8_sNJ6z1YvM';

/** true si todavía falta poner la clave pública. */
export const clavePendiente = () => !SUPABASE_CLAVE_ANON || SUPABASE_CLAVE_ANON === 'PENDIENTE_CLAVE_ANON';

export const NOMBRE_APP = 'Paso a Paso';
