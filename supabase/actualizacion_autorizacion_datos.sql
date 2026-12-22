-- =====================================================================
-- LIBER · Actualización: política de datos y autorización del solicitante
-- Solo para bases creadas antes de diciembre de 2026.
-- Pégalo en Supabase → SQL Editor → New query → Run. Se puede correr
-- varias veces sin romper nada.
-- =====================================================================

-- Quién pidió cada copia y si firmó la autorización de tratamiento de datos
alter table public.expediciones add column if not exists solicitante jsonb;          -- {nombre, documento, relacion, telefono, correo}
alter table public.expediciones add column if not exists autorizacion_firmada boolean not null default false;

-- Fecha desde la que rige la política de datos de la parroquia
alter table public.parroquias add column if not exists politica_desde date;

-- Avisa a la API de Supabase que hay columnas nuevas
notify pgrst, 'reload schema';
