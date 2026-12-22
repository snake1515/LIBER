-- =====================================================================
-- Dar de alta una parroquia y su primer usuario (administrador).
--
-- Antes: crea el usuario en Supabase → Authentication → Users → Add user
-- (correo y contraseña, marca "Auto Confirm User").
-- Luego cambia los datos de abajo y ejecuta este archivo en SQL Editor.
-- =====================================================================

with p as (
  insert into public.parroquias (nombre, diocesis, direccion, nit, telefono, correo, ciudad_expedicion)
  values (
    'Parroquia Inmaculado Corazón de María',              -- nombre
    'Diócesis de Cúcuta',                                 -- diócesis
    'Calle 19AN #4-43 Barrio Prados del Norte',           -- dirección
    '807.001.385-2',                                      -- NIT
    '3202678494',                                         -- teléfono
    'parroquia.inmaculadocorazondemaria@diocesisdecucuta.com', -- correo
    'San José de Cúcuta'                                  -- ciudad que va en "expedida en…"
  )
  returning id
)
insert into public.perfiles (id, parroquia_id, nombre, rol)
select u.id, p.id, 'Secretaría parroquial', 'admin'
from p, auth.users u
where u.email = 'CAMBIA-ESTE-CORREO@ejemplo.com';   -- correo del usuario que creaste

-- Para agregar más usuarios a la MISMA parroquia (secretaria o solo consulta):
-- insert into public.perfiles (id, parroquia_id, nombre, rol)
-- select u.id, (select id from public.parroquias where nombre = 'Parroquia Inmaculado Corazón de María'),
--        'Nombre de la persona', 'secretaria'
-- from auth.users u where u.email = 'correo@ejemplo.com';
