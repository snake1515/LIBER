-- =====================================================================
-- LIBER · Gestión parroquial (SoftGest)
-- Esquema completo para Supabase. Pégalo en SQL Editor → New query → Run.
-- Se puede correr de nuevo sin romper nada (usa "if not exists").
-- =====================================================================

create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- Parroquias (una base sirve para varias parroquias)
-- ---------------------------------------------------------------------
create table if not exists public.parroquias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  diocesis text not null default 'Diócesis de Cúcuta',
  direccion text,
  nit text,
  telefono text,
  correo text,
  ciudad_expedicion text not null default 'San José de Cúcuta',
  -- valores por defecto de impresión: tamaño (cm de alto), márgenes (cm), letra (pt), formato de fecha
  impresion jsonb not null default '{"alto":"33","mTop":4.6,"mSide":2.6,"fs":13,"fmt":"l"}',
  created_at timestamptz not null default now()
);

-- Usuarios de la app: cada usuario de Supabase Auth pertenece a una parroquia
create table if not exists public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  nombre text,
  rol text not null default 'secretaria' check (rol in ('admin','secretaria','consulta')),
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Funciones de apoyo
-- ---------------------------------------------------------------------
create or replace function public.mi_parroquia() returns uuid
language sql stable security definer set search_path = public as $$
  select parroquia_id from public.perfiles where id = auth.uid() and activo
$$;

create or replace function public.mi_rol() returns text
language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where id = auth.uid() and activo
$$;

-- Normaliza texto para buscar: sin tildes, minúsculas y "y" = "i"
-- (así Echeverry encuentra Echeverri y Girón encuentra Giron)
create or replace function public.liber_norm(t text) returns text
language sql immutable set search_path = public, extensions as $$
  select translate(lower(extensions.unaccent(coalesce(t, ''))), 'y', 'i')
$$;

