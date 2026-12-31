/* =====================================================================
   Liber · Gestión parroquial (SoftGest)
   Sitio estático + Supabase. Todo el acceso a datos está protegido por
   las reglas de seguridad (RLS) de supabase/schema.sql.
   ===================================================================== */
'use strict';

const sb = window.supabase.createClient(window.SUPABASE_CONFIG.url, window.SUPABASE_CONFIG.anonKey);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const val = id => $(id).value.trim();

const TIPOS = { bautismo: 'Bautismo', confirmacion: 'Confirmación', primera_comunion: 'Primera comunión', matrimonio: 'Matrimonio', exequias: 'Exequias', catequesis: 'Catequesis' };
// La primera comunión ya no se expide como acta: solo se conserva para abrir registros viejos.
const TIPOS_LIBRO = ['bautismo', 'confirmacion', 'matrimonio', 'exequias'];
const DOCS = { bautismo: 'Acta de bautismo', confirmacion: 'Acta de confirmación', matrimonio: 'Acta de matrimonio', catequesis: 'Certificado de catequesis', exequias: 'Certificado de exequias', paz_y_salvo: 'Paz y salvo', otro: 'Otro documento' };
const nomDoc = t => DOCS[t] || TIPOS[t] || t;
const ubic = r => !r || !r.libro ? '' : r.tipo === 'catequesis' ? `Certificado Nº ${r.numero} de ${r.folio}` : `L ${r.libro} · F ${r.folio || '—'} · Nº ${r.numero || '—'}`;
const S = { perfil: null, parroquia: null, clerigos: [], libros: [], reg: null, manual: false, solicitudes: [], sol: null, zReg: null, volver: false, idxEdit: null, libEdit: null, cleEdit: null };

/* ---------- utilidades ---------- */
let toastT;
function toast(msg, err) {
  const t = $('toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), err ? 6000 : 3000);
}
const faltaBase = e => !!e && ['PGRST204', 'PGRST205', '42703', '42P01', '23514'].includes(e.code);
function fallo(error, msg) {
  console.error(error);
  if (error && error.code === '23505') return toast('Ya existe una partida o libro con esos mismos datos (libro, folio y número).', true);
  if (error && error.code === '42501') return toast('Su usuario no tiene permiso para esta acción.', true);
  if (faltaBase(error)) return toast('Falta actualizar la base de datos: ejecute supabase/actualizacion_solicitudes_catequesis.sql en Supabase (SQL Editor).', true);
  toast(msg || 'No se pudo completar la acción. Revise la conexión e intente de nuevo.', true);
}
function hoy() { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
// Normaliza igual que la base de datos: sin tildes, minúsculas, y = i
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/y/g, 'i');
function preguntar(titulo, texto, etiqueta, inicial) {
  return new Promise(res => {
    const d = $('dlg');
    $('dlgT').textContent = titulo; $('dlgP').textContent = texto || '';
    $('dlgL').hidden = !etiqueta;
    if (etiqueta) { $('dlgL').firstChild.textContent = etiqueta; $('dlgI').value = inicial || ''; }
    d.onclose = () => res(d.returnValue === 'si' ? (etiqueta ? $('dlgI').value.trim() : true) : null);
    d.returnValue = ''; d.showModal();
    if (etiqueta) $('dlgI').focus();
  });
}

/* ---------- fechas en letras ---------- */
const U = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DEC = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CEN = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
function letras(n) {
  if (n < 30) return U[n];
  if (n < 100) return DEC[Math.floor(n / 10)] + (n % 10 ? ' y ' + U[n % 10] : '');
  if (n < 1000) return n === 100 ? 'cien' : CEN[Math.floor(n / 100)] + (n % 100 ? ' ' + letras(n % 100) : '');
  const m = Math.floor(n / 1000), r = n % 1000;
  return (m === 1 ? 'mil' : letras(m) + ' mil') + (r ? ' ' + letras(r) : '');
}
const MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
function fecha(s, modo) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return '____';
  const y = +m[1], mo = +m[2], d = +m[3];
  return modo === 'l'
    ? `${d === 1 ? 'primero' : letras(d)} (${m[3]}) de ${MES[mo - 1]} de ${letras(y)} (${y})`
    : `${m[3]} de ${MES[mo - 1]} de ${y}`;
}

/* =====================================================================
   INGRESO
   ===================================================================== */
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('lgErr').textContent = ''; $('lgBtn').disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email: val('lgEmail'), password: $('lgPass').value });
  $('lgBtn').disabled = false;
  if (error) { $('lgErr').textContent = 'Correo o contraseña incorrectos.'; return; }
  $('lgPass').value = '';
  iniciar();
});
$('salir').addEventListener('click', async () => { await sb.auth.signOut(); location.hash = ''; mostrarLogin(); });
function mostrarLogin() { $('app').hidden = true; $('login').hidden = false; $('lgEmail').focus(); }

async function iniciar() {
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return mostrarLogin();
  const { data: perfil, error } = await sb.from('perfiles').select('*, parroquias(*)').eq('id', user.id).maybeSingle();
  if (error || !perfil || !perfil.activo) {
    await sb.auth.signOut(); mostrarLogin();
    $('lgErr').textContent = 'Este usuario no tiene una parroquia asignada. Comuníquese con el administrador.';
    return;
  }
  S.perfil = perfil; S.parroquia = perfil.parroquias;
  $('hdrUser').textContent = `${perfil.nombre || user.email} · ${perfil.rol}`;
  $('login').hidden = true; $('app').hidden = false;
  await Promise.all([cargarClerigos(), cargarLibros(), cargarSolicitudes()]);
  pintarParroquia(); aplicarImpresion(S.parroquia.impresion || {});
  $('fExp').value = hoy();
  if (S.perfil.rol === 'consulta') document.querySelectorAll('#btnGuardar,#btnImprimir,#btnSolNueva,#zGuardar,#zImprimir,#iGuardar,#lGuardar,#cGuardar,#pGuardar').forEach(b => b.disabled = true);
  nuevaPartida();
  ir();
}

/* =====================================================================
   NAVEGACIÓN
   ===================================================================== */
