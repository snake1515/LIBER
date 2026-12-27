-- =====================================================================
-- LIBER · Actualización: solicitudes, certificado de catequesis y padres
-- en el índice. Pégalo en Supabase → SQL Editor → New query → Run.
-- Incluye también la actualización anterior (autorización de datos), así
-- que basta con correr este archivo. Se puede repetir sin romper nada.
-- =====================================================================

-- Autorización de datos (actualización anterior)
alter table public.expediciones add column if not exists solicitante jsonb;
alter table public.expediciones add column if not exists autorizacion_firmada boolean not null default false;
alter table public.parroquias add column if not exists politica_desde date;

-- Certificado de catequesis (las primeras comuniones ya guardadas se conservan)
alter table public.registros drop constraint if exists registros_tipo_check;
alter table public.registros add constraint registros_tipo_check
  check (tipo in ('bautismo','confirmacion','primera_comunion','matrimonio','exequias','catequesis'));

-- La búsqueda también encuentra por los padres de los esposos
create or replace function public.registros_preparar() returns trigger
language plpgsql set search_path = public as $$
begin
  new.busqueda := public.liber_norm(concat_ws(' ',
    new.nombre, new.referencia, new.datos->>'padre', new.datos->>'madre',
    new.datos->>'novioPadre', new.datos->>'novioMadre', new.datos->>'noviaPadre', new.datos->>'noviaMadre',
    new.datos->>'padrinos', 'l' || new.libro, 'f' || new.folio));
  if new.anio is null and new.fecha is not null then
    new.anio := extract(year from new.fecha)::int;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

-- Solicitudes
create table if not exists public.solicitudes (
  id uuid primary key default gen_random_uuid(),
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  fecha date not null default current_date,
  solicitante jsonb not null,       -- {nombre, documento, relacion, telefono, correo}
  tipo text not null,               -- bautismo, confirmacion, matrimonio, exequias, catequesis, paz_y_salvo, otro
  titular text not null,            -- de quién es la partida
  libro text,
  folio text,
  numero text,
  registro_id uuid references public.registros(id) on delete set null,
  autorizacion_firmada boolean not null default false,
  estado text not null default 'pendiente' check (estado in ('pendiente','elaborada','entregada','anulada')),
  papel_numero text,                -- consecutivo del papel membretado
  fecha_entrega date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists solicitudes_fecha_idx on public.solicitudes (parroquia_id, created_at desc);
alter table public.solicitudes enable row level security;
grant select, insert, update on public.solicitudes to authenticated;
drop policy if exists solicitudes_ver on public.solicitudes;
create policy solicitudes_ver on public.solicitudes for select using (parroquia_id = public.mi_parroquia());
drop policy if exists solicitudes_crear on public.solicitudes;
create policy solicitudes_crear on public.solicitudes for insert
  with check (parroquia_id = public.mi_parroquia() and public.mi_rol() in ('admin','secretaria'));
drop policy if exists solicitudes_editar on public.solicitudes;
create policy solicitudes_editar on public.solicitudes for update
  using (parroquia_id = public.mi_parroquia() and public.mi_rol() in ('admin','secretaria'))
  with check (parroquia_id = public.mi_parroquia());

-- Avisa a la API de Supabase que hay cambios
notify pgrst, 'reload schema';
