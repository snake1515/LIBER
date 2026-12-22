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

const TIPOS = { bautismo: 'Bautismo', confirmacion: 'Confirmación', primera_comunion: 'Primera comunión', matrimonio: 'Matrimonio', exequias: 'Exequias' };
const S = { perfil: null, parroquia: null, clerigos: [], libros: [], reg: null, manual: false, idxEdit: null, libEdit: null, cleEdit: null };

/* ---------- utilidades ---------- */
let toastT;
function toast(msg, err) {
  const t = $('toast'); t.textContent = msg; t.classList.toggle('err', !!err); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), err ? 6000 : 3000);
}
function fallo(error, msg) {
  console.error(error);
  if (error && error.code === '23505') return toast('Ya existe una partida o libro con esos mismos datos (libro, folio y número).', true);
  if (error && error.code === '42501') return toast('Su usuario no tiene permiso para esta acción.', true);
  if (error && (error.code === 'PGRST204' || error.code === '42703')) return toast('Falta actualizar la base de datos: ejecute supabase/actualizacion_autorizacion_datos.sql en Supabase (SQL Editor).', true);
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
  await Promise.all([cargarClerigos(), cargarLibros()]);
  pintarParroquia(); aplicarImpresion(S.parroquia.impresion || {});
  $('fExp').value = hoy();
  if (S.perfil.rol === 'consulta') document.querySelectorAll('#btnGuardar,#btnImprimir,#iGuardar,#lGuardar,#cGuardar,#pGuardar').forEach(b => b.disabled = true);
  nuevaPartida();
  ir();
}

/* =====================================================================
   NAVEGACIÓN
   ===================================================================== */
const VISTAS = ['expedir', 'indice', 'historial', 'libros', 'clerigos', 'descargas', 'config', 'cuenta'];
function ir() {
  const v = VISTAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'expedir';
  VISTAS.forEach(x => { $('v-' + x).hidden = x !== v; });
  document.querySelectorAll('.nav a').forEach(a => { if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v === 'expedir') layout();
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
  $('dNit').textContent = [p.nit && 'NIT. ' + p.nit, p.telefono && 'Tel. ' + p.telefono].filter(Boolean).join(' · ');
  $('dDir').textContent = p.direccion || '';
  $('dMail').textContent = p.correo || '';
  $('preDio').textContent = (p.diocesis || '').toUpperCase();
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
const tipoOpts = () => Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('qTipo').insertAdjacentHTML('beforeend', tipoOpts());
$('iTipo').innerHTML = tipoOpts();
$('lTipo').innerHTML = tipoOpts();

/* =====================================================================
   EXPEDIR: una plantilla por tipo de acta
   ===================================================================== */
// Definición de cada acta: campos del formulario y texto que se imprime.
// Tipos de campo: texto (por defecto), date, num, sexo, civil. full = ocupa toda la fila.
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
    titulo: 'ACTA DE MATRIMONIO', fecha: 'Fecha del matrimonio', ministro: 'Presbítero que presenció', persona: null, enLinea: true,
    grupos: [
      ['Esposo', [['novio', 'Nombre completo del esposo', 0, 1], ['novioPadre', 'Padre'], ['novioMadre', 'Madre'], ['novioBau', 'Bautizado en la parroquia', 0, 1], ['novioBauF', 'Fecha de bautismo', 'date']]],
      ['Esposa', [['novia', 'Nombre completo de la esposa', 0, 1], ['noviaPadre', 'Padre'], ['noviaMadre', 'Madre'], ['noviaBau', 'Bautizada en la parroquia', 0, 1], ['noviaBauF', 'Fecha de bautismo', 'date']]],
      ['Testigos y expediente', [['testigos', 'Testigos', 0, 1], ['expediente', 'Expediente Nº (no se imprime)'], ['dispensa', 'Dispensa de proclamas o impedimentos (no se imprime)', 0, 1]]]
    ],
    nombre: d => [d.novio, d.novia].filter(Boolean).join(' y '),
    cabecera: d => [d.novio, d.novia].map(x => (x || '').toUpperCase()),
    texto: (d, k) => {
      const fila = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
      const persona = (n, hija) => `<tr><td colspan="2" class="mn"><b>${k.esc((d[n] || '______').toUpperCase())}</b></td></tr>` +
        fila(hija ? 'Hija de:' : 'Hijo de:', `${k.v(n + 'Padre')}<br>${k.v(n + 'Madre')}`) +
        fila(hija ? 'Bautizada en la Parroquia:' : 'Bautizado en la Parroquia:', k.v(n + 'Bau')) +
        fila('Fecha:', k.f(d[n + 'BauF'], 'n'));
      return `En la ${k.PARt}, a ${k.F}, cumplidas las prescripciones canónicas, ${k.MIN}, presenció el matrimonio que contrajo:` +
        `<table class="mt">${persona('novio')}${persona('novia', 1)}${fila('<b>TESTIGOS:</b>', k.v('testigos'))}</table>Doy fe: ${k.FE}`;
    }
  },
  exequias: {
    titulo: 'ACTA DE EXEQUIAS', fecha: 'Fecha de las exequias', ministro: 'Ministro que ofició', persona: 'Difunto',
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
  $('fLabel').textContent = a.fecha; $('mLabel').textContent = a.ministro;
  $('nombreCard').hidden = !a.persona; if (a.persona) $('nLabel').textContent = a.persona;
  $('dTit').textContent = a.titulo;
  const ctl = ([id, label, tipo, full]) => {
    const x = 'x_' + id, cls = full ? ' class="full"' : '';
    if (tipo === 'sexo') return `<label${cls}>${label}<select id="${x}"><option value="m">Masculino</option><option value="f">Femenino</option></select></label>`;
    if (tipo === 'civil') return `<label${cls}>${label}<select id="${x}"><option value=""></option>${CIVIL.map(c => `<option>${c}</option>`).join('')}</select></label>`;
    return `<label${cls}>${label}<input id="${x}"${tipo === 'date' ? ' type="date"' : tipo === 'num' ? ' type="number" min="0"' : ''}></label>`;
  };
  $('tipoCampos').innerHTML = a.grupos.map(([t, cs], i) => `<div class="card"><h2>${t}</h2><div class="grid">${cs.map(ctl).join('')}</div>${i === a.grupos.length - 1 ? '<p class="hint">Si un dato no aparece en el libro, déjelo vacío: se imprime «No registra».</p>' : ''}</div>`).join('');
  dlLibros(S.tipo);
}
$('tipos').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b || b.dataset.t === S.tipo) return;
  S.tipo = b.dataset.t; nuevaPartida();
});

