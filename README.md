# Liber · Gestión parroquial

Aplicación de **SoftGest** para parroquias católicas: libros sacramentales en digital,
índice de partidas antiguas y expedición de actas sobre el papel de seguridad de la diócesis.

**Arquitectura:** sitio estático (HTML/CSS/JS, sin build) en Render + Supabase como base
de datos, autenticación y seguridad. Igual que la tienda JK2M: **Static Site gratis que no
se duerme**. Una tarea de GitHub (`.github/workflows/supabase-activo.yml`) llama a Supabase
cada 3 días para que el plan gratuito no pause el proyecto.

## Qué hace

- **Expedir actas de bautismo, confirmación y matrimonio, y certificados de catequesis
  (primera comunión o confirmación) y de exequias:** formulario + vista previa en vivo sobre hoja oficio
  (21,6 × 33 o 21,6 × 35,6 cm), con las zonas preimpresas del papel marcadas, fechas en
  letras o números, notas marginales y edición manual del texto de una copia.
- **Imprimir y registrar:** guarda la partida, registra la copia (fecha, quién firmó,
  número del papel de seguridad y el texto exacto impreso) e imprime solo el texto.
- **Imprimir prueba:** imprime con las zonas preimpresas dibujadas, para calibrar los
  márgenes en hoja blanca.
- **Índice:** partidas antiguas con datos mínimos (libro, folio, número, número al
  margen, nombre, fecha exacta o aproximada, padres, cónyuge, datos por verificar). Los padres
  pasan solos al acta.
  Búsqueda sin tildes y con y = i (Echeverry encuentra Echeverri). «Completar acta» lleva la
  partida al formulario.
- **Expedidos:** historial de copias, con opción de anular (hoja dañada, etc.).
- **Libros:** catálogo de libros físicos con años, estado y ubicación.
- **Clérigos:** párroco, vicarios, diáconos… con tratamiento, abreviatura, cargo y quién
  puede firmar copias.
- **Parroquia:** datos del encabezado e impresión por defecto.
- **Solicitudes:** se registra quién pide el documento y de quién es (buscándolo en el índice),
  y se imprime en hoja carta la solicitud con la autorización de datos (Ley 1581 de 2012) ya
  llena. A mano quedan la firma, la fecha de entrega y el Nº del papel membretado. «Elaborar»
  abre la partida; sin solicitud firmada no se imprime. Estados: pendiente, lista, entregada.
- **Descargas:** política de tratamiento de datos (con los datos de la parroquia) y formato
  de autorización en blanco, para imprimir o guardar como PDF.
- **Seguridad:** cada usuario solo ve su parroquia. Roles: `admin`, `secretaria`
  (escribe) y `consulta` (solo lee). Cada corrección de una partida guarda la versión
  anterior en `registros_historial`.

Próxima fase: constancias (paz y salvo, idoneidad de padrinos, soltería), notas marginales
automáticas, fotos de folios e importación desde Excel.

## Puesta en marcha (todo desde la web, sin consola)

### 1. Supabase
1. En https://supabase.com crea un proyecto nuevo (gratis).
2. **SQL Editor → New query**: pega todo `supabase/schema.sql` y dale **Run**.
3. **Authentication → Users → Add user**: crea el usuario de la secretaría
   (correo y contraseña, marca *Auto Confirm User*).
4. **SQL Editor → New query**: pega `supabase/alta_parroquia.sql`, cambia los datos de la
   parroquia y el correo del usuario, y dale **Run**.
5. **Project Settings → API**: copia la *Project URL* y la *anon public key*.

> **¿Ya tenías Liber instalado?** Corre `supabase/actualizacion_solicitudes_catequesis.sql` en el
> SQL Editor (incluye las actualizaciones anteriores). Luego, en **Parroquia**, llena NIT,
> dirección, correo, teléfono y «Política de datos vigente desde».

### 2. Configurar el sitio
En GitHub, abre `public/config.js`, pulsa el lápiz (editar) y pega la URL y la anon key.
Guarda con *Commit changes*.

### 3. Render
1. **New → Static Site** y conecta este repositorio.
2. *Publish directory*: `public`. *Build command*: déjalo vacío o `echo ok`.
3. Despliega. (También puedes usar **New → Blueprint** con `render.yaml`.)

### 4. Primer uso
1. Entra con el usuario creado.
2. **Clérigos:** agrega al párroco y vicarios; marca «Puede firmar copias» en quien firma.
3. **Libros:** registra los libros físicos.
4. **Expedir acta → Imprimir prueba** en una hoja blanca oficio, ajusta márgenes y letra,
   y guárdalos en **Parroquia → Impresión por defecto**.
5. Al imprimir: en el diálogo del navegador elige tamaño **Oficio/Legal**, márgenes
   **Ninguno** y escala **100 %**.

## Archivos

```
public/            → el sitio (index.html, styles.css, app.js, config.js)
supabase/          → schema.sql y alta_parroquia.sql
render.yaml        → despliegue como Static Site
.github/workflows/ → tarea que mantiene activo Supabase
```

Desarrollado por **SoftGest**.