-- ---------------------------------------------------------------------
-- Clérigos y personal que celebra, da fe o firma
-- ---------------------------------------------------------------------
create table if not exists public.clerigos (
  id uuid primary key default gen_random_uuid(),
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  nombre text not null,
  tratamiento text not null default 'el Presbítero',   -- como va en el texto: "el Presbítero", "Monseñor"
  abreviatura text not null default 'Pbro.',           -- como va en la firma: "Pbro.", "Mons."
  cargo text not null default 'Presbítero',            -- Párroco, Vicario Parroquial, Diácono…
  firma boolean not null default false,                -- puede firmar copias
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Catálogo de libros físicos
-- ---------------------------------------------------------------------
create table if not exists public.libros (
  id uuid primary key default gen_random_uuid(),
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  tipo text not null check (tipo in ('bautismo','confirmacion','primera_comunion','matrimonio','exequias')),
  numero text not null,
  anio_desde int,
  anio_hasta int,
  estado text,          -- bueno, deteriorado, restaurado…
  ubicacion text,       -- archivo, estante…
  notas text,
  created_at timestamptz not null default now(),
  unique (parroquia_id, tipo, numero)
);

-- ---------------------------------------------------------------------
-- Registros: una fila por partida. Empieza como "indice" (datos mínimos)
-- y pasa a "completa" cuando se digita el acta entera.
-- ---------------------------------------------------------------------
create table if not exists public.registros (
  id uuid primary key default gen_random_uuid(),
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  tipo text not null check (tipo in ('bautismo','confirmacion','primera_comunion','matrimonio','exequias','catequesis')),
  libro text not null,
  folio text not null,
  numero text not null,
  numero_alt text,                  -- numeración al margen en libros antiguos
  nombre text not null,
  fecha date,                       -- fecha del sacramento si se conoce
  fecha_aprox text,                 -- "1958", "marzo de 1958"…
  anio int,
  referencia text,                  -- padres o cónyuge, para distinguir homónimos
  dudosos text,                     -- datos ilegibles o por verificar
  estado text not null default 'indice' check (estado in ('indice','completa')),
  datos jsonb not null default '{}',          -- campos propios de cada sacramento
  notas_marginales text[] not null default '{}',
  busqueda text,
  created_by uuid default auth.uid(),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists registros_ubicacion_uk
  on public.registros (parroquia_id, tipo, libro, folio, numero);
create index if not exists registros_busqueda_idx
  on public.registros using gin (busqueda extensions.gin_trgm_ops);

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
drop trigger if exists registros_preparar on public.registros;
create trigger registros_preparar before insert or update on public.registros
  for each row execute function public.registros_preparar();

-- Historial de cambios: cada vez que se corrige una partida queda la versión anterior
create table if not exists public.registros_historial (
  id bigint generated always as identity primary key,
  registro_id uuid not null references public.registros(id) on delete cascade,
  parroquia_id uuid not null,
  antes jsonb not null,
  cambiado_por uuid default auth.uid(),
  cambiado_en timestamptz not null default now()
);
create or replace function public.registros_auditar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.registros_historial (registro_id, parroquia_id, antes)
  values (old.id, old.parroquia_id, to_jsonb(old) - 'busqueda');
  return new;
end $$;
drop trigger if exists registros_auditar on public.registros;
create trigger registros_auditar after update on public.registros
  for each row execute function public.registros_auditar();

-- ---------------------------------------------------------------------
-- Expediciones: cada copia impresa (certificado) queda registrada
-- ---------------------------------------------------------------------
create table if not exists public.expediciones (
  id uuid primary key default gen_random_uuid(),
  parroquia_id uuid not null references public.parroquias(id) on delete cascade,
  registro_id uuid not null references public.registros(id) on delete restrict,
  tipo text not null,
  fecha date not null default current_date,
  firmante_id uuid references public.clerigos(id),
  papel_numero text,                -- número del papel de seguridad
  texto jsonb,                      -- copia exacta de lo impreso
  anulada boolean not null default false,
  motivo_anulacion text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
-- Protección de datos (Ley 1581 de 2012): quién pidió la copia y si firmó la autorización
alter table public.expediciones add column if not exists solicitante jsonb;          -- {nombre, documento, relacion, telefono, correo}
alter table public.expediciones add column if not exists autorizacion_firmada boolean not null default false;
alter table public.parroquias add column if not exists politica_desde date;         -- vigencia de la política de datos
create index if not exists expediciones_fecha_idx on public.expediciones (parroquia_id, created_at desc);

-- ---------------------------------------------------------------------
-- Seguridad a nivel de fila: cada usuario solo ve su parroquia.
-- "consulta" solo lee; "secretaria" y "admin" escriben; solo "admin"
-- borra y cambia los datos de la parroquia.
-- ---------------------------------------------------------------------
alter table public.parroquias enable row level security;
alter table public.perfiles enable row level security;
alter table public.clerigos enable row level security;
alter table public.libros enable row level security;
alter table public.registros enable row level security;
alter table public.registros_historial enable row level security;
alter table public.expediciones enable row level security;

drop policy if exists parroquia_ver on public.parroquias;
create policy parroquia_ver on public.parroquias for select using (id = public.mi_parroquia());
drop policy if exists parroquia_editar on public.parroquias;
create policy parroquia_editar on public.parroquias for update
  using (id = public.mi_parroquia() and public.mi_rol() = 'admin')
  with check (id = public.mi_parroquia());

drop policy if exists perfiles_ver on public.perfiles;
create policy perfiles_ver on public.perfiles for select using (parroquia_id = public.mi_parroquia());

do $$
declare t text;
begin
  foreach t in array array['clerigos','libros','registros','expediciones'] loop
    execute format('drop policy if exists %1$s_ver on public.%1$s', t);
    execute format('create policy %1$s_ver on public.%1$s for select using (parroquia_id = public.mi_parroquia())', t);
    execute format('drop policy if exists %1$s_crear on public.%1$s', t);
    execute format('create policy %1$s_crear on public.%1$s for insert with check (parroquia_id = public.mi_parroquia() and public.mi_rol() in (''admin'',''secretaria''))', t);
    execute format('drop policy if exists %1$s_editar on public.%1$s', t);
    execute format('create policy %1$s_editar on public.%1$s for update using (parroquia_id = public.mi_parroquia() and public.mi_rol() in (''admin'',''secretaria'')) with check (parroquia_id = public.mi_parroquia())', t);
    execute format('drop policy if exists %1$s_borrar on public.%1$s', t);
    if t <> 'expediciones' then
      execute format('create policy %1$s_borrar on public.%1$s for delete using (parroquia_id = public.mi_parroquia() and public.mi_rol() = ''admin'')', t);
    end if;
  end loop;
end $$;

drop policy if exists historial_ver on public.registros_historial;
create policy historial_ver on public.registros_historial for select using (parroquia_id = public.mi_parroquia());

-- ---------------------------------------------------------------------
-- Solicitudes: quién pide el documento, de quién es y si ya se entregó
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- Ping para la tarea de GitHub que mantiene activo el proyecto gratis.
-- No devuelve ningún dato de la parroquia.
-- ---------------------------------------------------------------------
create or replace function public.ping() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int * 0 + 1 from public.parroquias
$$;
grant execute on function public.ping() to anon, authenticated;