function limpiarSolicitante() {
  ['sNombre', 'sDoc', 'sTel', 'sMail'].forEach(id => { $(id).value = ''; });
  $('sRel').selectedIndex = 0; $('autFirmada').checked = false;
}
function nuevaPartida() {
  S.reg = null; reiniciarManual(); pintarCampos(); limpiarSolicitante();
  ['libro', 'folio', 'numero', 'nombre', 'fBau', 'notas', 'papel', 'minOtro', 'dfOtro'].forEach(id => { $(id).value = ''; });
  const firstAct = S.clerigos.find(c => c.activo);
  if (firstAct) { $('ministro').value = firstAct.id; $('doyfe').value = firstAct.id; }
  else { $('ministro').value = 'otro'; $('doyfe').value = 'otro'; }
  $('banner').style.display = 'none';
  $('estadoReg').textContent = 'Partida nueva: se guardará en el libro digital al guardar o imprimir.';
  render();
}

function cargarPartida(r) {
  S.tipo = r.tipo; S.reg = r; reiniciarManual(); pintarCampos();
  const d = r.datos || {};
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
    ? `Acta completa · actualizada ${new Date(r.updated_at).toLocaleDateString('es-CO')}`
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
  $('minOtroL').hidden = $('ministro').value !== 'otro';
  $('dfOtroL').hidden = $('doyfe').value !== 'otro';
  const nomPar = S.parroquia?.nombre || '';
  const k = {
    esc, PAR: esc(nomPar.toUpperCase()), PARt: esc(nomPar),
    F: fecha($('fBau').value, modo), f: (s, m) => fecha(s, m || modo),
    MIN: esc(mc ? `${mc.tratamiento} ${mc.nombre}` : (val('minOtro') || '__________')),
    minDado: !!(mc || val('minOtro')),
    FE: esc(dc ? `${dc.nombre}, ${dc.abreviatura}` : (val('dfOtro') || '__________')),
    NOM: esc(val('nombre').toUpperCase()),
    hijo: d.sexo === 'f' ? 'Hija' : 'Hijo',
    v: (id, vacio) => esc(d[id] || (vacio ?? 'No registra'))
  };
  $('dRef').innerHTML = a.enLinea
    ? `LIBRO ${esc(val('libro'))} &nbsp;&nbsp; FOLIO ${esc(val('folio'))} &nbsp;&nbsp; NUMERAL ${esc(val('numero'))}`
    : `LIBRO ${esc(val('libro'))}<br>FOLIO ${esc(val('folio'))}<br>NÚMERO ${esc(val('numero'))}`;
  $('dName').innerHTML = a.cabecera ? a.cabecera(d).map(esc).join('<br>') : k.NOM;
  if (!S.manual) $('dBody').innerHTML = a.texto(d, k);
  const notas = $('notas').value.split('\n').map(s => s.trim()).filter(Boolean);
  $('dNotes').innerHTML = notas.length ? notas.map(esc).join('<br>') : 'SIN ANOTACIÓN MARGINAL EN LA FECHA';
  $('dExp').textContent = `Es fiel copia del original expedida en ${S.parroquia?.ciudad_expedicion || ''}, el ${fecha($('fExp').value, 'n')}.`;
  $('dFirma').textContent = fc ? `${fc.abreviatura} ${fc.nombre}` : '';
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
  if (!r.libro || !r.folio || !r.numero || !r.nombre) { toast(S.tipo === 'matrimonio' ? 'Libro, folio, número y nombres de los esposos son obligatorios.' : 'Libro, folio, número y nombre son obligatorios.', true); return null; }
  const base = S.reg?.id
    ? sb.from('registros').update(r).eq('id', S.reg.id)
    : sb.from('registros').insert({ ...r, parroquia_id: S.parroquia.id });
  const { data, error } = await base.select().single();
  if (error) { fallo(error); return null; }
  const manual = S.manual, html = $('dBody').innerHTML;
  cargarPartida(data);
  if (manual) { S.manual = true; $('dBody').innerHTML = html; $('manual').style.display = 'flex'; }
  if (!silencioso) toast('Partida guardada en el libro digital.');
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
  const sol = leerSolicitante();
  if (!sol.nombre || !sol.documento) { toast('Escriba el nombre y el documento de quien solicita la copia.', true); return $(sol.nombre ? 'sDoc' : 'sNombre').focus(); }
  if (!$('autFirmada').checked) { toast('Falta la autorización de tratamiento de datos firmada por el solicitante.', true); return $('autFirmada').focus(); }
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
    solicitante: sol, autorizacion_firmada: true,
    texto: { html: $('doc').innerHTML, editado_a_mano: S.manual }
  });
  if (error) return fallo(error, 'No se pudo registrar la expedición; no se imprimió.');
  toast('Expedición registrada.');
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
      <td><b>${esc(r.nombre)}</b>${r.referencia ? `<div class="muted">${esc(r.referencia)}</div>` : ''}${r.dudosos ? `<div class="muted">Por verificar: ${esc(r.dudosos)}</div>` : ''}</td>
      <td>${esc(TIPOS[r.tipo])}</td>
      <td>L ${esc(r.libro)} · F ${esc(r.folio)} · Nº ${esc(r.numero)}${r.numero_alt ? ` <span class="muted">(${esc(r.numero_alt)})</span>` : ''}</td>
      <td>${esc(r.fecha ? r.fecha.slice(0, 4) : (r.fecha_aprox || r.anio || ''))}</td>
      <td><span class="tag ${r.estado === 'completa' ? 'ok' : 'idx'}">${r.estado === 'completa' ? 'Acta completa' : 'Solo índice'}</span></td>
      <td class="act"><button class="btn sm pri" data-exp="${i}">${r.estado === 'completa' ? 'Expedir' : 'Completar acta'}</button>
        <button class="btn sm" data-ed="${i}">Editar índice</button></td></tr>`).join('')
    || '<tr><td colspan="6" class="muted">No hay partidas que coincidan.</td></tr>';
}
['q', 'qTipo', 'qEstado'].forEach(id => $(id).addEventListener('input', () => { clearTimeout(buscarT); buscarT = setTimeout(buscar, 250); }));
$('tRes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const r = S.resultados[b.dataset.exp ?? b.dataset.ed];
  if (b.dataset.exp !== undefined) { limpiarSolicitante(); cargarPartida(r); location.hash = 'expedir'; }
  else editarIndice(r);
});

function limpiarIndice(mantener) {
  const keep = mantener ? ['iTipo', 'iLibro', 'iFolio'] : ['iTipo'];
  ['iLibro', 'iFolio', 'iNum', 'iAlt', 'iNombre', 'iFecha', 'iAprox', 'iRef', 'iDud'].forEach(id => { if (!keep.includes(id)) $(id).value = ''; });
  S.idxEdit = null; $('idxTitulo').textContent = 'Agregar al índice'; $('iCancelar').hidden = true; $('iGuardar').textContent = 'Guardar y siguiente';
}
function editarIndice(r) {
  S.idxEdit = r;
  $('iTipo').value = r.tipo; $('iLibro').value = r.libro; $('iFolio').value = r.folio; $('iNum').value = r.numero;
  $('iAlt').value = r.numero_alt || ''; $('iNombre').value = r.nombre; $('iFecha').value = r.fecha || '';
  $('iAprox').value = r.fecha_aprox || ''; $('iRef').value = r.referencia || ''; $('iDud').value = r.dudosos || '';
  $('idxTitulo').textContent = 'Editar entrada del índice'; $('iCancelar').hidden = false; $('iGuardar').textContent = 'Guardar cambios';
  $('idxCard').scrollIntoView({ behavior: 'smooth' });
}
$('iCancelar').addEventListener('click', () => limpiarIndice(false));
$('iTipo').addEventListener('change', () => dlLibros($('iTipo').value));
$('iGuardar').addEventListener('click', async () => {
  const aprox = val('iAprox');
  const r = {
    tipo: $('iTipo').value, libro: val('iLibro'), folio: val('iFolio'), numero: val('iNum'),
    numero_alt: val('iAlt') || null, nombre: val('iNombre'), fecha: $('iFecha').value || null,
    fecha_aprox: aprox || null, anio: $('iFecha').value ? null : (+(/\b(1[5-9]\d\d|20\d\d)\b/.exec(aprox) || [])[1] || null),
    referencia: val('iRef') || null, dudosos: val('iDud') || null
  };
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
    <td><b>${esc(x.registros?.nombre)}</b><div class="muted">${esc(TIPOS[x.tipo] || x.tipo)}</div></td>
    <td>L ${esc(x.registros?.libro)} · F ${esc(x.registros?.folio)} · Nº ${esc(x.registros?.numero)}</td>
    <td>${x.solicitante?.nombre ? `${esc(x.solicitante.nombre)}<div class="muted">${esc(x.solicitante.relacion || '')}${x.autorizacion_firmada ? ' · autorización firmada' : ''}</div>` : '<span class="muted">—</span>'}</td>
    <td>${esc(x.clerigos ? x.clerigos.abreviatura + ' ' + x.clerigos.nombre : '')}</td>
    <td>${esc(x.papel_numero || '—')}</td>
    <td>${x.anulada ? `<span class="tag bad">Anulada</span><div class="muted">${esc(x.motivo_anulacion)}</div>` : '<span class="tag ok">Vigente</span>'}</td>
    <td class="act"><button class="btn sm" data-re="${i}">Abrir partida</button>${x.anulada ? '' : `<button class="btn sm" data-an="${i}">Anular</button>`}</td></tr>`).join('')
    || '<tr><td colspan="8" class="muted">Todavía no se han expedido copias.</td></tr>';
}
$('tHist').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.re !== undefined) { limpiarSolicitante(); cargarPartida(S.hist[b.dataset.re].registros); location.hash = 'expedir'; return; }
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
  $('lTipo').value = l.tipo; $('lNum').value = l.numero; $('lDesde').value = l.anio_desde || ''; $('lHasta').value = l.anio_hasta || '';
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
function leerSolicitante() {
  return { nombre: val('sNombre'), documento: val('sDoc'), relacion: $('sRel').value, telefono: val('sTel') || null, correo: val('sMail') || null };
}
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
  const ubic = d && (d.libro || d.folio || d.numero) ? `Libro ${c(d.libro)} · Folio ${c(d.folio)} · Nº ${c(d.numero)}` : '';
  return `${encabezadoCarta()}
<h1>Solicitud de documento y autorización de tratamiento de datos</h1>
<p>Fecha: ${d ? fecha(hoy(), 'n') : '_____ / _____ / ________'}</p>
<h3>Datos del solicitante</h3>
<table>${fila('Nombres y apellidos', d ? c(d.sol.nombre) : '')}${fila('Tipo y número de documento', d ? c(d.sol.documento) : '')}${fila('Teléfono', d ? c(d.sol.telefono) : '')}${fila('Correo electrónico', d ? c(d.sol.correo) : '')}${fila('Relación con el titular de la partida', rel)}</table>
<h3>Documento solicitado</h3>
<table>${fila('Tipo de documento', d ? c(d.tipo) : 'Bautismo · Confirmación · Primera comunión · Matrimonio · Exequias · Paz y salvo · Otro')}${fila('Titular de la partida', d ? c(d.nombre) : '')}${fila('Fecha del sacramento', d ? c(d.fecha) : '')}${fila('Libro / folio / número', ubic)}</table>
<h3>Autorización</h3>
<p class="txt">Declaro que conozco la Política de tratamiento de datos personales de la ${c(p.nombre) || 'Parroquia'} y autorizo de manera previa, expresa e informada el tratamiento de mis datos y de los datos de la partida solicitada para buscar, expedir y entregar el documento y llevar registro de esta solicitud, conforme a la Ley 1581 de 2012.</p>
<p class="txt">Entiendo que los registros sacramentales revelan convicciones religiosas y son datos sensibles, y que no estoy obligado(a) a suministrar datos sensibles adicionales a los necesarios para el trámite. Cuando la partida es de un menor, actúo como su representante legal. Cuando no soy el titular, declaro que tengo legitimidad o autorización escrita para solicitarla.</p>
<p class="txt">Conozco mis derechos a conocer, actualizar y rectificar mis datos y a presentar consultas o reclamos en el despacho parroquial${p.correo ? ' o al correo ' + c(p.correo) : ''}.</p>
<div class="firmas"><div><div class="linea">Firma del solicitante</div><p style="margin-top:14pt">Nombre: ${d ? c(d.sol.nombre) : '_______________________________'} &nbsp; Documento: ${d ? c(d.sol.documento) : '________________'}</p></div><div class="huella">Huella (opcional)</div></div>
<div class="ofi">Espacio para la Parroquia · Recibido por: ____________________________ · Fecha: ______________</div>`;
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
  const sol = leerSolicitante();
  if (!sol.nombre || !sol.documento) { toast('Escriba el nombre y el documento de quien solicita.', true); return $(sol.nombre ? 'sDoc' : 'sNombre').focus(); }
  const f = leerForm();
  imprimirCarta(autorizacionHTML({ sol, tipo: TIPOS[S.tipo], nombre: f.nombre, libro: f.libro, folio: f.folio, numero: f.numero, fecha: f.fecha ? fecha(f.fecha, 'n') : '' }));
});
function pintarDescargas() {
  $('descPolitica').innerHTML = politicaHTML();
  const p = S.parroquia || {}, faltan = [!p.nit && 'NIT', !p.direccion && 'dirección', !p.correo && 'correo', !p.telefono && 'teléfono', !p.politica_desde && 'fecha de vigencia de la política'].filter(Boolean);
  $('descAviso').textContent = faltan.length ? `Para completar la política, el administrador debe llenar en Parroquia: ${faltan.join(', ')}.` : '';
}
$('dlPolitica').addEventListener('click', () => imprimirCarta(encabezadoCarta() + politicaHTML(true)));
$('dlFormato').addEventListener('click', () => imprimirCarta(autorizacionHTML(null)));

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