const VISTAS = ['solicitudes', 'expedir', 'indice', 'historial', 'libros', 'clerigos', 'descargas', 'config', 'cuenta'];
function ir() {
  const v = VISTAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'expedir';
  VISTAS.forEach(x => { $('v-' + x).hidden = x !== v; });
  document.querySelectorAll('.nav a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'expedir') layout();
  if (v === 'solicitudes') { pintarSolicitudes(); cargarSolicitudes(); }
  if (v === 'indice') buscar();
  if (v === 'historial') cargarHistorial();
  if (v === 'libros') pintarLibros();
  if (v === 'clerigos') pintarClerigos();
  if (v === 'descargas') pintarDescargas();
  if (v === 'config') pintarConfig();
  if (v === 'cuenta') pintarCuenta();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', () => { if (!$('app').hidden) ir(); });

/* =====================================================================
   PARROQUIA Y CATÁLOGOS
   ===================================================================== */
function pintarParroquia() {
  const p = S.parroquia;
  $('hdrParroquia').textContent = p.nombre;
  $('dDio').textContent = (p.diocesis || '').toUpperCase();
  $('dPar').textContent = (p.nombre || '').toUpperCase();
  pintarEncabezado(ACTAS[S.tipo].modelo);
  $('preDio').textContent = (p.diocesis || '').toUpperCase();
}
// modelo = encabezado del modelo de la diócesis: NIT, dirección y teléfono, uno por línea
function pintarEncabezado(modelo) {
  const p = S.parroquia || {}, tel = p.telefono;
  $('dNit').textContent = modelo ? (p.nit ? 'NIT ' + p.nit : '') : [p.nit && 'NIT. ' + p.nit, tel && 'Tel. ' + tel].filter(Boolean).join(' · ');
  $('dDir').textContent = modelo ? (p.direccion || '').toUpperCase() : p.direccion || '';
  $('dMail').textContent = modelo ? (tel ? 'TELÉFONO ' + tel : '') : p.correo || '';
}
function aplicarImpresion(i) {
  $('size').value = i.alto || '33';
  $('mTop').value = i.mTop ?? 4.6;
  $('mSide').value = i.mSide ?? 2.6;
  $('fs').value = i.fs ?? 13;
  $('fmt').value = i.fmt || 'l';
}
async function cargarClerigos() {
  const { data, error } = await sb.from('clerigos').select('*').order('activo', { ascending: false }).order('nombre');
  if (error) return fallo(error, 'No se pudieron cargar los clérigos.');
  S.clerigos = data;
  const opt = list => list.map(c => `<option value="${esc(c.id)}">${esc(c.abreviatura + ' ' + c.nombre)} · ${esc(c.cargo)}</option>`).join('');
  const act = S.clerigos.filter(c => c.activo);
  const keep = ['ministro', 'doyfe', 'firma'].map(id => $(id).value);
  $('ministro').innerHTML = opt(S.clerigos) + '<option value="otro">Otro (escribir nombre)</option>';
  $('doyfe').innerHTML = opt(S.clerigos) + '<option value="otro">Otro (escribir nombre)</option>';
  const firmantes = act.filter(c => c.firma);
  $('firma').innerHTML = firmantes.length ? opt(firmantes) : '<option value="">Configure quién firma en Clérigos</option>';
  ['ministro', 'doyfe', 'firma'].forEach((id, k) => { if (keep[k] && [...$(id).options].some(o => o.value === keep[k])) $(id).value = keep[k]; });
}
async function cargarLibros() {
  const { data, error } = await sb.from('libros').select('*').order('tipo').order('numero');
  if (error) return fallo(error, 'No se pudieron cargar los libros.');
  S.libros = data;
  dlLibros();
}
function dlLibros(tipo) {
  const t = tipo || 'bautismo';
  $('dlLibros').innerHTML = S.libros.filter(l => l.tipo === t).map(l => `<option value="${esc(l.numero)}">${l.anio_desde ? esc(l.anio_desde + '–' + (l.anio_hasta || '')) : ''}</option>`).join('');
}
const tipoOpts = l => l.map(k => `<option value="${k}">${TIPOS[k]}</option>`).join('');
$('qTipo').insertAdjacentHTML('beforeend', tipoOpts([...TIPOS_LIBRO, 'catequesis']));
$('iTipo').innerHTML = tipoOpts(TIPOS_LIBRO);
$('lTipo').innerHTML = tipoOpts(TIPOS_LIBRO);
// Al editar algo viejo de primera comunión, agrega su opción a la lista
function ponerTipo(id, t) {
  if (![...$(id).options].some(o => o.value === t)) $(id).insertAdjacentHTML('beforeend', tipoOpts([t]));
  $(id).value = t;
}

/* =====================================================================
   EXPEDIR: una plantilla por tipo de acta
   ===================================================================== */
// Definición de cada acta: campos del formulario y texto que se imprime.
// Tipos de campo: texto (por defecto), date, num, sexo, civil o una lista [valor, etiqueta]. full = ocupa toda la fila.
// sinLibro = no sale de un libro sacramental (sin libro/folio/número, ministro ni notas marginales).
const ACTAS = {
  bautismo: {
    titulo: 'ACTA DE BAUTISMO', fecha: 'Fecha del bautismo', ministro: 'Ministro que bautizó', persona: 'Bautizado',
    grupos: [
      ['Datos del bautizado', [['sexo', 'Sexo', 'sexo'], ['fNac', 'Fecha de nacimiento', 'date'], ['lNac', 'Lugar de nacimiento'], ['nuip', 'NUIP (opcional)']]],
      ['Familia y padrinos', [['padre', 'Padre'], ['madre', 'Madre'], ['abP', 'Abuelos paternos', 0, 1], ['abM', 'Abuelos maternos', 0, 1], ['padrinos', 'Padrinos', 0, 1]]]
    ],
    texto: (d, k) => `En la ${k.PAR}, a ${k.F}, ${k.MIN} bautizó solemnemente a ${d.sexo === 'f' ? 'una niña nacida' : 'un niño nacido'} en ${k.v('lNac', '____')}, el ${k.f(d.fNac)}, a quien llamó <b>${k.NOM}</b>.${d.nuip ? ` NUIP: ${k.v('nuip')}.` : ''} ${k.hijo} de: ${k.v('padre')} y ${k.v('madre')}. Abuelos Paternos: ${k.v('abP')}. Abuelos Maternos: ${k.v('abM')}. Padrinos: ${k.v('padrinos')}. Doy fe: ${k.FE}`
  },
  confirmacion: {
    titulo: 'ACTA DE CONFIRMACIÓN', fecha: 'Fecha de la confirmación', ministro: 'Ministro que confirmó', persona: 'Confirmado',
    grupos: [
      ['Datos del confirmado', [['sexo', 'Sexo', 'sexo'], ['bauParroquia', 'Bautizado(a) en la parroquia', 0, 1]]],
      ['Familia y padrino', [['padre', 'Padre'], ['madre', 'Madre'], ['padrinos', 'Padrino o madrina', 0, 1]]]
    ],
    texto: (d, k) => `En la ${k.PAR}, a ${k.F}, ${k.MIN} administró el Sacramento de la Confirmación a: <b>${k.NOM}</b>. ${d.sexo === 'f' ? 'Bautizada' : 'Bautizado'} en la Parroquia ${k.v('bauParroquia')}. ${k.hijo} de: ${k.v('padre')} y de ${k.v('madre')}. Padrino (Madrina): ${k.v('padrinos')}. Doy fe: ${k.FE}`
  },
  primera_comunion: {
    titulo: 'ACTA DE PRIMERA COMUNIÓN', fecha: 'Fecha de la primera comunión', ministro: 'Ministro', persona: 'Comulgante',
    grupos: [
      ['Datos del comulgante', [['sexo', 'Sexo', 'sexo'], ['bauParroquia', 'Bautizado(a) en la parroquia', 0, 1]]],
      ['Familia y padrino', [['padre', 'Padre'], ['madre', 'Madre'], ['padrinos', 'Padrino o madrina (opcional)', 0, 1]]]
    ],
    texto: (d, k) => `En la ${k.PAR}, a ${k.F}, ${k.MIN} administró por primera vez el Sacramento de la Eucaristía a: <b>${k.NOM}</b>, ${k.hijo.toLowerCase()} de ${k.v('padre')} y de ${k.v('madre')}, ${d.sexo === 'f' ? 'bautizada' : 'bautizado'} en la Parroquia ${k.v('bauParroquia')}.${d.padrinos ? ` Padrino (Madrina): ${k.v('padrinos')}.` : ''} Doy fe: ${k.FE}`
  },
  matrimonio: {
    titulo: 'ACTA DE MATRIMONIO', fecha: 'Fecha del matrimonio', ministro: 'Presbítero que presenció', persona: null, modelo: true,
    grupos: [
      ['Esposo', [['novio', 'Nombre completo del esposo', 0, 1], ['novioPadre', 'Padre'], ['novioMadre', 'Madre'], ['novioBau', 'Bautizado en la parroquia', 0, 1], ['novioBauF', 'Fecha de bautismo', 'date']]],
      ['Esposa', [['novia', 'Nombre completo de la esposa', 0, 1], ['noviaPadre', 'Padre'], ['noviaMadre', 'Madre'], ['noviaBau', 'Bautizada en la parroquia', 0, 1], ['noviaBauF', 'Fecha de bautismo', 'date']]],
      ['Testigos y expediente', [['testigos', 'Testigos', 0, 1], ['expediente', 'Expediente Nº (no se imprime)'], ['dispensa', 'Dispensa de proclamas o impedimentos (no se imprime)', 0, 1]]]
    ],
    nombre: d => [d.novio, d.novia].filter(Boolean).join(' y '),
    cabecera: d => [(d.novio || '').toUpperCase(), 'Y', (d.novia || '').toUpperCase()],
    // Redacción del modelo de la diócesis: un solo párrafo corrido
    texto: (d, k) => {
      const persona = (n, hija) => `${k.esc((d[n] || '__________').toUpperCase())}. ${hija ? 'Hija' : 'Hijo'} de ${k.v(n + 'Padre')} y ${k.v(n + 'Madre')}. ` +
        `${hija ? 'Bautizada' : 'Bautizado'} en ${k.v(n + 'Bau')}${d[n + 'BauF'] ? `, el ${k.f(d[n + 'BauF'])}` : ''}`;
      return `En la ${k.PAR}, a ${k.F}, cumplidas las prescripciones canónicas, ${k.MINa}, presenció el matrimonio que contrajo ${persona('novio')}, con ${persona('novia', 1)}. Testigos: ${k.v('testigos')}. Doy fe, ${k.FEa}`;
    }
  },
  catequesis: {
    titulo: 'CERTIFICADO DE CATEQUESIS', fecha: 'Terminó la catequesis el', persona: 'Catequizando', certificado: true, sinLibro: true,
    grupos: [
      ['Preparación', [['sacramento', 'Se preparó para el sacramento de', [['comunion', 'Primera comunión'], ['confirmacion', 'Confirmación']], 1], ['fIni', 'Inició el (opcional)', 'date'], ['catequista', 'Catequista (opcional)']]],
      ['Datos del catequizando', [['sexo', 'Sexo', 'sexo'], ['doc', 'Documento (opcional)'], ['padre', 'Padre'], ['madre', 'Madre']]]
    ],
    texto: (d, k) => {
      const f = d.sexo === 'f', fin = $('fBau').value;
      const padres = [d.padre, d.madre].filter(Boolean).map(k.esc).join(' y de ');
      const inciso = [d.doc && `${f ? 'identificada' : 'identificado'} con documento ${k.v('doc')}`, padres && `${k.hijo.toLowerCase()} de ${padres}`].filter(Boolean).join(', ');
      const cuando = d.fIni && fin ? `, entre el ${k.f(d.fIni)} y el ${k.F}` : fin ? `, que finalizó el ${k.F}` : d.fIni ? `, que inició el ${k.f(d.fIni)}` : '';
      return `La ${k.PAR} certifica que <b>${k.NOM || '__________'}</b>${inciso ? `, ${inciso},` : ''} realizó y culminó satisfactoriamente en esta parroquia la catequesis de preparación para el Sacramento de la ${d.sacramento === 'confirmacion' ? 'Confirmación' : 'Primera Comunión'}${cuando}.${d.catequista ? ` Catequista: ${k.v('catequista')}.` : ''}`;
    }
  },
  // El texto definitivo depende del formato de la curia (pendiente)
  exequias: {
    titulo: 'CERTIFICADO DE EXEQUIAS', certificado: true, fecha: 'Fecha de las exequias', ministro: 'Ministro que ofició', persona: 'Difunto',
    grupos: [
      ['Datos del difunto', [['sexo', 'Sexo', 'sexo'], ['edad', 'Edad (años)', 'num'], ['cc', 'Cédula'], ['civil', 'Estado civil', 'civil'], ['conyuge', 'Cónyuge (opcional)']]],
      ['Familia y fallecimiento', [['padre', 'Padre'], ['madre', 'Madre'], ['causa', 'Murió de'], ['lugar', 'Lugar de fallecimiento'], ['sacramentos', 'Recibió los sacramentos de', 0, 1]]]
    ],
    texto: (d, k) => {
      const f = d.sexo === 'f';
      return `En la ${k.PAR}, a ${k.F}, fue ${f ? 'sepultada' : 'sepultado'} canónicamente el cadáver de <b>${k.NOM}</b>, de ${k.v('edad', '____')} años de edad${d.cc ? `, ${f ? 'identificada' : 'identificado'} con C.C. ${k.v('cc')}` : ''}, ${k.hijo.toLowerCase()} de ${k.v('padre')} y de ${k.v('madre')}. Estado civil: ${k.v('civil')}${d.conyuge ? `, con ${k.v('conyuge')}` : ''}. Murió de ${k.v('causa')}${d.lugar ? ` en ${k.v('lugar')}` : ''}. Recibió los sacramentos de: ${k.v('sacramentos')}.${k.minDado ? ` Ofició ${k.MIN}.` : ''} Doy fe: ${k.FE}`;
    }
  }
};
const CIVIL = ['Soltero(a)', 'Casado(a)', 'Viudo(a)', 'Unión libre'];
S.tipo = 'bautismo';
const camposTipo = t => ACTAS[t].grupos.flatMap(g => g[1].map(c => c[0]));

function pintarCampos() {
  const a = ACTAS[S.tipo];
  document.querySelectorAll('#tipos button').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === S.tipo));
  $('fLabel').textContent = a.fecha; $('mLabel').textContent = a.ministro || '';
  ['libroCard', 'ministroL', 'doyfeL', 'notasCard', 'dRef', 'dAm', 'dNotes'].forEach(id => { $(id).hidden = !!a.sinLibro; });
  $('sacT').textContent = a.sinLibro ? 'Catequesis' : 'Sacramento';
  $('nombreCard').hidden = !a.persona; if (a.persona) $('nLabel').textContent = a.persona;
  $('dTit').textContent = a.titulo;
  const ctl = ([id, label, tipo, full]) => {
    const x = 'x_' + id, cls = full ? ' class="full"' : '';
    if (Array.isArray(tipo)) return `<label${cls}>${label}<select id="${x}">${tipo.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
    if (tipo === 'sexo') return `<label${cls}>${label}<select id="${x}"><option value="m">Masculino</option><option value="f">Femenino</option></select></label>`;
    if (tipo === 'civil') return `<label${cls}>${label}<select id="${x}"><option value=""></option>${CIVIL.map(c => `<option>${c}</option>`).join('')}</select></label>`;
    return `<label${cls}>${label}<input id="${x}"${tipo === 'date' ? ' type="date"' : tipo === 'num' ? ' type="number" min="0"' : ''}></label>`;
  };
  $('tipoCampos').innerHTML = a.grupos.map(([t, cs], i) => `<div class="card"><h2>${t}</h2><div class="grid">${cs.map(ctl).join('')}</div>${i === a.grupos.length - 1 ? `<p class="hint">${a.sinLibro ? 'Si no tiene un dato, déjelo vacío: no se menciona.' : 'Si un dato no aparece en el libro, déjelo vacío: se imprime «No registra».'}</p>` : ''}</div>`).join('');
  dlLibros(S.tipo);
}
$('tipos').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b || b.dataset.t === S.tipo) return;
  S.tipo = b.dataset.t; nuevaPartida();
});

function nuevaPartida() {
  S.reg = null; reiniciarManual(); pintarCampos(); vincularSolicitud(null);
  ['libro', 'folio', 'numero', 'nombre', 'fBau', 'notas', 'papel', 'minOtro', 'dfOtro'].forEach(id => { $(id).value = ''; });
  const firstAct = S.clerigos.find(c => c.activo);
  if (firstAct) { $('ministro').value = firstAct.id; $('doyfe').value = firstAct.id; }
  else { $('ministro').value = 'otro'; $('doyfe').value = 'otro'; }
  $('banner').style.display = 'none';
  $('estadoReg').textContent = ACTAS[S.tipo].sinLibro ? 'Certificado nuevo: recibe su número al guardar o imprimir.' : 'Partida nueva: se guardará en el libro digital al guardar o imprimir.';
  render();
}

// Entradas viejas del índice: los padres quedaron escritos como «Fulano y Mengana» en la referencia
function padresDeReferencia(r) {
  if (r.estado !== 'indice' || !['bautismo', 'confirmacion'].includes(r.tipo) || r.datos?.padre || r.datos?.madre) return {};
  const m = /^(?:padres:?\s*|hij[oa] de:?\s*)?(.+?)\s+y\s+(?:de\s+)?(.+?)\.?$/i.exec((r.referencia || '').trim());
  return m ? { padre: m[1], madre: m[2] } : {};
}
function cargarPartida(r) {
  S.tipo = r.tipo; S.reg = r; reiniciarManual(); pintarCampos();
  const d = { ...padresDeReferencia(r), ...r.datos };
  $('libro').value = r.libro; $('folio').value = r.folio; $('numero').value = r.numero;
  $('nombre').value = r.nombre; $('fBau').value = r.fecha || '';
  camposTipo(r.tipo).forEach(id => { const el = $('x_' + id); if (el) el.value = d[id] ?? (el.tagName === 'SELECT' ? el.options[0].value : ''); });
  if (r.tipo === 'matrimonio' && !d.novio && r.nombre) { const [a, b] = r.nombre.split(' y '); $('x_novio').value = a || ''; $('x_novia').value = b || ''; }
  $('minOtro').value = d.minOtro || ''; $('dfOtro').value = d.dfOtro || '';
  const sel = (id, cid, otro) => { $(id).value = cid && S.clerigos.some(c => c.id === cid) ? cid : (otro ? 'otro' : (S.clerigos.find(c => c.activo)?.id || 'otro')); };
  sel('ministro', d.ministro_id, d.minOtro); sel('doyfe', d.doyfe_id, d.dfOtro);
  $('notas').value = (r.notas_marginales || []).join('\n');
  $('papel').value = '';
  const ban = $('banner');
  if (r.estado === 'indice') {
    ban.style.display = 'block';
    ban.textContent = `Completando acta desde el índice${r.fecha_aprox ? ' (' + r.fecha_aprox + ')' : ''}. Abra el libro ${r.libro}, folio ${r.folio} y digite los datos que faltan.` +
      (r.referencia ? ` Referencia: ${r.referencia}.` : '') + (r.dudosos ? ` Por verificar: ${r.dudosos}.` : '');
  } else ban.style.display = 'none';
  $('estadoReg').textContent = r.estado === 'completa'
    ? `${ACTAS[r.tipo].sinLibro ? ubic(r) : 'Acta completa'} · ${ACTAS[r.tipo].sinLibro ? 'actualizado' : 'actualizada'} ${new Date(r.updated_at).toLocaleDateString('es-CO')}`
    : 'Solo índice: al guardar pasa a acta completa.';
  render();
}

function leerDatos() {
  const datos = {};
  camposTipo(S.tipo).forEach(id => { const el = $('x_' + id); const v = el ? el.value.trim() : ''; if (v) datos[id] = v; });
  const m = $('ministro').value, df = $('doyfe').value;
  if (m && m !== 'otro') datos.ministro_id = m; else if (val('minOtro')) datos.minOtro = val('minOtro');
  if (df && df !== 'otro') datos.doyfe_id = df; else if (val('dfOtro')) datos.dfOtro = val('dfOtro');
  return datos;
}
function leerForm() {
  const a = ACTAS[S.tipo], datos = leerDatos();
  return {
    tipo: S.tipo,
    libro: val('libro'), folio: val('folio'), numero: val('numero'),
    nombre: a.nombre ? a.nombre(datos) : val('nombre'),
    fecha: $('fBau').value || null,
    estado: 'completa',
    datos,
    notas_marginales: $('notas').value.split('\n').map(s => s.trim()).filter(Boolean)
  };
}

function render() {
  const a = ACTAS[S.tipo], d = leerDatos(), modo = $('fmt').value;
  const cl = id => S.clerigos.find(c => c.id === id);
  const mc = cl($('ministro').value), dc = cl($('doyfe').value), fc = cl($('firma').value);
  $('minOtroL').hidden = a.sinLibro || $('ministro').value !== 'otro';
  $('dfOtroL').hidden = a.sinLibro || $('doyfe').value !== 'otro';
  const nomPar = S.parroquia?.nombre || '';
  const k = {
    esc, PAR: esc(nomPar.toUpperCase()), PARt: esc(nomPar),
    F: fecha($('fBau').value, modo), f: (s, m) => fecha(s, m || modo),
    MIN: esc(mc ? `${mc.tratamiento} ${mc.nombre}` : (val('minOtro') || '__________')),
    MINa: esc(mc ? `${/^el /.test(mc.tratamiento) ? 'el ' + mc.abreviatura : mc.tratamiento} ${mc.nombre}` : (val('minOtro') || '__________')),
    FEa: esc(dc ? `${dc.nombre}. ${dc.abreviatura}` : (val('dfOtro') || '__________')),
    minDado: !!(mc || val('minOtro')),
    FE: esc(dc ? `${dc.nombre}, ${dc.abreviatura}` : (val('dfOtro') || '__________')),
    NOM: esc(val('nombre').toUpperCase()),
    hijo: d.sexo === 'f' ? 'Hija' : 'Hijo',
    v: (id, vacio) => esc(d[id] || (vacio ?? 'No registra'))
  };
  $('doc').classList.toggle('modelo', !!a.modelo); pintarEncabezado(a.modelo);
  $('dRef').innerHTML = `LIBRO ${esc(val('libro'))}<br>FOLIO ${esc(val('folio'))}<br>NÚMERO ${esc(val('numero'))}`;
  $('dName').innerHTML = a.cabecera ? a.cabecera(d).map(esc).join('<br>') : k.NOM;
  if (!S.manual) $('dBody').innerHTML = a.texto(d, k);
  const notas = $('notas').value.split('\n').map(s => s.trim()).filter(Boolean);
  $('dNotes').innerHTML = notas.length ? notas.map(esc).join('<br>') : a.modelo ? 'SIN ANOTACIÓN MARGINAL.' : 'SIN ANOTACIÓN MARGINAL EN LA FECHA';
  $('dAm').hidden = !!a.sinLibro || (a.modelo && !notas.length);
  $('dExp').textContent = `${a.certificado ? 'Se expide en' : 'Es fiel copia del original expedida en'} ${S.parroquia?.ciudad_expedicion || ''}${a.modelo ? ' a' : ', el'} ${fecha($('fExp').value, 'n')}.`;
  $('dFirma').textContent = fc ? `${fc.abreviatura} ${a.modelo ? fc.nombre.toUpperCase() : fc.nombre}` : '';
  $('dCargo').textContent = fc ? fc.cargo : '';
  layout();
}

function layout() {
  const sh = $('sheet'), doc = $('doc');
  sh.style.height = $('size').value + 'cm';
  $('pagesize').textContent = `@page{size:21.6cm ${$('size').value}cm;margin:0}@media print{#sheet{height:${(+$('size').value - 0.1).toFixed(1)}cm!important}}`;
  sh.classList.toggle('nopre', !$('showPre').checked);
  doc.style.top = (+$('mTop').value || 0) + 'cm';
  doc.style.left = doc.style.right = (+$('mSide').value || 0) + 'cm';
  doc.style.fontSize = (+$('fs').value || 13) + 'pt';
  const cm = sh.offsetWidth / 21.6;
  $('warn').style.display = cm && (doc.offsetTop + doc.offsetHeight) > (sh.offsetHeight - 3.1 * cm) ? 'block' : 'none';
  ajustar();
}
function ajustar() {
  const st = $('stage'), sh = $('sheet'), f = $('fit');
  const avail = st.clientWidth - 32; if (avail <= 0) return;
  const s = Math.min(1, avail / sh.offsetWidth);
  f.style.transform = `scale(${s})`; f.style.width = sh.offsetWidth + 'px'; f.style.height = sh.offsetHeight * s + 'px';
}
const roStage = new ResizeObserver(ajustar); roStage.observe($('stage'));

function reiniciarManual() { S.manual = false; $('edit').checked = false; $('dBody').contentEditable = 'false'; $('manual').style.display = 'none'; }
$('edit').addEventListener('change', e => { $('dBody').contentEditable = e.target.checked ? 'true' : 'false'; if (e.target.checked) $('dBody').focus(); });
$('dBody').addEventListener('input', () => { S.manual = true; $('manual').style.display = 'flex'; layout(); });
$('reset').addEventListener('click', () => { reiniciarManual(); render(); });
$('fm').addEventListener('input', render);
$('fm').addEventListener('change', render);
document.querySelector('.tools').addEventListener('input', layout);
document.querySelector('.tools').addEventListener('change', layout);
$('btnNuevo').addEventListener('click', nuevaPartida);
const setVista = x => { $('exp').dataset.view = x; $('vForm').setAttribute('aria-pressed', x === 'form'); $('vPrev').setAttribute('aria-pressed', x === 'preview'); if (x === 'preview') ajustar(); };
$('vForm').addEventListener('click', () => setVista('form'));
$('vPrev').addEventListener('click', () => setVista('preview'));

async function guardarPartida(silencioso) {
  const r = leerForm();
  if (ACTAS[S.tipo].sinLibro) {
    if (!r.nombre) { toast('Escriba el nombre completo.', true); return null; }
    // No sale de un libro: se numera solo, por año
    if (S.reg) { r.libro = S.reg.libro; r.folio = S.reg.folio; r.numero = S.reg.numero; }
    else {
      r.libro = 'CAT'; r.folio = hoy().slice(0, 4);
      const { data, error } = await sb.from('registros').select('numero').eq('tipo', S.tipo).eq('folio', r.folio).order('created_at', { ascending: false }).limit(1);
      if (error) { fallo(error); return null; }
      r.numero = String((+data[0]?.numero || 0) + 1);
    }
  }
  if (!r.libro || !r.folio || !r.numero || !r.nombre) { toast(S.tipo === 'matrimonio' ? 'Libro, folio, número y nombres de los esposos son obligatorios.' : 'Libro, folio, número y nombre son obligatorios.', true); return null; }
  const base = S.reg?.id
    ? sb.from('registros').update(r).eq('id', S.reg.id)
    : sb.from('registros').insert({ ...r, parroquia_id: S.parroquia.id });
  const { data, error } = await base.select().single();
  if (error) { fallo(error); return null; }
  const manual = S.manual, html = $('dBody').innerHTML;
  cargarPartida(data);
  if (manual) { S.manual = true; $('dBody').innerHTML = html; $('manual').style.display = 'flex'; }
  if (!silencioso) toast(ACTAS[S.tipo].sinLibro ? 'Certificado guardado.' : 'Partida guardada en el libro digital.');
  return data;
}
$('btnGuardar').addEventListener('click', () => guardarPartida());

function imprimir(prueba) {
  document.body.classList.toggle('prueba', !!prueba);
  $('edit').checked = false; $('dBody').contentEditable = 'false';
  setTimeout(() => { window.print(); document.body.classList.remove('prueba'); }, 50);
}
$('btnPrueba').addEventListener('click', () => imprimir(true));
$('btnImprimir').addEventListener('click', async () => {
  if (!$('firma').value) return toast('Configure en Clérigos quién puede firmar copias.', true);
  const sol = S.sol;
  if (!sol) { toast('Elija la solicitud o registre una nueva.', true); return $('solSel').focus(); }
  if (!$('autFirmada').checked) { toast('Falta la solicitud firmada por quien pide el documento.', true); return $('autFirmada').focus(); }
  const papel = val('papel'), fechaExp = $('fExp').value || hoy(), firmante = $('firma').value;
  if (!papel) {
    const ok = await preguntar('Sin número de papel', 'No escribió el número del papel de seguridad. ¿Imprimir de todos modos?');
    if (!ok) return $('papel').focus();
  }
  // guardarPartida recarga el formulario, así que los datos de la copia se leen antes
  const reg = await guardarPartida(true);
  if (!reg) return;
  const { error } = await sb.from('expediciones').insert({
    parroquia_id: S.parroquia.id, registro_id: reg.id, tipo: S.tipo,
    fecha: fechaExp, firmante_id: firmante,
    papel_numero: papel || null,
    solicitante: sol.solicitante, autorizacion_firmada: true,
    texto: { html: $('doc').innerHTML, editado_a_mano: S.manual }
  });
  if (error) return fallo(error, 'No se pudo registrar la expedición; no se imprimió.');
  toast('Expedición registrada.');
  if (sol.id) {
    const cambio = { estado: 'elaborada', registro_id: reg.id, papel_numero: papel || null, autorizacion_firmada: true };
    const { error: e2 } = await sb.from('solicitudes').update(cambio).eq('id', sol.id);
    if (e2) fallo(e2, 'El documento quedó registrado, pero no se pudo actualizar la solicitud.');
    else { Object.assign(sol, cambio); pintarSelSolicitud(); }
  }
  imprimir(false);
  $('papel').value = '';
});

/* =====================================================================
   ÍNDICE
   ===================================================================== */
let buscarT;
async function buscar() {
  const q = norm(val('q')).replace(/[%_,()]/g, ' ').trim();
  let consulta = sb.from('registros')
    .select('id,tipo,libro,folio,numero,numero_alt,nombre,fecha,fecha_aprox,anio,referencia,dudosos,estado,datos,notas_marginales,updated_at')
    .order('updated_at', { ascending: false }).limit(100);
  if ($('qTipo').value) consulta = consulta.eq('tipo', $('qTipo').value);
  if ($('qEstado').value) consulta = consulta.eq('estado', $('qEstado').value);
  q.split(/\s+/).filter(Boolean).forEach(p => { consulta = consulta.ilike('busqueda', `%${p}%`); });
  const { data, error } = await consulta;
  if (error) return fallo(error, 'No se pudo buscar en el índice.');
  S.resultados = data;
  $('qInfo').textContent = data.length === 100 ? 'Mostrando las 100 más recientes; afine la búsqueda.' : `${data.length} partida(s).`;
  $('tRes').tBodies[0].innerHTML = data.map((r, i) => `<tr>
      <td><b>${esc(r.nombre)}</b>${r.referencia ? `<div class="muted">${esc(r.referencia)}</div>` : ''}${textoPadres(r) ? `<div class="muted">Padres: ${esc(textoPadres(r))}</div>` : ''}${r.dudosos ? `<div class="muted">Por verificar: ${esc(r.dudosos)}</div>` : ''}</td>
      <td>${esc(TIPOS[r.tipo])}</td>
      <td>${esc(ubic(r))}${r.numero_alt ? ` <span class="muted">(${esc(r.numero_alt)})</span>` : ''}</td>
      <td>${esc(r.fecha ? r.fecha.slice(0, 4) : (r.fecha_aprox || r.anio || ''))}</td>
      <td><span class="tag ${r.estado === 'completa' ? 'ok' : 'idx'}">${r.tipo === 'catequesis' ? 'Certificado' : r.estado === 'completa' ? 'Acta completa' : 'Solo índice'}</span></td>
      <td class="act"><button class="btn sm pri" data-exp="${i}">${r.estado === 'completa' ? 'Expedir' : 'Completar acta'}</button>
        ${r.tipo === 'catequesis' ? '' : `<button class="btn sm" data-ed="${i}">Editar índice</button>`}</td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">No hay partidas que coincidan.</td></tr>';
}
['q', 'qTipo', 'qEstado'].forEach(id => $(id).addEventListener('input', () => { clearTimeout(buscarT); buscarT = setTimeout(buscar, 250); }));
$('tRes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const r = S.resultados[b.dataset.exp ?? b.dataset.ed];
  if (b.dataset.exp !== undefined) { vincularSolicitud(null); cargarPartida(r); location.hash = 'expedir'; }
  else editarIndice(r);
});

// Los padres se digitan en el índice y pasan solos al acta (mismos campos de «datos»)
const PADRES = { matrimonio: [['novioPadre', 'Padre del esposo'], ['novioMadre', 'Madre del esposo'], ['noviaPadre', 'Padre de la esposa'], ['noviaMadre', 'Madre de la esposa']] };
const camposPadres = t => PADRES[t] || [['padre', 'Padre'], ['madre', 'Madre']];
const textoPadres = r => camposPadres(r.tipo).map(([c]) => r.datos?.[c]).filter(Boolean).join(' · ');
function pintarPadres(d) {
  $('iPadres').innerHTML = camposPadres($('iTipo').value).map(([c, t]) => `<label>${t}<input id="i_${c}" value="${esc(d?.[c])}"></label>`).join('');
}
pintarPadres();
function limpiarIndice(mantener) {
  pintarPadres();
  const keep = mantener ? ['iTipo', 'iLibro', 'iFolio'] : ['iTipo'];
  ['iLibro', 'iFolio', 'iNum', 'iAlt', 'iNombre', 'iFecha', 'iAprox', 'iRef', 'iDud'].forEach(id => { if (!keep.includes(id)) $(id).value = ''; });
  S.idxEdit = null; $('idxTitulo').textContent = 'Agregar al índice'; $('iCancelar').hidden = true; $('iGuardar').textContent = 'Guardar y siguiente';
}
function editarIndice(r) {
  S.idxEdit = r;
  ponerTipo('iTipo', r.tipo); pintarPadres(r.datos); $('iLibro').value = r.libro; $('iFolio').value = r.folio; $('iNum').value = r.numero;
  $('iAlt').value = r.numero_alt || ''; $('iNombre').value = r.nombre; $('iFecha').value = r.fecha || '';
  $('iAprox').value = r.fecha_aprox || ''; $('iRef').value = r.referencia || ''; $('iDud').value = r.dudosos || '';
  $('idxTitulo').textContent = 'Editar entrada del índice'; $('iCancelar').hidden = false; $('iGuardar').textContent = 'Guardar cambios';
  $('idxCard').scrollIntoView({ behavior: 'smooth' });
}
$('iCancelar').addEventListener('click', () => limpiarIndice(false));
$('iTipo').addEventListener('change', () => { dlLibros($('iTipo').value); pintarPadres(S.idxEdit?.datos); });
$('iGuardar').addEventListener('click', async () => {
  const aprox = val('iAprox');
  const r = {
    tipo: $('iTipo').value, libro: val('iLibro'), folio: val('iFolio'), numero: val('iNum'),
    numero_alt: val('iAlt') || null, nombre: val('iNombre'), fecha: $('iFecha').value || null,
    fecha_aprox: aprox || null, anio: $('iFecha').value ? null : (+(/\b(1[5-9]\d\d|20\d\d)\b/.exec(aprox) || [])[1] || null),
    referencia: val('iRef') || null, dudosos: val('iDud') || null
  };
  r.datos = { ...S.idxEdit?.datos };
  camposPadres(r.tipo).forEach(([c]) => { if (val('i_' + c)) r.datos[c] = val('i_' + c); else delete r.datos[c]; });
  if (!r.libro || !r.folio || !r.numero || !r.nombre) return toast('Libro, folio, número y nombre son obligatorios.', true);
  const q = S.idxEdit
    ? sb.from('registros').update(r).eq('id', S.idxEdit.id)
    : sb.from('registros').insert({ ...r, parroquia_id: S.parroquia.id, estado: 'indice' });
  const { error } = await q;
  if (error) return fallo(error);
  const editando = !!S.idxEdit;
  toast(editando ? 'Entrada actualizada.' : `Guardado: ${r.nombre}.`);
  if (editando) limpiarIndice(false);
  else {
    limpiarIndice(true);
    $('iNum').value = /^\d+$/.test(r.numero) ? String(+r.numero + 1).padStart(r.numero.length, '0') : '';
    $('iNombre').focus();
  }
  buscar();
});

/* =====================================================================
   HISTORIAL DE EXPEDIDOS
   ===================================================================== */
async function cargarHistorial() {
  const { data, error } = await sb.from('expediciones')
    .select('*, registros(*), clerigos(nombre,abreviatura)')
    .order('created_at', { ascending: false }).limit(200);
  if (error) return fallo(error, 'No se pudo cargar el historial.');
  S.hist = data;
  $('hInfo').textContent = `Últimas ${data.length}`;
  $('tHist').tBodies[0].innerHTML = data.map((x, i) => `<tr>
    <td>${esc(new Date(x.created_at).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' }))}</td>
    <td><b>${esc(x.registros?.nombre)}</b><div class="muted">${esc(nomDoc(x.tipo))}</div></td>
    <td>${esc(ubic(x.registros))}</td>
    <td>${x.solicitante?.nombre ? `${esc(x.solicitante.nombre)}<div class="muted">${esc(x.solicitante.relacion || '')}${x.autorizacion_firmada ? ' · autorización firmada' : ''}</div>` : '<span class="muted">—</span>'}</td>
    <td>${esc(x.clerigos ? x.clerigos.abreviatura + ' ' + x.clerigos.nombre : '')}</td>
    <td>${esc(x.papel_numero || '—')}</td>
    <td>${x.anulada ? `<span class="tag bad">Anulada</span><div class="muted">${esc(x.motivo_anulacion)}</div>` : '<span class="tag ok">Vigente</span>'}</td>
    <td class="act"><button class="btn sm" data-re="${i}">Abrir partida</button>${x.anulada ? '' : `<button class="btn sm" data-an="${i}">Anular</button>`}</td></tr>`).join('')
    || '<tr><td colspan="8" class="muted">Todavía no se han expedido copias.</td></tr>';
}
$('tHist').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.re !== undefined) { vincularSolicitud(null); cargarPartida(S.hist[b.dataset.re].registros); location.hash = 'expedir'; return; }
  const x = S.hist[b.dataset.an];
  const motivo = await preguntar('Anular copia', `Papel Nº ${x.papel_numero || 'sin número'} · ${x.registros?.nombre}`, 'Motivo (ej.: hoja dañada al imprimir)');
  if (!motivo) return;
  const { error } = await sb.from('expediciones').update({ anulada: true, motivo_anulacion: motivo }).eq('id', x.id);
  if (error) return fallo(error);
  toast('Copia anulada.'); cargarHistorial();
});

/* =====================================================================
   LIBROS
   ===================================================================== */
function pintarLibros() {
  $('tLib').tBodies[0].innerHTML = S.libros.map((l, i) => `<tr>
    <td>${esc(TIPOS[l.tipo])}</td><td><b>${esc(l.numero)}</b></td>
    <td>${esc(l.anio_desde ? l.anio_desde + ' – ' + (l.anio_hasta || '…') : '')}</td>
    <td>${esc(l.estado)}</td><td>${esc(l.ubicacion)}</td>
    <td class="act"><button class="btn sm" data-i="${i}">Editar</button></td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">Registre los libros físicos de la parroquia para saber qué años cubre cada uno.</td></tr>';
}
function limpiarLibro() { ['lNum', 'lDesde', 'lHasta', 'lEstado', 'lUbic', 'lNotas'].forEach(id => $(id).value = ''); S.libEdit = null; $('lTitulo').textContent = 'Agregar libro'; $('lCancelar').hidden = true; }
$('tLib').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const l = S.libros[b.dataset.i]; S.libEdit = l;
  ponerTipo('lTipo', l.tipo); $('lNum').value = l.numero; $('lDesde').value = l.anio_desde || ''; $('lHasta').value = l.anio_hasta || '';
  $('lEstado').value = l.estado || ''; $('lUbic').value = l.ubicacion || ''; $('lNotas').value = l.notas || '';
  $('lTitulo').textContent = 'Editar libro'; $('lCancelar').hidden = false;
});
$('lCancelar').addEventListener('click', limpiarLibro);
$('lGuardar').addEventListener('click', async () => {
  const l = { tipo: $('lTipo').value, numero: val('lNum'), anio_desde: +val('lDesde') || null, anio_hasta: +val('lHasta') || null, estado: val('lEstado') || null, ubicacion: val('lUbic') || null, notas: val('lNotas') || null };
  if (!l.numero) return toast('Escriba el número del libro.', true);
  const q = S.libEdit ? sb.from('libros').update(l).eq('id', S.libEdit.id) : sb.from('libros').insert({ ...l, parroquia_id: S.parroquia.id });
  const { error } = await q;
  if (error) return fallo(error);
  toast('Libro guardado.'); limpiarLibro(); await cargarLibros(); pintarLibros();
});

/* =====================================================================
   CLÉRIGOS
   ===================================================================== */
const ABR = { 'el Presbítero': 'Pbro.', 'Monseñor': 'Mons.', 'el Diácono': 'Diác.', 'el Padre': 'Pbro.' };
$('cTrato').addEventListener('change', () => { $('cAbr').value = ABR[$('cTrato').value] || ''; });
function pintarClerigos() {
  $('tCle').tBodies[0].innerHTML = S.clerigos.map((c, i) => `<tr>
    <td><b>${esc(c.abreviatura + ' ' + c.nombre)}</b><div class="muted">En el texto: ${esc(c.tratamiento + ' ' + c.nombre)}</div></td>
    <td>${esc(c.cargo)}</td><td>${c.firma ? 'Sí' : 'No'}</td>
    <td>${c.activo ? '<span class="tag ok">Activo</span>' : '<span class="tag idx">Inactivo</span>'}</td>
    <td class="act"><button class="btn sm" data-i="${i}">Editar</button></td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">Agregue el párroco, los vicarios y demás clérigos.</td></tr>';
}
function limpiarClerigo() { $('cNombre').value = ''; $('cTrato').value = 'el Presbítero'; $('cAbr').value = 'Pbro.'; $('cCargo').value = 'Párroco'; $('cFirma').checked = false; $('cActivo').checked = true; S.cleEdit = null; $('cTitulo').textContent = 'Agregar clérigo'; $('cCancelar').hidden = true; }
$('tCle').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const c = S.clerigos[b.dataset.i]; S.cleEdit = c;
  $('cNombre').value = c.nombre; $('cTrato').value = c.tratamiento; $('cAbr').value = c.abreviatura; $('cCargo').value = c.cargo;
  $('cFirma').checked = c.firma; $('cActivo').checked = c.activo;
  $('cTitulo').textContent = 'Editar clérigo'; $('cCancelar').hidden = false;
});
$('cCancelar').addEventListener('click', limpiarClerigo);
$('cGuardar').addEventListener('click', async () => {
  const c = { nombre: val('cNombre'), tratamiento: $('cTrato').value, abreviatura: val('cAbr'), cargo: $('cCargo').value, firma: $('cFirma').checked, activo: $('cActivo').checked };
  if (!c.nombre) return toast('Escriba el nombre.', true);
  const q = S.cleEdit ? sb.from('clerigos').update(c).eq('id', S.cleEdit.id) : sb.from('clerigos').insert({ ...c, parroquia_id: S.parroquia.id });
  const { error } = await q;
  if (error) return fallo(error);
  toast('Clérigo guardado.'); limpiarClerigo(); await cargarClerigos(); pintarClerigos(); render();
});

/* =====================================================================
   CONFIGURACIÓN DE LA PARROQUIA
   ===================================================================== */
function pintarConfig() {
  const p = S.parroquia, i = p.impresion || {};
  $('pDio').value = p.diocesis || ''; $('pNom').value = p.nombre || ''; $('pDir').value = p.direccion || '';
  $('pNit').value = p.nit || ''; $('pTel').value = p.telefono || ''; $('pMail').value = p.correo || ''; $('pCiudad').value = p.ciudad_expedicion || '';
  $('pPolDesde').value = p.politica_desde || '';
  $('pAlto').value = i.alto || '33'; $('pFmt').value = i.fmt || 'l';
  $('pTop').value = i.mTop ?? 4.6; $('pSide').value = i.mSide ?? 2.6; $('pFs').value = i.fs ?? 13;
  const admin = S.perfil.rol === 'admin';
  document.querySelectorAll('#v-config input,#v-config select').forEach(x => x.disabled = !admin);
  $('pGuardar').disabled = !admin;
}
$('pGuardar').addEventListener('click', async () => {
  const p = {
    diocesis: val('pDio'), nombre: val('pNom'), direccion: val('pDir') || null, nit: val('pNit') || null,
    telefono: val('pTel') || null, correo: val('pMail') || null, ciudad_expedicion: val('pCiudad'),
    politica_desde: $('pPolDesde').value || null,
    impresion: { alto: $('pAlto').value, fmt: $('pFmt').value, mTop: +$('pTop').value || 0, mSide: +$('pSide').value || 0, fs: +$('pFs').value || 13 }
  };
  if (!p.nombre || !p.diocesis) return toast('Diócesis y parroquia son obligatorias.', true);
  const { data, error } = await sb.from('parroquias').update(p).eq('id', S.parroquia.id).select().single();
  if (error) return fallo(error);
  S.parroquia = data; pintarParroquia(); aplicarImpresion(data.impresion); render();
  toast('Datos de la parroquia guardados.');
});

/* =====================================================================
   PROTECCIÓN DE DATOS: política y autorización (Ley 1581 de 2012)
   Se imprimen en hoja carta normal, no en el papel de seguridad.
   ===================================================================== */
const RAYA = '________________';
function encabezadoCarta() {
  const p = S.parroquia || {};
  const linea = [p.nit && 'NIT ' + p.nit, p.direccion, p.ciudad_expedicion, p.telefono && 'Tel. ' + p.telefono, p.correo].filter(Boolean).map(esc).join(' · ');
  return `<div class="enc"><span>${esc(p.diocesis || '')}</span><b>${esc(p.nombre || '')}</b><span>${linea}</span></div>`;
}
function politicaHTML(enHoja) {
  const p = S.parroquia || {};
  const nom = esc(p.nombre || 'la Parroquia'), mail = esc(p.correo || RAYA);
  const desde = p.politica_desde ? fecha(p.politica_desde, 'n') : RAYA;
  return `${enHoja ? '<h1>Política de tratamiento de datos personales</h1>' : ''}
<p>La ${nom} trata los datos personales de quienes solicitan documentos parroquiales conforme a la Ley Estatutaria 1581 de 2012 y al Decreto 1074 de 2015.</p>
<p><b>1. Responsable.</b> ${nom}, NIT ${esc(p.nit || RAYA)}, ${esc(p.direccion || RAYA)}, ${esc(p.ciudad_expedicion || '')}. Correo: ${mail}. Teléfono: ${esc(p.telefono || RAYA)}.</p>
<p><b>2. Datos que se tratan.</b> Nombres, documento de identidad, datos de contacto, parentesco con el titular de la partida y la información de los libros sacramentales.</p>
<p><b>3. Finalidades.</b></p>
<ul><li>Buscar, expedir y entregar partidas, certificados, actas y paz y salvos.</li><li>Registrar y conservar los sacramentos en los libros parroquiales.</li><li>Verificar la identidad de quien solicita y llevar registro de las solicitudes.</li><li>Comunicarse con el solicitante sobre su trámite.</li></ul>
<p><b>4. Datos sensibles y de menores.</b> Los registros sacramentales revelan convicciones religiosas y son datos sensibles. La Parroquia los trata dentro de su finalidad religiosa y solo respecto de sus fieles (art. 6, literal c, Ley 1581). Responder preguntas sobre datos sensibles es facultativo. Los datos de menores los suministra y autoriza su representante legal, respetando el interés superior del menor.</p>
<p><b>5. Entrega de documentos.</b> Las partidas se entregan solo al titular, a sus padres o representante legal, a sus causahabientes, a quien presente autorización escrita del titular o a autoridad competente.</p>
<p><b>6. Conservación.</b> Los libros sacramentales se conservan de forma permanente como archivo parroquial. Sobre ellos procede la corrección o actualización mediante nota marginal, conforme a la ley y al derecho canónico; no procede su supresión. Los formatos de solicitud se conservan mientras sean necesarios para el trámite y su control.</p>
<p><b>7. Derechos del titular.</b> Conocer, actualizar y rectificar sus datos; pedir prueba de la autorización; ser informado del uso dado a sus datos; revocar la autorización cuando no exista deber de conservar la información; presentar quejas ante la Superintendencia de Industria y Comercio; y acceder gratis a sus datos.</p>
<p><b>8. Consultas y reclamos.</b> Por escrito en el despacho parroquial o al correo ${mail}, con nombre, documento y descripción de la solicitud. Las consultas se responden en máximo 10 días hábiles (prorrogables 5) y los reclamos en máximo 15 días hábiles (prorrogables 8).</p>
<p><b>9. Seguridad.</b> La información se guarda en archivo físico custodiado y en el sistema Liber, con acceso restringido al párroco, vicarios y secretaría.</p>
<p><b>10. Vigencia.</b> Esta política rige desde el ${desde} y se publica en el despacho parroquial. Los cambios sustanciales se informarán antes de aplicarlos.</p>`;
}
// d = null → formato en blanco para llenar a mano
function autorizacionHTML(d) {
  const p = S.parroquia || {};
  const c = x => x ? esc(x) : '';
  const fila = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  const rel = d ? c(d.sol.relacion) : 'Titular · Padre/madre · Representante legal · Autorizado por escrito · Heredero · Autoridad';
  const lugar = d && d.tipo !== DOCS.catequesis && (d.libro || d.folio || d.numero) ? `Libro ${c(d.libro)} · Folio ${c(d.folio)} · Nº ${c(d.numero)}` : '';
  return `${encabezadoCarta()}
<h1>Solicitud de documento y autorización de tratamiento de datos</h1>
<p>Fecha de solicitud: ${d ? fecha(d.dia, 'n') : '_____ / _____ / ________'}</p>
<h3>Datos del solicitante</h3>
<table>${fila('Nombres y apellidos', d ? c(d.sol.nombre) : '')}${fila('Tipo y número de documento', d ? c(d.sol.documento) : '')}${fila('Teléfono', d ? c(d.sol.telefono) : '')}${fila('Correo electrónico', d ? c(d.sol.correo) : '')}${fila('Relación con el titular de la partida', rel)}</table>
<h3>Documento solicitado</h3>
<table>${fila('Tipo de documento', d ? c(d.tipo) : 'Acta de: Bautismo · Confirmación · Matrimonio<br>Certificado de: Catequesis · Exequias<br>Paz y salvo · Otro')}${fila('Titular de la partida', d ? c(d.nombre) : '')}${fila('Libro / folio / número', lugar)}</table>
<h3>Autorización</h3>
<p class="txt">Declaro que conozco la Política de tratamiento de datos personales de la ${c(p.nombre) || 'Parroquia'} y autorizo de manera previa, expresa e informada el tratamiento de mis datos y de los datos de la partida solicitada para buscar, expedir y entregar el documento y llevar registro de esta solicitud, conforme a la Ley 1581 de 2012.</p>
<p class="txt">Entiendo que los registros sacramentales revelan convicciones religiosas y son datos sensibles, y que no estoy obligado(a) a suministrar datos sensibles adicionales a los necesarios para el trámite. Cuando la partida es de un menor, actúo como su representante legal. Cuando no soy el titular, declaro que tengo legitimidad o autorización escrita para solicitarla.</p>
<p class="txt">Conozco mis derechos a conocer, actualizar y rectificar mis datos y a presentar consultas o reclamos en el despacho parroquial${p.correo ? ' o al correo ' + c(p.correo) : ''}.</p>
<div class="firmas"><div><div class="linea">Firma del solicitante</div><p style="margin-top:14pt">Nombre: ${d ? c(d.sol.nombre) : '_______________________________'} &nbsp; Documento: ${d ? c(d.sol.documento) : '________________'}</p></div><div class="huella">Huella (opcional)</div></div>
<div class="ofi"><b>Espacio para la Parroquia</b>
<table><tr><td>Fecha de entrega</td><td>${d && d.entrega ? fecha(d.entrega, 'n') : ''}</td></tr><tr><td>Nº consecutivo del papel membretado</td><td>${d ? c(d.papel) : ''}</td></tr><tr><td>Entregado por</td><td></td></tr></table></div>`;
}
function imprimirCarta(html) {
  $('impDoc').innerHTML = html;
  document.body.classList.add('carta');
  $('pagesize').textContent = '@page{size:21.6cm 27.9cm;margin:1.6cm 2cm}';
  setTimeout(() => {
    window.print();
    document.body.classList.remove('carta');
    $('impDoc').innerHTML = '';
    layout(); // devuelve el tamaño oficio del acta
  }, 50);
}
$('btnAut').addEventListener('click', () => {
  if (!S.sol) { toast('Elija la solicitud o registre una nueva.', true); return $('solSel').focus(); }
  imprimirSolicitud(S.sol);
});
function pintarDescargas() {
  $('descPolitica').innerHTML = politicaHTML();
  const p = S.parroquia || {}, faltan = [!p.nit && 'NIT', !p.direccion && 'dirección', !p.correo && 'correo', !p.telefono && 'teléfono', !p.politica_desde && 'fecha de vigencia de la política'].filter(Boolean);
  $('descAviso').textContent = faltan.length ? `Para completar la política, el administrador debe llenar en Parroquia: ${faltan.join(', ')}.` : '';
}
$('dlPolitica').addEventListener('click', () => imprimirCarta(encabezadoCarta() + politicaHTML(true)));
$('dlFormato').addEventListener('click', () => imprimirCarta(autorizacionHTML(null)));

/* =====================================================================
   SOLICITUDES: quién pide el documento, de quién es y si ya se entregó
   ===================================================================== */
const abierta = x => x.estado === 'pendiente' || x.estado === 'elaborada';
const EST_SOL = { pendiente: ['Pendiente', 'idx'], elaborada: ['Lista para entregar', 'ok'], entregada: ['Entregada', 'ok'], anulada: ['Anulada', 'bad'] };
$('zTipo').innerHTML = Object.entries(DOCS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');

async function cargarSolicitudes() {
  const { data, error } = await sb.from('solicitudes').select('*').order('created_at', { ascending: false }).limit(300);
  if (error) { if (S.perfil.rol !== 'consulta') fallo(error, 'No se pudieron cargar las solicitudes.'); }
  else {
    S.solicitudes = data;
    if (S.sol?.id) S.sol = data.find(x => x.id === S.sol.id) || S.sol;
  }
  pintarSolicitudes(); pintarSelSolicitud();
}
function pintarSolicitudes() {
  const q = norm(val('zq'));
  const l = S.solicitudes.filter(x => (!$('zEstado').value || abierta(x)) && (!q || norm(x.titular + ' ' + x.solicitante.nombre + ' ' + x.solicitante.documento).includes(q)));
  $('zCuenta').textContent = `${l.length}`;
  const ro = S.perfil?.rol === 'consulta';
  $('tSol').tBodies[0].innerHTML = l.map(x => {
    const b = (a, t, pri) => `<button class="btn sm${pri ? ' pri' : ''}" data-a="${a}" data-id="${esc(x.id)}">${t}</button>`;
    return `<tr><td>${esc(fecha(x.fecha, 'n'))}</td>
    <td><b>${esc(x.titular)}</b><div class="muted">${esc(nomDoc(x.tipo))}${x.libro && x.tipo !== 'catequesis' ? ' · ' + esc(ubic(x)) : ''}</div></td>
    <td>${esc(x.solicitante.nombre)}<div class="muted">${esc(x.solicitante.relacion)}${x.solicitante.telefono ? ' · ' + esc(x.solicitante.telefono) : ''}</div></td>
    <td><span class="tag ${EST_SOL[x.estado][1]}">${EST_SOL[x.estado][0]}</span>${x.papel_numero ? `<div class="muted">Papel Nº ${esc(x.papel_numero)}</div>` : ''}${x.fecha_entrega ? `<div class="muted">${esc(fecha(x.fecha_entrega, 'n'))}</div>` : ''}</td>
    <td class="act">${!ro && abierta(x) && ACTAS[x.tipo] ? b('elaborar', x.estado === 'pendiente' ? 'Elaborar' : 'Abrir', x.estado === 'pendiente') : ''}${!ro && (x.estado === 'elaborada' || (x.estado === 'pendiente' && !ACTAS[x.tipo])) ? b('entregar', 'Entregada', 1) : ''}${b('imprimir', 'Imprimir')}${!ro && x.estado === 'pendiente' ? b('anular', 'Anular') : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">No hay solicitudes para mostrar.</td></tr>';
}
$('zq').addEventListener('input', pintarSolicitudes);
$('zEstado').addEventListener('change', pintarSolicitudes);
$('tSol').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const x = S.solicitudes.find(y => y.id === b.dataset.id), a = b.dataset.a;
  if (a === 'imprimir') return imprimirSolicitud(x);
  if (a === 'elaborar') return elaborar(x);
  let cambio;
  if (a === 'entregar') {
    if (!await preguntar('Marcar como entregada', `${nomDoc(x.tipo)} de ${x.titular}, entregada hoy a ${x.solicitante.nombre}.`)) return;
    cambio = { estado: 'entregada', fecha_entrega: hoy() };
  } else {
    if (!await preguntar('Anular solicitud', `${nomDoc(x.tipo)} de ${x.titular}, pedida por ${x.solicitante.nombre}.`)) return;
    cambio = { estado: 'anulada' };
  }
  const { error } = await sb.from('solicitudes').update(cambio).eq('id', x.id);
  if (error) return fallo(error);
  if (S.sol?.id === x.id) vincularSolicitud(null);
  toast(a === 'entregar' ? 'Solicitud entregada.' : 'Solicitud anulada.'); cargarSolicitudes();
});

/* ---------- formulario ---------- */
function leerSolicitante() {
  return { nombre: val('sNombre'), documento: val('sDoc'), relacion: $('sRel').value, telefono: val('sTel') || null, correo: val('sMail') || null };
}
function infoSolicitud() {
  const cat = $('zTipo').value === 'catequesis', conLibro = TIPOS_LIBRO.includes($('zTipo').value);
  $('zUbic').hidden = !conLibro;
  $('zInfo').textContent = S.zReg ? `Partida encontrada: ${ubic(S.zReg)}. Al elaborar se abre con sus datos.`
    : conLibro ? 'Si no aparece en el índice, siga: puede dejar libro, folio y número vacíos.' : cat ? 'El certificado se elabora después en Expedir.' : '';
}
function limpiarSolicitud() {
  ['zTit', 'zLibro', 'zFolio', 'zNum', 'sNombre', 'sDoc', 'sTel', 'sMail'].forEach(id => { $(id).value = ''; });
  $('sRel').selectedIndex = 0; $('zSug').hidden = true; S.zReg = null; S.volver = false; infoSolicitud();
}
$('zLimpiar').addEventListener('click', limpiarSolicitud);
function soltarPartida() { if (S.zReg) { S.zReg = null; ['zLibro', 'zFolio', 'zNum'].forEach(id => { $(id).value = ''; }); } infoSolicitud(); }
$('zTipo').addEventListener('change', () => { soltarPartida(); sugerir(); });
// Si corrigen a mano la ubicación, ya no es la partida elegida
['zLibro', 'zFolio', 'zNum'].forEach(id => $(id).addEventListener('input', () => { S.zReg = null; infoSolicitud(); }));
let sugT, sugN = 0;
$('zTit').addEventListener('input', () => { soltarPartida(); clearTimeout(sugT); sugT = setTimeout(sugerir, 250); });
async function sugerir() {
  const n = ++sugN, t = $('zTipo').value, q = norm(val('zTit')).replace(/[%_,()]/g, ' ').trim();
  if (q.length < 3 || !ACTAS[t]) { $('zSug').hidden = true; return; }
  let c = sb.from('registros').select('*').eq('tipo', t).limit(6);
  q.split(/\s+/).forEach(p => { c = c.ilike('busqueda', `%${p}%`); });
  const { data, error } = await c;
  if (error || n !== sugN) return;
  S.sug = data; $('zSug').hidden = !data.length;
  $('zSug').innerHTML = data.map((r, i) => `<button type="button" data-i="${i}"><b>${esc(r.nombre)}</b><span>${esc([ubic(r), r.fecha ? r.fecha.slice(0, 4) : r.fecha_aprox, textoPadres(r) || r.referencia].filter(Boolean).join(' · '))}</span></button>`).join('');
}
$('zSug').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  elegirPartida(S.sug[b.dataset.i]); $('sNombre').focus();
});
function elegirPartida(r) {
  S.zReg = r; $('zTit').value = r.nombre; $('zLibro').value = r.libro; $('zFolio').value = r.folio; $('zNum').value = r.numero;
  $('zSug').hidden = true; infoSolicitud();
}
async function guardarSolicitud(conImpresion) {
  const sol = leerSolicitante(), tipo = $('zTipo').value, conLibro = TIPOS_LIBRO.includes(tipo);
  const falta = [['zTit', 'Escriba de quién es la partida.'], ['sNombre', 'Escriba el nombre de quien solicita.'], ['sDoc', 'Escriba el documento de quien solicita.']].find(([id]) => !val(id));
  if (falta) { toast(falta[1], true); return $(falta[0]).focus(); }
  const x = {
    fecha: hoy(), solicitante: sol, tipo, titular: val('zTit'), registro_id: S.zReg?.id || null,
    libro: conLibro ? val('zLibro') || null : null, folio: conLibro ? val('zFolio') || null : null, numero: conLibro ? val('zNum') || null : null
  };
  const btn = [$('zGuardar'), $('zImprimir')]; btn.forEach(b => { b.disabled = true; });
  const { data, error } = await sb.from('solicitudes').insert({ ...x, parroquia_id: S.parroquia.id }).select().single();
  btn.forEach(b => { b.disabled = false; });
  // Sin la actualización de la base, la solicitud sirve para esta copia aunque no quede en la lista
  if (error && !faltaBase(error)) return fallo(error);
  const nueva = data || { ...x, id: null, estado: 'pendiente' }, volver = S.volver;
  if (data) { S.solicitudes.unshift(data); toast('Solicitud guardada.'); } else fallo(error);
  limpiarSolicitud(); pintarSolicitudes();
  if (volver) { vincularSolicitud(nueva); location.hash = 'expedir'; }
  else if (!data) elaborar(nueva);
  if (conImpresion) imprimirSolicitud(nueva);
}
$('zGuardar').addEventListener('click', () => guardarSolicitud(false));
$('zImprimir').addEventListener('click', () => guardarSolicitud(true));
function imprimirSolicitud(x) {
  imprimirCarta(autorizacionHTML({ sol: x.solicitante, tipo: nomDoc(x.tipo), nombre: x.titular, libro: x.libro, folio: x.folio, numero: x.numero, dia: x.fecha, entrega: x.fecha_entrega, papel: x.papel_numero }));
}

/* ---------- unión con Expedir ---------- */
function vincularSolicitud(x) { S.sol = x; $('autFirmada').checked = !!x?.autorizacion_firmada; pintarSelSolicitud(); }
function pintarSelSolicitud() {
  const l = S.solicitudes.filter(x => x.tipo === S.tipo && abierta(x));
  if (S.sol && !l.some(x => x.id === S.sol.id)) l.unshift(S.sol);
  $('solSel').innerHTML = `<option value="">${l.length ? 'Elija la solicitud' : 'No hay solicitudes pendientes de este documento'}</option>` +
    l.map(x => `<option value="${esc(x.id || 'temporal')}">${esc(x.solicitante.nombre)} · pide la de ${esc(x.titular)}</option>`).join('');
  $('solSel').value = S.sol ? S.sol.id || 'temporal' : '';
  const s = S.sol?.solicitante;
  $('solInfo').textContent = s ? [s.documento, s.relacion, s.telefono].filter(Boolean).join(' · ') : '';
}
$('solSel').addEventListener('change', () => {
  const v = $('solSel').value;
  if (v !== 'temporal') vincularSolicitud(S.solicitudes.find(x => x.id === v) || null);
});
$('btnSolNueva').addEventListener('click', () => {
  const f = leerForm(); limpiarSolicitud();
  $('zTipo').value = DOCS[S.tipo] ? S.tipo : 'otro'; $('zTit').value = f.nombre;
  $('zLibro').value = f.libro; $('zFolio').value = f.folio; $('zNum').value = f.numero;
  S.zReg = S.reg; S.volver = true; infoSolicitud();
  location.hash = 'solicitudes'; setTimeout(() => $('sNombre').focus(), 60);
});
async function elaborar(x) {
  let r = null;
  const base = () => sb.from('registros').select('*');
  const q = x.registro_id ? base().eq('id', x.registro_id)
    : x.libro && x.folio && x.numero ? base().eq('tipo', x.tipo).eq('libro', x.libro).eq('folio', x.folio).eq('numero', x.numero) : null;
  if (q) {
    const { data, error } = await q.maybeSingle();
    if (error) return fallo(error, 'No se pudo abrir la partida.');
    r = data;
  }
  if (r) cargarPartida(r);
  else {
    S.tipo = x.tipo; nuevaPartida();
    if (!ACTAS[x.tipo].sinLibro) { $('libro').value = x.libro || ''; $('folio').value = x.folio || ''; $('numero').value = x.numero || ''; }
    if (x.tipo === 'matrimonio') { const [a, b] = x.titular.split(' y '); $('x_novio').value = a || ''; $('x_novia').value = b || ''; }
    else $('nombre').value = x.titular;
    render();
  }
  vincularSolicitud(x); location.hash = 'expedir';
}
infoSolicitud();

/* =====================================================================
   MI CUENTA: correo de ingreso y contraseña
   ===================================================================== */
async function pintarCuenta() {
  const { data: { user } } = await sb.auth.getUser();
  $('aEmail').textContent = user?.email || '';
  $('aNuevo').value = user?.new_email || '';
  if (user?.new_email) $('aEmail').textContent += ` (pendiente de confirmar: ${user.new_email})`;
}
$('aCambiar').addEventListener('click', async () => {
  const email = val('aNuevo').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast('Escriba un correo válido.', true);
  if (email === $('aEmail').textContent.split(' ')[0]) return toast('Ese ya es su correo actual.', true);
  $('aCambiar').disabled = true;
  const { error } = await sb.auth.updateUser({ email }, { emailRedirectTo: location.origin + location.pathname });
  $('aCambiar').disabled = false;
  if (error) {
    console.error(error);
    return toast(/registered|exists/i.test(error.message) ? 'Ese correo ya lo usa otro usuario.' : 'No se pudo cambiar el correo. Intente de nuevo.', true);
  }
  toast(`Le enviamos un enlace a ${email} para confirmar el cambio.`);
  pintarCuenta();
});
$('aGuardarPass').addEventListener('click', async () => {
  const p1 = $('aPass1').value, p2 = $('aPass2').value;
  if (p1.length < 8) return toast('La contraseña debe tener al menos 8 caracteres.', true);
  if (p1 !== p2) return toast('Las dos contraseñas no coinciden.', true);
  $('aGuardarPass').disabled = true;
  const { error } = await sb.auth.updateUser({ password: p1 });
  $('aGuardarPass').disabled = false;
  if (error) { console.error(error); return toast('No se pudo cambiar la contraseña. Intente de nuevo.', true); }
  $('aPass1').value = $('aPass2').value = '';
  toast('Contraseña actualizada.');
});

/* ---------- arranque ---------- */
if (document.fonts) document.fonts.ready.then(() => { if (!$('app').hidden) layout(); });
sb.auth.getSession().then(({ data }) => { if (data.session) iniciar(); else mostrarLogin(); });
