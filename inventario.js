// ============================================
// MÓDULOS INVENTARIO & CONTAINERS — LST
// Generadores (con eventos), Maq. Menor,
// Herramientas, Containers
// ============================================

// ── Empty state con ícono (compartido con app-v2.js) ──
// Si app-v2.js ya la definió global, no la redefinimos
if (typeof emptyState === 'undefined') {
  window.emptyState = function(titulo, subtitulo, iconPath) {
    const path = iconPath || `<path d="M3 7h18M3 12h18M3 17h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`;
    return `<div class="empty">
      <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none">${path}</svg></div>
      <div class="empty-title">${titulo}</div>
      ${subtitulo ? `<div class="empty-sub">${subtitulo}</div>` : ''}
    </div>`;
  };
}

// ── Carpeta Drive exclusiva para fotos de Inventario & Containers ──
const DRIVE_INV_FOLDER = '1VTFqBY-uF8vAapnsnnF2YvN8T5CUb52g';

// ── Paneles secundarios de inventario (ocultan el FAB) ────────
const INV_PANELES_SECUNDARIOS = [
  'panel-inv-detalle','panel-inv-edit','panel-gen-evento',
  'panel-cont-detalle','panel-cont-edit',
  'panel-nuevo-inv','panel-nuevo-cont',
  'panel-and-nuevo','panel-and-edit',
];

// Actualiza visibilidad del FAB según si hay algún panel secundario visible
function _invActualizarFab() {
  const algunAbierto = INV_PANELES_SECUNDARIOS.some(id => {
    const el = document.getElementById(id);
    return el && !el.classList.contains('hidden');
  });
  document.querySelectorAll('#mod-inventario .fab-btn, #mod-containers .fab-btn')
    .forEach(fab => { fab.style.display = algunAbierto ? 'none' : ''; });
}

// MutationObserver: detecta cambios de clase en los paneles y actualiza FAB
// automáticamente sin importar qué función cierre el panel
document.addEventListener('DOMContentLoaded', function() {
  const observer = new MutationObserver(_invActualizarFab);
  INV_PANELES_SECUNDARIOS.forEach(function(id) {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['class'] });
  });
});

// ── Nombres de hojas (agregados a config.js via JS) ──────────
const SHEET_GENERADORES  = 'GENERADORES';
const SHEET_MAQ_MENOR    = 'MAQUINARIA MENOR';
const SHEET_HERRAMIENTAS = 'HERRAMIENTAS';
const SHEET_TOPOGRAFICO  = 'EQUIPOS TOPOGRAFICOS';
const SHEET_CONTAINERS   = 'CONTENEDORES';
const SHEET_GEN_EVENTOS  = 'MANT-GEN'; // hoja de eventos generadores (nombre real de la pestaña en el Sheet)
const SHEET_MOVIMIENTOS  = 'MOVIMIENTOS'; // hoja de movimientos entre obras/bodega

// ── Datos en memoria ─────────────────────────────────────────
let allGeneradores  = [];
let allMaqMenor     = [];
let allHerramientas = [];
let allTopografico  = [];
let allContainers   = [];
let allGenEventos   = [];

// ── Estado actual de módulo ───────────────────────────────────
let invModulo = 'generadores'; // 'generadores' | 'maqmenor' | 'herramientas' | 'topografico'
let invItem   = null;          // ítem seleccionado para edición/detalle

// Devuelve el array en memoria correspondiente a un módulo de inventario —
// usado en todos lados en vez de repetir el ternario "generadores ?
// allGeneradores : maqmenor ? allMaqMenor : ..." una y otra vez.
function _invDatos(modulo) {
  if (modulo === 'generadores')  return allGeneradores;
  if (modulo === 'maqmenor')     return allMaqMenor;
  if (modulo === 'topografico')  return allTopografico;
  return allHerramientas; // 'herramientas' y cualquier otro caso caen acá
}

// ── Selección múltiple (mover en grupo) ────────────────────────
let _invModoSeleccion = false;
let _invSeleccion = new Set();
let _contModoSeleccion = false;
let _contSeleccion = new Set();
let _movMultiOverrides = {};
let _movMultiItems = [];

// Selector de color con opción "Otro..." — muestra/oculta el campo de texto libre
function _toggleColorOtro(selectId) {
  const sel = document.getElementById(selectId);
  const otro = document.getElementById(selectId + '-otro');
  if (!sel || !otro) return;
  otro.style.display = sel.value === 'OTRO' ? 'block' : 'none';
}
// Devuelve el valor final de color (predefinido o el de "otro" si corresponde)
function _valorColor(selectId) {
  const sel = document.getElementById(selectId);
  if (!sel) return '';
  if (sel.value === 'OTRO') {
    const otro = document.getElementById(selectId + '-otro');
    return (otro ? otro.value.trim().toUpperCase() : '');
  }
  return sel.value;
}
// Precarga un selector de color con un valor guardado (predefinido u "otro")
const COLORES_PREDEFINIDOS = ['AMARILLO','NARANJO','ROJO','AZUL','VERDE','GRIS','BLANCO','NEGRO'];
function _precargarColor(selectId, valorGuardado) {
  const sel = document.getElementById(selectId);
  const otro = document.getElementById(selectId + '-otro');
  if (!sel) return;
  const v = (valorGuardado || '').toUpperCase().trim();
  if (!v) { sel.value = ''; if (otro) { otro.value = ''; otro.style.display = 'none'; } return; }
  if (COLORES_PREDEFINIDOS.includes(v)) {
    sel.value = v;
    if (otro) { otro.value = ''; otro.style.display = 'none'; }
  } else {
    sel.value = 'OTRO';
    if (otro) { otro.value = v; otro.style.display = 'block'; }
  }
}
// Marca/desmarca visualmente un campo inválido y devuelve si es válido
function _campoValido(id, esValido) {
  const el = document.getElementById(id);
  if (!el) return esValido;
  el.classList.toggle('input-error', !esValido);
  return esValido;
}
function _limpiarErrores(panelId) {
  document.querySelectorAll(`#${panelId} .input-error`).forEach(el => el.classList.remove('input-error'));
}
// Hace foco en el primer campo marcado como inválido dentro de un panel
function _enfocarPrimerError(panelId) {
  const first = document.querySelector(`#${panelId} .input-error`);
  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ── Colores de estado ─────────────────────────────────────────
const INV_ESTADO_COLOR = {
  'operativo':  'green',
  'revisar':    'amber',
  'malo':       'red',
  'mala':       'red',
  'en revisión':'amber',
  'nuevo':      'blue',
};

const INV_ESTADO_BORDER = {
  'operativo':  'card--op',
  'nuevo':      'card--op',
  'revisar':    'card--obs',
  'en revisión':'card--obs',
  'malo':       'card--det',
  'mala':       'card--det',
};

function invEstadoColor(estado) {
  const k = (estado || '').toLowerCase().trim();
  return INV_ESTADO_COLOR[k] || 'gray';
}

function invEstadoBorder(estado) {
  const k = (estado || '').toLowerCase().trim();
  return INV_ESTADO_BORDER[k] || 'card--default';
}

// ── Icono simple por tipo de equipo inventario ────────────────
// Iconos de línea blancos (mismo lenguaje visual que el resto de la app),
// pensados para ir dentro de una placa con degradado (.card-icon, etc).
const INV_ICONOS = {
  generador: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="2" y="7" width="18" height="10" rx="2" stroke="white" stroke-width="1.6"/><path d="M5 10h6M5 12.5h6M5 15h6" stroke="white" stroke-width="1.4" stroke-linecap="round"/><rect x="14" y="9.5" width="4" height="5" rx="0.8" stroke="white" stroke-width="1.4"/><path d="M2 19h18M5 7V5M17 7V5" stroke="white" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  soplador: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="3" y="7" width="8" height="9" rx="2" stroke="white" stroke-width="1.6"/><path d="M11 11h7" stroke="white" stroke-width="1.8" stroke-linecap="round"/><path d="M18 9c2 1 2 3 0 4" stroke="white" stroke-width="1.4" stroke-linecap="round"/><path d="M19 7c3 1.5 3 6.5 0 8" stroke="white" stroke-width="1.2" stroke-linecap="round"/></svg>`,
  vibroapisonador: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="9" y="3" width="6" height="5" rx="1" stroke="white" stroke-width="1.6"/><path d="M10 8v3M14 8v3" stroke="white" stroke-width="1.6" stroke-linecap="round"/><path d="M7 17h10l-1.5-6h-7Z" stroke="white" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 17v2M15 17v2" stroke="white" stroke-width="1.6" stroke-linecap="round"/><path d="M14 5l6 14" stroke="white" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  aspiradora: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><ellipse cx="9" cy="8" rx="6" ry="5" stroke="white" stroke-width="1.7"/><path d="M13 11l7 8" stroke="white" stroke-width="1.7" stroke-linecap="round"/><path d="M17 16l3 3" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  turbocalefactor: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 2c2 3-2 4-2 7a3 3 0 0 0 6 0c0-1-1-2-1-2 1 4-1 5-1 5" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 14h14v6H5Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  compresor: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="3" y="6" width="14" height="9" rx="3" stroke="white" stroke-width="1.7"/><circle cx="6.5" cy="19" r="1.6" stroke="white" stroke-width="1.7"/><circle cx="13.5" cy="19" r="1.6" stroke="white" stroke-width="1.7"/><path d="M17 9h4M17 12h4" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  hidrolavadora: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="3" y="9" width="10" height="9" rx="2" stroke="white" stroke-width="1.7"/><circle cx="6" cy="20" r="1.4" stroke="white" stroke-width="1.5"/><circle cx="10" cy="20" r="1.4" stroke="white" stroke-width="1.5"/><path d="M13 12h4l4-3" stroke="white" stroke-width="1.7" stroke-linecap="round"/><path d="M17 12c1 2 1 3 0 5" stroke="white" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  'cortadora de asfalto': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="9" cy="9" r="6" stroke="white" stroke-width="1.7"/><path d="M9 5v8M5 9h8" stroke="white" stroke-width="1.5"/><path d="M13 13l8 8" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  motobomba: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="5" y="8" width="10" height="8" rx="1.5" stroke="white" stroke-width="1.6"/><circle cx="10" cy="12" r="2.2" stroke="white" stroke-width="1.5"/><path d="M2 11h3M15 11h4M19 9v4" stroke="white" stroke-width="1.6" stroke-linecap="round"/><path d="M7 16v2M13 16v2" stroke="white" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  'bomba sumergible': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 2c3 4 6 7.5 6 11a6 6 0 1 1-12 0c0-3.5 3-7 6-11Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M9.5 14a2.5 2.5 0 0 0 2.5 2.5" stroke="white" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  'placa compactadora': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="2" y="16" width="20" height="3.5" rx="1.3" stroke="white" stroke-width="1.6"/><rect x="8" y="9" width="7" height="6" rx="1.2" stroke="white" stroke-width="1.6"/><path d="M15 11l6-5" stroke="white" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  betonera: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M5 5l11-2 2 13-11 2Z" stroke="white" stroke-width="1.6" stroke-linejoin="round"/><ellipse cx="10.3" cy="3.7" rx="5.2" ry="1.6" stroke="white" stroke-width="1.4" transform="rotate(-10 10.3 3.7)"/><circle cx="6" cy="20" r="1.6" stroke="white" stroke-width="1.5"/><circle cx="13" cy="20" r="1.6" stroke="white" stroke-width="1.5"/><path d="M3 18h14" stroke="white" stroke-width="1.5" stroke-linecap="round"/></svg>`,
  'unidad motriz': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="3" y="3" width="8" height="6" rx="1.3" stroke="white" stroke-width="1.6"/><path d="M11 6q4 0 4 4t4 4" stroke="white" stroke-width="1.6" stroke-linecap="round"/><path d="M17 14l1 7" stroke="white" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  rodillo: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="6" cy="17" r="4" stroke="white" stroke-width="1.7"/><circle cx="18" cy="17" r="4" stroke="white" stroke-width="1.7"/><path d="M6 13V8a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v5" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  demoledor: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="9" y="3" width="6" height="11" rx="2" stroke="white" stroke-width="1.7"/><path d="M6 6h3M15 6h3" stroke="white" stroke-width="1.6" stroke-linecap="round"/><path d="M10.5 14l1.5 7 1.5-7" stroke="white" stroke-width="1.6" stroke-linejoin="round"/></svg>`,
  'pistola impacto': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 13h9l3-4h5v5h-5l-3 4H3Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M7 18l-2 3" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  'pulidora hormigón': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M9 3l9 5" stroke="white" stroke-width="1.7" stroke-linecap="round"/><path d="M9 3 4 13" stroke="white" stroke-width="1.7" stroke-linecap="round"/><circle cx="8" cy="17" r="4" stroke="white" stroke-width="1.7"/><circle cx="8" cy="17" r="1.4" stroke="white" stroke-width="1.4"/></svg>`,
  teodolito: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="12" cy="9" r="4" stroke="white" stroke-width="1.7"/><path d="M12 13v4M8 21l4-4 4 4M5 9H2M22 9h-3" stroke="white" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  'estacion total': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="8" y="4" width="8" height="6" rx="1.3" stroke="white" stroke-width="1.6"/><circle cx="12" cy="7" r="1.3" stroke="white" stroke-width="1.3"/><path d="M12 10v6M6 21l6-5 6 5" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4 10H1M23 10h-3" stroke="white" stroke-width="1.4" stroke-linecap="round"/></svg>`,
  nivel: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="12" cy="7" r="3.4" stroke="white" stroke-width="1.6"/><path d="M9 9.5 5 21M15 9.5l4 11.5M8 21h8" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  'gps topografico': `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 2C8 2 5 5 5 9c0 5.5 7 13 7 13s7-7.5 7-13c0-4-3-7-7-7Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="9" r="2.3" stroke="white" stroke-width="1.5"/></svg>`,
  tripode: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 4v8M12 12l-7 8M12 12l7 8M8 6l8 0" stroke="white" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="4" r="1.6" stroke="white" stroke-width="1.4"/></svg>`,
  mira: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="9" y="2" width="6" height="19" rx="1" stroke="white" stroke-width="1.6"/><path d="M9 6h6M9 10h6M9 14h6M9 18h6" stroke="white" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  prisma: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 3 21 20H3Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 3v17" stroke="white" stroke-width="1.3"/></svg>`,
  esmeril: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="9" cy="9" r="6" stroke="white" stroke-width="1.7"/><path d="M9 5v8M5 9h8" stroke="white" stroke-width="1.5"/><path d="M13 13l8 8" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  taladro: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M2 14V9a1 1 0 0 1 1-1h9l3 3h6v3h-6l-3 3H6a1 1 0 0 1-1-1v-1Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M21 11v3" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  container: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="3" y="7" width="18" height="12" rx="1.5" stroke="white" stroke-width="1.7"/><path d="M3 11h18M8 7v4M16 7v4" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  bodega: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 10 12 4l9 6" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 9v11h14V9" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 20v-6h6v6" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>`,
  oficina: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="4" y="3" width="16" height="18" rx="1.5" stroke="white" stroke-width="1.7"/><path d="M8 8h2M14 8h2M8 12h2M14 12h2M8 16h2M14 16h2" stroke="white" stroke-width="1.6" stroke-linecap="round"/></svg>`,
  baño: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M6 10V6a3 3 0 0 1 6 0" stroke="white" stroke-width="1.7" stroke-linecap="round"/><rect x="4" y="10" width="14" height="6" rx="1.5" stroke="white" stroke-width="1.7"/><path d="M6 16v3M16 16v3" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
};
const INV_ICONO_DEFAULT = `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 1 5.4-5.4L21 6l-3-3Z" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function invIcono(equipo) {
  const k = (equipo || '').toLowerCase();
  for (const [key, icon] of Object.entries(INV_ICONOS)) {
    if (k.includes(key)) return icon;
  }
  return INV_ICONO_DEFAULT;
}

// ── Parser genérico de hoja inventario ───────────────────────
// Generadores: encabezado simple en la fila 1, datos desde la fila 2
// Col: A=N° B=EQUIPO C=CODIGO D=MARCA E=MODELO F=AÑO G=COLOR H=POTENCIA
//      I=ESTADO J=UBICACION K=HOROMETRO L=PROX_MANT M=ULT_MANT N=OBS O=IMAGEN
function parseGeneradores(rows) {
  return rows
    .map((r, i) => ({ r, rowIndex: i + 2 }))   // rowIndex real ANTES de filtrar
    .filter(({ r }) => r[0] && !isNaN(parseInt(r[0])))
    .map(({ r, rowIndex }) => ({
      rowIndex,
      num:       r[0]  || '',
      equipo:    r[1]  || 'GENERADOR',
      codigo:    r[2]  || '',
      marca:     r[3]  || '',
      modelo:    r[4]  || '',
      anio:      r[5]  || '',
      color:     r[6]  || '',
      potencia:  r[7]  || '',
      estado:    r[8]  || '',
      ubicacion: r[9]  || '',
      horometro: r[10] || '',
      proxMant:  r[11] || '',
      ultMant:   r[12] || '',
      obs:       r[13] || '',
      imagen:    r[14] || '',
    }));
}

// Maq. Menor: encabezado simple en la fila 1, datos desde la fila 2
// Col A=N° B=EQUIPO C=FOTO D=MARCA E=MODELO F=MOTOR G=COLOR H=ESTADO I=UBICACION J=OBS K=NUM_IDENT
function parseMaqMenor(rows) {
  return rows
    .map((r, i) => ({ r, rowIndex: i + 2 }))
    .filter(({ r }) => r[0] && !isNaN(parseInt(r[0])))
    .map(({ r, rowIndex }) => ({
      rowIndex,
      num:       r[0] || '',
      equipo:    r[1] || '',
      foto:      r[2] || '',
      marca:     r[3] || '',
      modelo:    r[4] || '',
      motor:     r[5] || '',
      color:     r[6] || '',
      estado:    r[7] || '',
      ubicacion: r[8] || '',
      obs:       r[9] || '',
      numIdent:  r[10] || '',
    }));
}

// Herramientas: encabezado simple en la fila 1, datos desde la fila 2
// Col A=N° B=EQUIPO C=REGISTRO D=MARCA E=MODELO F=MOTOR G=COLOR H=ESTADO I=UBICACION J=OBS K=NUM_IDENT
function parseHerramientas(rows) {
  return rows
    .map((r, i) => ({ r, rowIndex: i + 2 }))
    .filter(({ r }) => r[0] && !isNaN(parseInt(r[0])))
    .map(({ r, rowIndex }) => ({
      rowIndex,
      num:       r[0]  || '',
      equipo:    r[1]  || '',
      registro:  r[2]  || '',
      marca:     r[3]  || '',
      modelo:    r[4]  || '',
      motor:     r[5]  || '',
      color:     r[6]  || '',
      estado:    r[7]  || '',
      ubicacion: r[8]  || '',
      obs:       r[9]  || '',
      numIdent:  r[10] || '',
    }));
}

// Equipos Topográficos: encabezado simple en la fila 1, datos desde la fila 2
// Col A=N° B=EQUIPO C=REGISTRO D=MARCA E=MODELO F=SERIE G=COLOR H=ESTADO
// I=UBICACION J=PROX_CALIBRACION K=ULT_CALIBRACION L=OBS M=NUM_IDENT
function parseTopografico(rows) {
  return rows
    .map((r, i) => ({ r, rowIndex: i + 2 }))
    .filter(({ r }) => r[0] && !isNaN(parseInt(r[0])))
    .map(({ r, rowIndex }) => ({
      rowIndex,
      num:       r[0]  || '',
      equipo:    r[1]  || '',
      registro:  r[2]  || '',
      marca:     r[3]  || '',
      modelo:    r[4]  || '',
      motor:     r[5]  || '',
      color:     r[6]  || '',
      estado:    r[7]  || '',
      ubicacion: r[8]  || '',
      proxCal:   r[9]  || '',
      ultCal:    r[10] || '',
      obs:       r[11] || '',
      numIdent:  r[12] || '',
      calibracionDoc: r[13] || '',
    }));
}

// Containers: encabezado simple en la fila 1, datos desde la fila 2
// Col A=N° B=TIPO C=FOTO D=MEDIDAS E=ESTADO F=COLOR G=UBICACION H=FECHA I=EQUIPAMIENTO J=OBS K=CODIGO
// Sheets convierte "003" en el número 3 y le come los ceros. Si el código es
// solo números, se completa a 3 dígitos al leerlo, y al guardarlo se manda
// como texto (con apóstrofe adelante) para que Sheets no lo convierta.
function _contNormalizarCodigo(v) {
  const t = (v == null ? '' : v).toString().trim().toUpperCase();
  return /^\d+$/.test(t) && t.length < 3 ? t.padStart(3, '0') : t;
}
function _contCodigoParaHoja(codigo) {
  const c = _contNormalizarCodigo(codigo);
  return /^\d+$/.test(c) ? "'" + c : c;
}

// Una vez codificado, el código REEMPLAZA al N° viejo en todas las pantallas
// (el N° sigue guardado en la hoja, pero ya no se muestra).
function _contIdent(c) { return c.codigo || ('N° ' + c.num); }
function _contNombre(c) { return `${_contIdent(c)} · ${c.tipo || 'Container'}`; }

function parseContainers(rows) {
  return rows
    .map((r, i) => ({ r, rowIndex: i + 2 }))
    .filter(({ r }) => r[1] && r[1].toString().trim())
    .map(({ r, rowIndex }) => ({
      rowIndex,
      num:          r[0] || '',
      tipo:         r[1] || '',
      foto:         r[2] || '',
      medidas:      r[3] || '',
      estado:       r[4] || '',
      color:        r[5] || '',
      ubicacion:    r[6] || '',
      fecha:        r[7] || '',
      equipamiento: r[8] || '',
      obs:          r[9] || '',
      codigo:       _contNormalizarCodigo(r[10]),
    }));
}

// ── Cargar todos los módulos ──────────────────────────────────
async function loadInventario() {
  // Las 6 hojas se piden todas a la vez (arrancan al mismo tiempo), pero
  // con manejo de error SEPARADO entre "las 5 de inventario" y "eventos de
  // generadores" — si un día la pestaña MANT-GEN no existe con ese nombre
  // exacto (pasó antes, ver el comentario más abajo), que falle sola y no
  // se lleve puesto el resto del inventario que sí cargó bien.
  const pInv = Promise.all([
    fetchSheet(`'${SHEET_GENERADORES}'!A2:O200`),
    fetchSheet(`'${SHEET_MAQ_MENOR}'!A2:K200`),
    fetchSheet(`'${SHEET_HERRAMIENTAS}'!A2:K200`),
    fetchSheet(`'${SHEET_TOPOGRAFICO}'!A2:N200`),
    fetchSheet(`'${SHEET_CONTAINERS}'!A2:K100`),
  ]);
  const pGenEventos = fetchSheet(`'${SHEET_GEN_EVENTOS}'!A2:I1000`);

  const [invResult, geResult] = await Promise.all([
    pInv.then(r => ({ ok: true, r })).catch(e => ({ ok: false, e })),
    pGenEventos.then(r => ({ ok: true, r })).catch(e => ({ ok: false, e })),
  ]);

  if (invResult.ok) {
    const [rowsGen, rowsMM, rowsH, rowsTopo, rowsCont] = invResult.r;
    allGeneradores  = parseGeneradores(rowsGen);
    allMaqMenor     = parseMaqMenor(rowsMM);
    allHerramientas = parseHerramientas(rowsH);
    allTopografico  = parseTopografico(rowsTopo);
    allContainers   = parseContainers(rowsCont);
    console.log('[INV] Cargado:', allGeneradores.length, 'gen,', allMaqMenor.length, 'mm,', allHerramientas.length, 'h,', allTopografico.length, 'topo,', allContainers.length, 'cont');
  } else {
    console.error('[INV] Error cargando inventario:', invResult.e.message);
    toast('Error cargando inventario: ' + invResult.e.message, 'error');
  }

  // Eventos de generadores (hoja MANT-GEN)
  try {
    if (!geResult.ok) throw geResult.e;
    const rowsGE = geResult.r;
    allGenEventos = rowsGE
      .filter(r => r[0] || r[1])
      .map((r, i) => ({
        rowIndex:      i + 2,
        fechaRegistro: r[0] || '',
        codigo:        r[1] || '',
        equipo:        r[2] || '',
        horometro:     r[3] || '',
        tipo:          r[4] || 'Mantención preventiva',
        descripcion:   r[5] || '',
        fechaEvento:   r[6] || r[0] || '',
        foto:          r[7] || '',
        // Col I = módulo del equipo. Vacío = generador (filas históricas). Maq. menor y
        // herramientas guardan aquí 'Maq. Menor' / 'Herramienta' y en B su N° (col A de su hoja).
        modulo:        r[8] || '',
      }))
      .sort((a, b) => {
        const pd = s => { if (!s) return 0; const p = s.split('/'); return p.length===3 ? new Date(+p[2],+p[1]-1,+p[0]).getTime() : new Date(s).getTime()||0; };
        return pd(b.fechaEvento) - pd(a.fechaEvento);
      });
  } catch(e) {
    // Ojo: si esto falla, NO es "normal la primera vez" — appendSheet/fetchSheet
    // no crean pestañas nuevas en Google Sheets. Si la pestaña MANT-GEN no existe
    // con ese nombre exacto, tanto la lectura como el guardado van a fallar (400
    // "Unable to parse range"). Verificar el nombre real de la pestaña en el Sheet.
    console.warn('[INV] No se pudo leer la hoja MANT-GEN — revisar que la pestaña exista con ese nombre exacto');
    allGenEventos = [];
  }
}

// ── Render lista inventario ────────────────────────────────────
function renderInvLista() {
  const datos = _invDatos(invModulo);

  const searchEl = document.getElementById('inv-search');
  const txt = searchEl ? searchEl.value.toLowerCase() : '';

  const filtrados = datos.filter(item => {
    if (!txt) return true;
    return (item.equipo+item.marca+item.modelo+item.ubicacion+item.estado+item.codigo+item.numIdent+'').toLowerCase().includes(txt);
  }).sort((a, b) => {
    const cmp = (a.equipo||'').localeCompare(b.equipo||'', 'es');
    if (cmp !== 0) return cmp;
    return ((a.marca||'') + (a.modelo||'')).localeCompare((b.marca||'') + (b.modelo||''), 'es');
  });

  const html = filtrados.map(item => {
    const cls   = invEstadoColor(item.estado);
    const icon  = invIcono(item.equipo);
    const titulo = [item.marca, item.modelo].filter(Boolean).join(' ') || item.equipo;
    const sub    = [item.equipo, item.codigo || item.motor, item.numIdent ? 'ID ' + item.numIdent : ''].filter(Boolean).join(' · ');
    const key = `${invModulo}:${item.rowIndex}`;
    const checked = _invSeleccion.has(key);
    const onclickAttr = _invModoSeleccion
      ? `invToggleItemSeleccion('${invModulo}',${item.rowIndex})`
      : `invAbrirDetalle('${invModulo}',${item.rowIndex})`;
    // Aviso de calibración vencida/por vencer — solo Equipos Topográficos
    const calBadge = (invModulo === 'topografico' && item.proxCal)
      ? docBadge(diasRestantes(item.proxCal)) : '';
    return `<div class="card ${invEstadoBorder(item.estado)}" onclick="${onclickAttr}">
      ${_invModoSeleccion ? `<div class="card-checkbox ${checked?'checked':''}">${checked?'✓':''}</div>` : ''}
      <div class="card-icon" style="font-size: 23px">${icon}</div>
      <div class="card-body">
        <div class="card-title">${titulo}</div>
        <div class="card-sub">${sub}</div>
      </div>
      <div class="card-right">
        <span class="badge ${cls}">${item.estado||'Sin estado'}</span>
        ${calBadge}
        <span style="font-size: 12.5px;color:#aaa">${item.ubicacion||'—'}</span>
        ${_invModoSeleccion ? '' : ''}
      </div>
    </div>`;
  }).join('') || emptyState('Sin resultados','Prueba con otro filtro o búsqueda');

  const lista   = document.getElementById('inv-lista');
  const listaDt = document.getElementById('inv-dt-lista');
  if (lista)   lista.innerHTML   = html;
  if (listaDt) listaDt.innerHTML = html;

  // Actualizar stats móvil y desktop
  const op  = datos.filter(i => (i.estado||'').toLowerCase().includes('operativ') || (i.estado||'').toLowerCase() === 'nuevo').length;
  const rev = datos.filter(i => (i.estado||'').toLowerCase().includes('revis')).length;
  const mal = datos.filter(i => (i.estado||'').toLowerCase().includes('mal')).length;
  const el = id => document.getElementById(id);
  ['inv-stat-op','inv-dt-stat-op'].forEach(id   => { if (el(id)) animarContador(el(id), op); });
  ['inv-stat-rev','inv-dt-stat-rev'].forEach(id  => { if (el(id)) animarContador(el(id), rev); });
  ['inv-stat-mal','inv-dt-stat-mal'].forEach(id  => { if (el(id)) animarContador(el(id), mal); });
  _actualizarContadorBuscador(['inv-search', 'inv-dt-search'], filtrados.length);
}

// ── Detalle ítem inventario ───────────────────────────────────
function invAbrirDetalle(modulo, rowIndex, soloLectura) {
  const datos = _invDatos(modulo);

  const item = datos.find(i => i.rowIndex === rowIndex);
  if (!item) return;
  invItem = { ...item, _modulo: modulo };

  const cls   = invEstadoColor(item.estado);
  const icon  = invIcono(item.equipo);

  // Campos específicos por módulo
  let extraFields = '';
  if (modulo === 'generadores') {
    extraFields = `
      ${item.codigo    ? `<div class="field-row"><span class="fl">Código</span><span class="fv">${item.codigo}</span></div>` : ''}
      ${item.potencia  ? `<div class="field-row"><span class="fl">Potencia</span><span class="fv">${item.potencia}</span></div>` : ''}
      ${item.anio      ? `<div class="field-row"><span class="fl">Año</span><span class="fv">${item.anio}</span></div>` : ''}
      ${item.horometro ? `<div class="field-row"><span class="fl">Horómetro</span><span class="fv">${item.horometro}</span></div>` : ''}
      ${item.proxMant  ? `<div class="field-row"><span class="fl">Próx. mantención</span><span class="fv">${item.proxMant}</span></div>` : ''}
      ${item.ultMant   ? `<div class="field-row"><span class="fl">Última mantención</span><span class="fv">${item.ultMant}</span></div>` : ''}
    `;
  } else if (modulo === 'maqmenor') {
    extraFields = `
      ${item.numIdent ? `<div class="field-row"><span class="fl">N° de identificación</span><span class="fv">${item.numIdent}</span></div>` : ''}
      ${item.motor ? `<div class="field-row"><span class="fl">Motor</span><span class="fv">${item.motor}</span></div>` : ''}
    `;
  } else if (modulo === 'topografico') {
    const calBadge = item.proxCal ? docBadge(diasRestantes(item.proxCal)) : '';
    extraFields = `
      ${item.numIdent ? `<div class="field-row"><span class="fl">N° de identificación</span><span class="fv">${item.numIdent}</span></div>` : ''}
      ${item.motor    ? `<div class="field-row"><span class="fl">N° de serie</span><span class="fv">${item.motor}</span></div>` : ''}
      ${item.proxCal  ? `<div class="field-row"><span class="fl">Próx. calibración</span><span class="fv">${item.proxCal} ${calBadge}</span></div>` : ''}
      ${item.ultCal   ? `<div class="field-row"><span class="fl">Última calibración</span><span class="fv">${item.ultCal}</span></div>` : ''}
      ${item.calibracionDoc ? `<button class="ficha-link-btn" onclick="invVerDocCalibracion()"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M7 11V6a4 4 0 0 1 8 0v9a3 3 0 1 1-6 0V8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg> Ver certificado de calibración</button>` : ''}
    `;
  } else {
    extraFields = `
      ${item.numIdent ? `<div class="field-row"><span class="fl">N° de identificación</span><span class="fv">${item.numIdent}</span></div>` : ''}
      ${item.motor    ? `<div class="field-row"><span class="fl">Motor / Potencia</span><span class="fv">${item.motor}</span></div>` : ''}
    `;
  }

  // Sección de eventos: generadores, maquinaria menor y herramientas
  let secEventos = '';
  if (modulo === 'generadores' || modulo === 'maqmenor' || modulo === 'herramientas') {
    const evs = _evtDeItem(item, modulo).slice(0, 10);
    secEventos = `
      <div class="ficha-section">
        <div class="ficha-sec-title">Historial de eventos</div>
        ${evs.length === 0
          ? emptyState('Sin eventos registrados','Aún no hay historial para este equipo')
          : evs.map(ev => {
              const meta = tipoEventoMeta(ev.tipo);
              return `<div class="evento-card-mini">
                <div class="evento-tipo-icon ${meta.color}">${meta.icon}</div>
                <div class="mant-body">
                  <div class="mant-title">${ev.tipo}</div>
                  <div class="mant-meta">${ev.fechaEvento}${ev.horometro?' · '+ev.horometro+' h':''}</div>
                  ${ev.descripcion?`<div class="evento-desc">${ev.descripcion}</div>`:''}
                </div>
              </div>`;
            }).join('')
        }
        <button class="action-btn" onclick="invAbrirEventoGen()">+ Registrar evento</button>
      </div>`;
  }

  const imgSrc = item.imagen || item.foto || item.registro || '';

  document.getElementById('inv-detalle-body').innerHTML = `
    <div class="ficha-hero">
      <div class="ficha-hero-icon" style="font-size:36px">${icon}</div>
      <div class="ficha-hero-info">
        <div class="ficha-hero-type">${item.equipo}</div>
        <div class="ficha-hero-name">${[item.marca,item.modelo].filter(Boolean).join(' ') || '—'}</div>
        ${item.num ? `<div class="ficha-hero-plate">N° ${item.num}</div>` : ''}
        <span class="badge ${cls}" style="margin-top:6px;display:inline-block">${item.estado||'Sin estado'}</span>
      </div>
    </div>

    <div class="ficha-section">
      <div class="ficha-sec-title">Información</div>
      <div class="field-row"><span class="fl">Ubicación</span><span class="fv">${item.ubicacion||'—'}</span></div>
      ${item.color ? `<div class="field-row"><span class="fl">Color</span><span class="fv">${item.color}</span></div>` : ''}
      ${extraFields}
      ${item.obs ? `<div class="ficha-obs"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M12 3 3 19h18Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.3" r="0.9" fill="currentColor"/></svg> ${item.obs}</div>` : ''}
    </div>

    ${imgSrc ? `
    <div class="ficha-section">
      <div class="ficha-sec-title">Foto de referencia</div>
      <div style="padding:4px 0"
           onclick="invAbrirFotoModal('${imgSrc.replace(/'/g,"\\'")}')">
        <div id="inv-foto-thumb-${rowIndex}" style="background:#1e293b;border-radius:10px;overflow:hidden;cursor:pointer;position:relative">
          <div style="min-height:60px;display:flex;align-items:center;justify-content:center">
            <span style="color:#64748b;font-size: 14.5px;padding:12px">⏳ Cargando foto...</span>
          </div>
        </div>
      </div>
    </div>` : ''}

    ${secEventos}

    ${docsEqSeccion({ modulo: 'inventario', ident: _fiIdent(item), desc: [item.equipo, item.marca, item.modelo].filter(Boolean).join(' '), raiz: DRIVE_INV_FOLDER })}

    ${_renderHistorialMovimientos(item.codigo || item.numIdent || String(item.num || item.rowIndex), modulo === 'generadores' ? 'Generador' : modulo === 'maqmenor' ? 'Maq. Menor' : modulo === 'topografico' ? 'Equipo Topográfico' : 'Herramienta')}

    <button class="action-btn" onclick="invAbrirEditar()" style="margin-top:8px${soloLectura ? ';display:none' : ''}"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M4 20l1-4 11-11 3 3-11 11Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 7l3 3" stroke="currentColor" stroke-width="1.7"/></svg> Editar información</button>
    <a class="ficha-link-btn" onclick="invAbrirCarpetaDrive()" style="cursor:pointer;margin-top:6px;display:flex;align-items:center;gap:8px;background:#e8f4fd;color:#1a73e8;border:1px solid #c5e0f5;padding:10px 14px;border-radius:10px;font-size: 15.5px;font-weight:500;text-decoration:none">
      <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Ver fotos en Drive
    </a>
    <button class="action-btn" onclick="invFichaTecnica()" style="margin-top:8px;width:100%${soloLectura ? ';display:none' : ''}">Ficha técnica (Google Doc)</button>
  `;

  openPanel('panel-inv-detalle');
  docsEqCargar();

  // Cargar miniatura si hay imagen
  if (imgSrc) {
    invCargarMiniatura(imgSrc, `inv-foto-thumb-${rowIndex}`);
  }
}

// ── Miniatura: busca el archivo en Drive y carga la imagen ─────
async function invCargarMiniatura(fileName, thumbId) {
  const el = document.getElementById(thumbId);
  if (!el || !fileName) return;

  // Si es URL directa (http/https), mostrar sin buscar en Drive
  if (fileName.startsWith('http')) {
    const mPath  = fileName.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const mQuery = fileName.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const fileId = (mPath && mPath[1]) || (mQuery && mQuery[1]);
    // uc?export=view devuelve el archivo crudo (bytes de imagen) — sin ningún overlay de Drive
    const imgUrl = fileId
      ? `https://drive.google.com/uc?export=view&id=${fileId}`
      : fileName;
    // Si uc?export=view falla (ej: archivo no público), intentar lh3
    const fallbackUrl = fileId ? `https://lh3.googleusercontent.com/d/${fileId}` : fileName;
    el.innerHTML = `<img src="${imgUrl}" alt="Foto"
      style="width:100%;height:220px;object-fit:cover;object-position:center top;display:block;pointer-events:none;-webkit-user-drag:none"
      draggable="false"
      onerror="if(this.src!=='${fallbackUrl}'){this.src='${fallbackUrl}'}">
      <div style="position:absolute;bottom:6px;right:8px;background:rgba(0,0,0,.5);border-radius:6px;padding:3px 7px;font-size: 12.5px;color:#fff;pointer-events:none"><svg viewBox="0 0 24 24" fill="none" class="inline-ic" style="width:12px;height:12px"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="2"/><path d="M19.5 19.5l-4.3-4.3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> Ver</div>`;
    el._driveImgUrl = imgUrl;
    el._driveFileId = fileId;
    return;
  }

  try {
    const q = `title = '${_qEsc(fileName)}' and trashed = false`;
    const data = await driveSearch('inventario', q, { orderBy: 'createdTime desc', pageSize: 1 });
    if (data.files && data.files[0]) _fotoIdPorNombre[fileName] = data.files[0];
    if (!data.files || data.files.length === 0) {
      el.innerHTML = `<span style="color:#64748b;font-size: 13.5px;padding:12px"><svg viewBox="0 0 24 24" fill="none" class="inline-ic" style="width:13px;height:13px"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" stroke="currentColor" stroke-width="1.7"/></svg> ${fileName}</span>`;
      return;
    }
        const file = data.files[0];
    // uc?export=view = bytes crudos del archivo, sin overlay de Drive posible
    const imgUrl = `https://drive.google.com/uc?export=view&id=${file.id}`;
    const fallbackUrl = file.thumbnailLink
      ? file.thumbnailLink.replace(/=s\d+$/, '=s800')
      : `https://lh3.googleusercontent.com/d/${file.id}`;
    el.style.position = 'relative';
    el.innerHTML = `<img src="${imgUrl}" alt="Foto referencia"
      style="width:100%;height:220px;object-fit:cover;object-position:center top;display:block;cursor:pointer"
      onclick="invAbrirFotoModal('${fileName}')"
      onerror="if(this.src!=='${fallbackUrl}'){this.src='${fallbackUrl}';return};this.parentElement.innerHTML='<span style=color:#64748b;font-size: 13.5px;padding:12px>Sin imagen</span>'">
      <div style="position:absolute;bottom:6px;right:8px;background:rgba(0,0,0,.5);border-radius:6px;padding:3px 7px;font-size: 12.5px;color:#fff"><svg viewBox="0 0 24 24" fill="none" class="inline-ic" style="width:12px;height:12px"><circle cx="10.5" cy="10.5" r="6.5" stroke="currentColor" stroke-width="2"/><path d="M19.5 19.5l-4.3-4.3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg> Ver</div>`;
    el._driveFileId = file.id;
  } catch(e) {
    console.warn('[FOTO THUMB]', e.message);
    el.innerHTML = `<span style="color:#64748b;font-size: 13.5px;padding:12px"><svg viewBox="0 0 24 24" fill="none" class="inline-ic" style="width:13px;height:13px"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" stroke="currentColor" stroke-width="1.7"/></svg> ${fileName}</span>`;
  }
}

// Archivo de Drive que ya resolvió la miniatura para cada nombre de foto: el
// visor grande usa EXACTAMENTE ese mismo archivo. Antes cada uno buscaba por
// nombre por su lado y, si había dos archivos con el mismo nombre, la
// miniatura mostraba uno y al apretar "Ver" se abría otra foto distinta.
const _fotoIdPorNombre = {};

// Modal simple para URLs directas
function invAbrirFotoModalUrl(imgUrl) {
  let modal = document.getElementById('foto-modal-overlay');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'foto-modal-overlay';
    modal.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
    modal.innerHTML = `
      <button onclick="invCerrarFotoModal()" style="position:absolute;top:16px;right:16px;background:rgba(255,255,255,.15);border:none;border-radius:50%;width:40px;height:40px;font-size: 23px;color:#fff;cursor:pointer">✕</button>
      <img id="foto-modal-img" src="" alt="Foto" style="max-width:100%;max-height:88vh;object-fit:contain;border-radius:12px">
    `;
    modal.addEventListener('click', e => { if (e.target === modal) invCerrarFotoModal(); });
    document.body.appendChild(modal);
  }
  modal.style.display = 'flex';
  const img = document.getElementById('foto-modal-img');
  if (img) img.src = imgUrl;
}


// ── Modal foto pantalla completa ───────────────────────────────
// Token de la invocación más reciente de invAbrirFotoModal — cada llamada
// se queda con "su" número; si la búsqueda en Drive de una llamada VIEJA
// responde después de que ya se abrió una foto distinta más nueva, esa
// respuesta tardía se descarta en vez de pisar lo que ya se está mostrando.
// Sin esto: cerrar una foto y abrir otra rápido podía terminar mostrando
// la foto anterior si su búsqueda tardaba más que la de la nueva.
let _fotoModalToken = 0;

async function invAbrirFotoModal(fileName) {
  // Si recibe URL directa, delegar a invAbrirFotoModalUrl
  if (fileName && fileName.startsWith('http')) {
    const mPath  = fileName.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    const mQuery = fileName.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    const fileId = (mPath && mPath[1]) || (mQuery && mQuery[1]);
    const url = fileId
      ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`
      : fileName;
    invAbrirFotoModalUrl(url);
    return;
  }

  const miToken = ++_fotoModalToken;

  // Crear modal si no existe
  let modal = document.getElementById('foto-modal-overlay');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'foto-modal-overlay';
    modal.style.cssText = `
      position:fixed;inset:0;z-index:9999;
      background:rgba(0,0,0,.92);
      display:flex;flex-direction:column;align-items:center;justify-content:center;
      padding:16px;box-sizing:border-box;
    `;
    modal.innerHTML = `
      <button id="foto-modal-close" onclick="invCerrarFotoModal()" style="
        position:absolute;top:16px;right:16px;
        background:rgba(255,255,255,.15);border:none;border-radius:50%;
        width:40px;height:40px;font-size: 23px;color:#fff;cursor:pointer;
        display:flex;align-items:center;justify-content:center;line-height:1
      ">✕</button>
      <div id="foto-modal-spinner" style="display:flex;flex-direction:column;align-items:center;gap:12px">
        <div style="width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.2);border-top-color:#fff;animation:loginSpin 0.7s linear infinite"></div>
        <span id="foto-modal-spinner-txt" style="color:#94a3b8;font-size: 14.5px">Cargando imagen...</span>
      </div>
      <img id="foto-modal-img" src="" alt="Foto"
        style="max-width:100%;max-height:88vh;object-fit:contain;border-radius:12px;display:none">
      <div id="foto-modal-name" style="color:#94a3b8;font-size: 12.5px;margin-top:10px;text-align:center;word-break:break-all"></div>
    `;
    modal.addEventListener('click', function(e) {
      if (e.target === modal) invCerrarFotoModal();
    });
    document.body.appendChild(modal);
  }

  // Mostrar modal con spinner
  modal.style.display = 'flex';
  const spinnerEl = document.getElementById('foto-modal-spinner');
  const spinnerTxt = document.getElementById('foto-modal-spinner-txt');
  spinnerEl.style.display = 'flex';
  spinnerTxt.textContent = 'Cargando imagen...';
  const imgEl = document.getElementById('foto-modal-img');
  imgEl.style.display = 'none';
  imgEl.src = '';
  document.getElementById('foto-modal-name').textContent = fileName;
  document.body.style.overflow = 'hidden';

  try {
    const q = `title = '${_qEsc(fileName)}' and trashed = false`;
    let data;
    try {
      data = _fotoIdPorNombre[fileName]
        ? { files: [_fotoIdPorNombre[fileName]] }
        : await driveSearch('inventario', q, { orderBy: 'createdTime desc', pageSize: 1 });
    } catch (permErr) {
      if (miToken !== _fotoModalToken) return;
      spinnerTxt.textContent = '⚠️ ' + permErr.message;
      return;
    }
    if (miToken !== _fotoModalToken) return; // se abrió otra foto mientras esperábamos esta respuesta
    if (data.files && data.files.length > 0) {
      const f = data.files[0];
      // Varias formas posibles de traer la imagen — se prueban en orden.
      // Antes se probaba solo la primera y, si fallaba (algo bastante común
      // la primera vez que Drive genera esa miniatura grande), se mostraba
      // el mensaje de error aunque la imagen SÍ terminara cargando después
      // con un reintento del navegador — confundía. Ahora se van probando
      // las siguientes automáticamente y el error solo se muestra si todas
      // fallan de verdad.
      const intentos = [
        f.thumbnailLink ? f.thumbnailLink.replace('=s220', '=s1600') : null,
        `https://drive.google.com/thumbnail?id=${f.id}&sz=w1600`,
        `https://drive.google.com/uc?export=view&id=${f.id}`,
        `https://lh3.googleusercontent.com/d/${f.id}`,
      ].filter(Boolean);
      let intentoActual = 0;
      imgEl.onload = () => {
        if (miToken !== _fotoModalToken) return;
        spinnerEl.style.display = 'none';
        imgEl.style.display = 'block';
      };
      imgEl.onerror = () => {
        if (miToken !== _fotoModalToken) return;
        intentoActual++;
        if (intentoActual < intentos.length) {
          imgEl.src = intentos[intentoActual];
        } else {
          spinnerTxt.textContent = '⚠️ No se pudo cargar la imagen';
        }
      };
      imgEl.src = intentos[0];
    } else {
      spinnerTxt.textContent = '⚠️ Archivo no encontrado en Drive';
    }
  } catch(e) {
    if (miToken !== _fotoModalToken) return;
    spinnerTxt.textContent = '⚠️ Error: ' + e.message;
  }
}

function invCerrarFotoModal() {
  const modal = document.getElementById('foto-modal-overlay');
  if (modal) modal.style.display = 'none';
  document.body.style.overflow = '';
}

// Abre la carpeta Drive del ítem actual (HOJA/CODIGO/)
// Nombre de la carpeta de Drive de un ítem: código/N° de identificación +
// una descripción legible entre paréntesis, para poder reconocer de qué
// equipo se trata sin tener que abrir la app (ej: "DM-001 (DEMOLEDOR 5
// KILOS)" en vez de solo "DM-001"). Para Generadores, como el "equipo"
// siempre dice literalmente "GENERADOR" (no distingue uno de otro), se usa
// marca+modelo en su lugar cuando están cargados.
function _nombreCarpetaInv(item) {
  const codigo = item.codigo || item.numIdent || item.num || item.rowIndex || '';
  const esGenerico = !item.equipo || item.equipo.toUpperCase() === 'GENERADOR';
  const desc = esGenerico
    ? ([item.marca, item.modelo].filter(Boolean).join(' ') || item.equipo || '')
    : item.equipo;
  return desc ? `${codigo} (${desc})` : String(codigo);
}

// Busca/crea la carpeta de un ítem de inventario con el nombre "código
// (descripción)". Si ya existe una carpeta VIEJA (de antes de este cambio,
// nombrada solo con el código) la renombra en vez de crear una nueva al
// lado — así no quedan las fotos viejas separadas de las nuevas.
async function _findOrCreateFolderInv(item, parentId) {
  const nombreNuevo = _nombreCarpetaInv(item);
  const codigo = item.codigo || item.numIdent || item.num || item.rowIndex || '';
  // Busca por "codigo" (código real, N° de identificación, o N° normal —
  // el que corresponda) Y también por el N° normal aparte, por si la
  // carpeta quedó nombrada con ese en vez del que se está usando ahora.
  const terminos = [codigo, item.num].filter(Boolean).map(t => String(t));
  const condiciones = [...new Set(terminos)].map(t => `title contains '${_qEsc(t)}'`).join(' or ');

  if (!condiciones) {
    // Sin código, N° de identificación NI N° normal (caso raro, pero
    // posible con un dato incompleto) — no hay nada por lo que buscar
    // una carpeta previa; se crea directo con el nombre nuevo en vez de
    // armar una búsqueda con "()" vacío, que Drive rechaza con un error.
    return findOrCreateFolder('inventario', nombreNuevo, parentId);
  }

  const q = `'${parentId}' in parents and (${condiciones}) and mimeType='application/vnd.google-apps.folder' and trashed=false`;
  const data = await driveSearch('inventario', q);
  const encontrada = data.files && data.files.find(f => f.name === nombreNuevo);
  if (encontrada) return encontrada.id; // ya está con el nombre nuevo, nada que hacer
  const vieja = data.files && data.files[0];
  if (vieja) {
    // Existe pero con otro nombre (formato viejo, o quedó con una
    // descripción desactualizada) — se renombra en vez de duplicar.
    await driveRename('inventario', vieja.id, nombreNuevo);
    return vieja.id;
  }
  // No existe ninguna todavía → crear directo con el nombre nuevo
  return findOrCreateFolder('inventario', nombreNuevo, parentId);
}

async function invAbrirCarpetaDrive() {
  if (!invItem) return;
  toast('Buscando carpeta en Drive...', 'loading');
  try {
    const codigo = invItem.codigo || invItem.numIdent || invItem.num || '';
    const sheetName = invItem._modulo === 'generadores' ? SHEET_GENERADORES
                    : invItem._modulo === 'maqmenor'    ? SHEET_MAQ_MENOR
                    : invItem._modulo === 'topografico'  ? SHEET_TOPOGRAFICO
                    : SHEET_HERRAMIENTAS;

    // Buscar carpeta de la hoja dentro de DRIVE_INV_FOLDER
    const q1 = `'${DRIVE_INV_FOLDER}' in parents and title = '${_qEsc(sheetName)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const d1 = await driveSearch('inventario', q1);
    if (!d1.files || !d1.files.length) {
      // Carpeta de hoja no existe aún → abrir carpeta raíz de inventario
      window.open(`https://drive.google.com/drive/folders/${DRIVE_INV_FOLDER}`, '_blank');
      toast('Carpeta abierta ✓');
      return;
    }
    const sheetFolderId = d1.files[0].id;

    // Buscar subcarpeta del código dentro de la carpeta de la hoja — por
    // "contiene" en vez de nombre exacto, así encuentra tanto las carpetas
    // viejas (nombradas solo "DM-001") como las nuevas, que ahora llevan
    // también la descripción del equipo (ej: "DM-001 (DEMOLEDOR 5 KILOS)").
    const q2 = `'${sheetFolderId}' in parents and title contains '${_qEsc(codigo)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const d2 = await driveSearch('inventario', q2);
    if (d2.files && d2.files.length) {
      window.open(`https://drive.google.com/drive/folders/${d2.files[0].id}`, '_blank');
    } else {
      // Subcarpeta no existe aún → abrir carpeta de la hoja
      window.open(`https://drive.google.com/drive/folders/${sheetFolderId}`, '_blank');
    }
    toast('Carpeta abierta ✓');
  } catch(e) {
    toast('Error abriendo Drive: ' + e.message, 'error');
  }
}

// ── Panel editar ítem inventario ──────────────────────────────
function invAbrirEditar() {
  if (!invItem) return;
  const item = invItem;
  const modulo = item._modulo;

  document.getElementById('inv-edit-row').value    = item.rowIndex;
  document.getElementById('inv-edit-modulo').value = modulo;

  // Estado: select con opciones comunes
  const sel = document.getElementById('inv-edit-estado');
  sel.value = item.estado;
  if (!sel.value) {
    const opt = document.createElement('option');
    opt.value = item.estado; opt.textContent = item.estado;
    sel.appendChild(opt); sel.value = item.estado;
  }

  document.getElementById('inv-edit-ubicacion').value = item.ubicacion || '';
  _precargarColor('inv-edit-color', item.color || '');
  document.getElementById('inv-edit-obs').value        = item.obs || '';

  // N° de identificación: aplica a Herramientas, Maq. Menor y Topográfico
  const numidentSec = document.getElementById('inv-edit-numident-sec');
  const numidentRow = document.getElementById('inv-edit-numident-row');
  if (modulo === 'herramientas' || modulo === 'maqmenor' || modulo === 'topografico') {
    if (numidentSec) numidentSec.style.display = '';
    if (numidentRow) numidentRow.style.display = '';
    document.getElementById('inv-edit-numident').value = item.numIdent || '';
  } else {
    if (numidentSec) numidentSec.style.display = 'none';
    if (numidentRow) numidentRow.style.display = 'none';
  }

  // Calibración: solo Equipos Topográficos
  const calSec = document.getElementById('inv-edit-calibracion-sec');
  const calRow = document.getElementById('inv-edit-calibracion-row');
  const calDocCard = document.getElementById('inv-edit-calibdoc-card');
  if (modulo === 'topografico') {
    if (calSec) calSec.style.display = '';
    if (calRow) calRow.style.display = '';
    if (calDocCard) calDocCard.style.display = '';
    document.getElementById('inv-edit-proxcal').value = _invFechaAInput(item.proxCal || '');
    document.getElementById('inv-edit-ultcal').value  = _invFechaAInput(item.ultCal  || '');
    _invCalibDoc = null;
    _invCalibDocQuitar = false;
    const actual = document.getElementById('inv-edit-calibdoc-actual');
    if (actual) actual.style.display = item.calibracionDoc ? 'block' : 'none';
    const label = document.getElementById('calibdoc-file-label');
    if (label) {
      label.classList.remove('selected');
      const span = label.querySelector('span');
      if (span) span.textContent = 'Subir certificado';
    }
  } else {
    if (calSec) calSec.style.display = 'none';
    if (calRow) calRow.style.display = 'none';
    if (calDocCard) calDocCard.style.display = 'none';
  }

  // Limpiar foto nueva pendiente
  _invFotoRef = null;
  _invFotoQuitar = false;
  const prevNew = document.getElementById('inv-edit-foto-preview');
  const prevImg = document.getElementById('inv-edit-foto-preview-img');
  if (prevNew) { prevNew.style.display = 'none'; }
  if (prevImg) prevImg.src = '';

  // Mostrar foto actual si existe
  const fotoActual = item.foto || '';
  const actWrap = document.getElementById('inv-edit-foto-actual');
  const actImg  = document.getElementById('inv-edit-foto-actual-img');
  const actInfo = document.getElementById('inv-edit-foto-actual-info');
  const remBtn  = document.getElementById('inv-edit-foto-remove');
  if (fotoActual && actWrap && actImg) {
    // Construir URL thumbnail si es un file ID de Drive o nombre de archivo
    const fotoUrl = fotoActual.startsWith('http')
      ? fotoActual
      : `https://drive.google.com/thumbnail?id=${fotoActual}&sz=w400`;
    actImg.src = fotoUrl;
    actImg.onerror = () => { actWrap.style.display = 'none'; };
    actWrap.style.display = 'block';
    if (actInfo) actInfo.textContent = 'Foto actual guardada';
    if (remBtn) remBtn.style.display = 'block';
  } else {
    if (actWrap) actWrap.style.display = 'none';
    if (remBtn) remBtn.style.display = 'none';
  }

  openPanel('panel-inv-edit');
}

// Foto de referencia para edición inventario
let _invFotoRef = null;
let _invFotoQuitar = false;
// Certificado de calibración (solo Equipos Topográficos)
let _invCalibDoc = null;
let _invCalibDocQuitar = false;

function onCalibDocFileSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  const label = document.getElementById('calibdoc-file-label');
  const span = label ? label.querySelector('span') : null;
  _comprimirImagen(file).then(c => {
    _invCalibDoc = { b64: c.b64, name: c.name, mimeType: c.mimeType };
    _invCalibDocQuitar = false;
    if (span) span.textContent = c.name;
    if (label) label.classList.add('selected');
    // Un documento nuevo reemplaza al actual — se oculta el link "ver
    // documento actual" mientras haya uno nuevo elegido, para no
    // confundir cuál es el que se va a guardar.
    const actual = document.getElementById('inv-edit-calibdoc-actual');
    if (actual) actual.style.display = 'none';
  }).catch(e => { console.error('[CALIB DOC] No se pudo procesar:', e.message); toast('No se pudo procesar el archivo', 'error'); });
  input.value = '';
}

function invQuitarDocCalibracion() {
  _invCalibDocQuitar = true;
  _invCalibDoc = null;
  const actual = document.getElementById('inv-edit-calibdoc-actual');
  if (actual) actual.style.display = 'none';
  toast('El certificado se quitará al guardar');
}

// Busca y abre el certificado de calibración actual de este ítem — vive
// en la misma carpeta de Drive que su foto de referencia.
async function invVerDocCalibracion() {
  if (!invItem || !invItem.calibracionDoc) return;
  toast('Buscando documento...', 'loading');
  try {
    await ensureToken();
    const sheetFolder = await findOrCreateFolder('inventario', SHEET_TOPOGRAFICO, DRIVE_INV_FOLDER);
    const folderId = await _findOrCreateFolderInv(invItem, sheetFolder);
    const q = `title = '${_qEsc(invItem.calibracionDoc)}' and '${folderId}' in parents and trashed=false`;
    const data = await driveSearch('inventario', q, { pageSize: 1 });
    if (data.files && data.files.length > 0) {
      window.open(`https://drive.google.com/file/d/${data.files[0].id}/view`, '_blank');
      toast('Documento abierto ✓');
    } else {
      toast('No se encontró el documento (¿se movió o se borró en Drive?)', 'error');
    }
  } catch (e) {
    toast('Error: ' + e.message, 'error');
  }
}

function quitarInvFoto() {
  _invFotoQuitar = true;
  _invFotoRef = null;
  const actWrap = document.getElementById('inv-edit-foto-actual');
  const remBtn  = document.getElementById('inv-edit-foto-remove');
  if (actWrap) actWrap.style.display = 'none';
  if (remBtn) remBtn.style.display = 'none';
  const prevNew = document.getElementById('inv-edit-foto-preview');
  if (prevNew) prevNew.style.display = 'none';
  toast('Foto se eliminará al guardar');
}

function onInvFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _invFotoRef = { b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl };
    _invFotoQuitar = false;
    const prevWrap = document.getElementById('inv-edit-foto-preview');
    const prevImg  = document.getElementById('inv-edit-foto-preview-img');
    if (prevImg) prevImg.src = c.previewUrl;
    if (prevWrap) prevWrap.style.display = 'block';
    // Ocultar foto actual mientras hay nueva seleccionada
    const actWrap = document.getElementById('inv-edit-foto-actual');
    if (actWrap) actWrap.style.display = 'none';
  }).catch(e => { console.error('[INV FOTO] No se pudo procesar:', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

// Convierte dd/mm/aaaa (como está guardado en el Sheet) a aaaa-mm-dd
// (formato de <input type=date>) y viceversa — usado por Equipos
// Topográficos para las fechas de calibración.
function _invFechaAInput(s) {
  if (!s) return '';
  const p = s.split('/');
  if (p.length === 3) return `${p[2]}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}`;
  return '';
}
function _invFechaDeInput(s) {
  if (!s) return '';
  const p = s.split('-');
  if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}`;
  return '';
}

async function invGuardar() {
  const row    = parseInt(document.getElementById('inv-edit-row').value);
  const modulo = document.getElementById('inv-edit-modulo').value;
  const estado = document.getElementById('inv-edit-estado').value;
  const ubic   = document.getElementById('inv-edit-ubicacion').value;
  const color  = _valorColor('inv-edit-color');
  const obs    = document.getElementById('inv-edit-obs').value;

  if (!row) return;

  // N° de identificación: valor anterior (el que ya está usando la carpeta
  // de Drive de este ítem) vs. el nuevo que se acaba de escribir en el
  // formulario. Si cambia, más abajo renombramos la carpeta sola para que
  // no quede una carpeta vieja huérfana y otra nueva con el mismo ítem.
  const numIdentAntes = invItem ? (invItem.numIdent || '') : '';
  const numIdentNuevo = (modulo === 'herramientas' || modulo === 'maqmenor' || modulo === 'topografico')
    ? document.getElementById('inv-edit-numident').value.trim() : '';
  const proxCalNuevo = modulo === 'topografico' ? _invFechaDeInput(document.getElementById('inv-edit-proxcal').value) : '';
  const ultCalNuevo  = modulo === 'topografico' ? _invFechaDeInput(document.getElementById('inv-edit-ultcal').value)  : '';

  // El N° de identificación no puede repetirse en NINGUNA categoría del
  // inventario (ver _codigoDisponible) — se excluye el valor que este mismo
  // ítem ya tenía antes, para no bloquear guardar sin haber cambiado nada.
  if (numIdentNuevo && !_codigoDisponible(numIdentNuevo, numIdentAntes)) {
    toast(`El código "${numIdentNuevo}" ya está en uso por otro ítem — usa uno distinto`, 'error');
    return;
  }

  const btn = document.querySelector('#panel-inv-edit .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    // Mapeo de columnas por módulo
    // Generadores:  I=estado(9) J=ubicacion(10) G=color(7) N=obs(14) O=imagen(15)
    // Maq. Menor:   H=estado(8) I=ubicacion(9)  G=color(7) J=obs(10) C=foto(3)
    // Herramientas: H=estado(8) I=ubicacion(9)  G=color(7) J=obs(10) C=registro(3)
    // Topográfico:  H=estado(8) I=ubicacion(9)  G=color(7) L=obs(12) C=registro(3) J=prox_cal K=ult_cal
    let colEstado, colUbic, colColor, colObs, colFoto, sheetName;

    if (modulo === 'generadores') {
      colEstado = 'I'; colUbic = 'J'; colColor = 'G'; colObs = 'N'; colFoto = 'O';
      sheetName = SHEET_GENERADORES;
    } else if (modulo === 'maqmenor') {
      colEstado = 'H'; colUbic = 'I'; colColor = 'G'; colObs = 'J'; colFoto = 'C';
      sheetName = SHEET_MAQ_MENOR;
    } else if (modulo === 'topografico') {
      colEstado = 'H'; colUbic = 'I'; colColor = 'G'; colObs = 'L'; colFoto = 'C';
      sheetName = SHEET_TOPOGRAFICO;
    } else {
      colEstado = 'H'; colUbic = 'I'; colColor = 'G'; colObs = 'J'; colFoto = 'C';
      sheetName = SHEET_HERRAMIENTAS;
    }

    toast('Guardando...', 'loading');
    await Promise.all([
      writeSheet(`'${sheetName}'!${colEstado}${row}`, [[estado]]),
      writeSheet(`'${sheetName}'!${colUbic}${row}`,   [[ubic]]),
      writeSheet(`'${sheetName}'!${colColor}${row}`,  [[color]]),
      writeSheet(`'${sheetName}'!${colObs}${row}`,    [[obs]]),
      ...(modulo === 'herramientas' || modulo === 'maqmenor' || modulo === 'topografico'
        ? [writeSheet(`'${sheetName}'!${modulo === 'herramientas' ? 'K' : modulo === 'topografico' ? 'M' : 'K'}${row}`, [[numIdentNuevo]])]
        : []),
      ...(modulo === 'topografico'
        ? [writeSheet(`'${sheetName}'!J${row}:K${row}`, [[proxCalNuevo, ultCalNuevo]])]
        : []),
    ]);

    // Si cambió el N° de identificación, renombrar sola la carpeta de Drive
    // de este ítem (la que estaba usando el N° anterior) al valor nuevo —
    // así nunca queda una carpeta vieja huérfana + una carpeta nueva para
    // el mismo ítem. Solo aplica si el ítem no tiene "codigo" propio
    // (Generadores ya tiene su código real, no usa N° de identificación
    // para la carpeta) y si de verdad cambió algo.
    if (!invItem.codigo && numIdentNuevo && numIdentNuevo !== numIdentAntes) {
      try {
        const nombreCarpetaVieja = numIdentAntes || String(invItem.num || row);
        const nombreCarpetaNueva = _nombreCarpetaInv({ ...invItem, numIdent: numIdentNuevo });
        const sheetFolder = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);
        // "contains" en vez de nombre exacto: encuentra la carpeta vieja
        // tanto si estaba nombrada solo con el N° anterior como si ya
        // tenía una descripción entre paréntesis de antes.
        const qFolder = `'${sheetFolder}' in parents and title contains '${_qEsc(nombreCarpetaVieja)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
        const dFolder = await driveSearch('inventario', qFolder);
        if (dFolder.files && dFolder.files.length) {
          await driveRename('inventario', dFolder.files[0].id, nombreCarpetaNueva);
        }
        // Si no había carpeta vieja (nunca subió foto), no hay nada que
        // renombrar — la próxima foto que suba ya va a crear la carpeta
        // directo con el nombre nuevo (código + descripción).
      } catch(fe) {
        console.warn('[INV CARPETA] No se pudo renombrar la carpeta:', fe.message);
      }
    }

    // Quitar foto si se marcó
    let fotoNombreFinal = undefined; // undefined = sin cambios; '' = se quitó; string = subida nueva
    if (_invFotoQuitar) {
      await writeSheet(`'${sheetName}'!${colFoto}${row}`, [['']] );
      _invFotoQuitar = false;
      fotoNombreFinal = '';
    }

    // Subir foto de referencia si hay una nueva
    if (_invFotoRef) {
      if (btn) btn.textContent = 'Subiendo foto...';
      toast('Subiendo foto de referencia...', 'loading');
      try {
        // Estructura: DRIVE_INV_FOLDER / [HOJA] / [CODIGO (descripción)] /
        const itemParaCarpeta = { ...invItem, numIdent: numIdentNuevo };
        const codigo = invItem.codigo || numIdentNuevo || invItem.num || row;
        let folderId = DRIVE_INV_FOLDER;
        try {
          const sheetFolder = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);
          folderId = await _findOrCreateFolderInv(itemParaCarpeta, sheetFolder);
        } catch(fe) { console.warn('[INV FOTO] Carpeta fallback:', fe.message); }

        const ext      = _invFotoRef.name.split('.').pop() || 'jpg';
        const fileName = `REF_${codigo}_${sheetName.replace(/ /g,'_')}_${new Date().toLocaleDateString('es-CL').replace(/\//g,'-')}.${ext}`;

        const result = await driveUpload('inventario', folderId, fileName, _invFotoRef.mimeType, _invFotoRef.b64, false);
        // Guardar nombre de archivo en la columna de foto
        await writeSheet(`'${sheetName}'!${colFoto}${row}`, [[result.name]]);
        fotoNombreFinal = result.name;
        toast('Foto subida ✓');
      } catch(fe) {
        console.error('[INV FOTO] Error:', fe.message);
        toast('Error subiendo foto: ' + fe.message, 'error');
      }
    }

    // Certificado de calibración (solo Equipos Topográficos) — mismo
    // patrón que los documentos de Flota (SOAP/Permiso/Revisión): el
    // nombre del archivo lleva la fecha de VENCIMIENTO (acá, la próxima
    // calibración) en vez de la fecha de subida, para poder ver de un
    // vistazo cuál certificado sigue vigente.
    let calibDocNombreFinal = undefined; // undefined = sin cambios; '' = se quitó; string = subida nueva
    if (modulo === 'topografico' && _invCalibDocQuitar) {
      await writeSheet(`'${sheetName}'!N${row}`, [['']]);
      _invCalibDocQuitar = false;
      calibDocNombreFinal = '';
    }
    if (modulo === 'topografico' && _invCalibDoc) {
      if (btn) btn.textContent = 'Subiendo certificado...';
      toast('Subiendo certificado de calibración...', 'loading');
      try {
        const itemParaCarpeta = { ...invItem, numIdent: numIdentNuevo };
        const codigo = invItem.codigo || numIdentNuevo || invItem.num || row;
        let folderId = DRIVE_INV_FOLDER;
        try {
          const sheetFolder = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);
          folderId = await _findOrCreateFolderInv(itemParaCarpeta, sheetFolder);
        } catch(fe) { console.warn('[CALIB DOC] Carpeta fallback:', fe.message); }

        const ext = _invCalibDoc.name.split('.').pop() || 'jpg';
        // proxCalNuevo viene como dd/mm/aaaa (ver _invFechaDeInput) — para
        // el nombre del archivo se usa dd-mm-aaaa, igual que el resto de
        // los documentos con vencimiento en la app.
        const fechaNombre = proxCalNuevo ? proxCalNuevo.replace(/\//g, '-') : new Date().toLocaleDateString('es-CL').replace(/\//g, '-');
        const fileName = `CALIBRACION_${codigo}_${fechaNombre}.${ext}`;

        const result = await driveUpload('inventario', folderId, fileName, _invCalibDoc.mimeType, _invCalibDoc.b64, false);
        await writeSheet(`'${sheetName}'!N${row}`, [[result.name]]);
        calibDocNombreFinal = result.name;
        _invCalibDoc = null;
        toast('Certificado subido ✓');
      } catch(fe) {
        console.error('[CALIB DOC] Error:', fe.message);
        toast('Error subiendo certificado: ' + fe.message, 'error');
      }
    }

    toast('Guardado ✓');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-inv-edit'); 
    const idx1 = _panelStack.lastIndexOf('panel-inv-edit');
    if (idx1 !== -1) _panelStack.splice(idx1, 1);

    // Actualizar el ítem en memoria CON LOS DATOS QUE YA SABEMOS que se
    // guardaron (los mismos que se acaban de escribir arriba), en vez de
    // esperar a que vuelva una recarga completa de las 5 hojas de
    // inventario para recién ahí refrescar la pantalla — la ficha y la
    // lista quedan al día al instante. La recarga real sigue pasando,
    // pero DESPUÉS y sin bloquear nada, solo para que el resto de los
    // datos (por si algo más cambió del lado del servidor mientras
    // tanto) termine de coincidir.
    const datosActuales = _invDatos(modulo);
    const itemLocal = datosActuales.find(i => i.rowIndex === row);
    if (itemLocal) {
      itemLocal.estado = estado;
      itemLocal.ubicacion = ubic;
      itemLocal.color = color;
      itemLocal.obs = obs;
      if (modulo === 'herramientas' || modulo === 'maqmenor' || modulo === 'topografico') itemLocal.numIdent = numIdentNuevo;
      if (modulo === 'topografico') { itemLocal.proxCal = proxCalNuevo; itemLocal.ultCal = ultCalNuevo; }
      if (calibDocNombreFinal !== undefined) itemLocal.calibracionDoc = calibDocNombreFinal;
      if (fotoNombreFinal !== undefined) {
        // El nombre del campo de foto cambia según el módulo (imagen/foto/registro)
        const campoFoto = modulo === 'generadores' ? 'imagen' : modulo === 'maqmenor' ? 'foto' : 'registro';
        itemLocal[campoFoto] = fotoNombreFinal;
      }
      invItem = { ...itemLocal, _modulo: modulo };
      invAbrirDetalle(modulo, row);
      const idxD = _panelStack.lastIndexOf('panel-inv-detalle');
      if (idxD !== -1) _panelStack.splice(idxD, 1);
    }
    renderInvLista();

    // Recarga real de fondo — no bloquea nada de lo de arriba
    loadInventario().catch(e => console.warn('[INV] Recarga de fondo falló:', e.message));

  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Evento generador / maq. menor / herramienta ───────────────
// Los tres comparten la hoja MANT-GEN. La clave del equipo es: generadores → su
// código (GEN-xxx, col B); maq. menor y herramientas → su N° de la hoja (col B)
// más el nombre del módulo en col I (porque el N° se repite entre ambas hojas).
const _EVT_MODULOS = {
  generadores:  { etiqueta: '',            nombre: 'Generador',    carpeta: 'Generadores_Eventos',   pref: 'EVT_GEN' },
  maqmenor:     { etiqueta: 'Maq. Menor',  nombre: 'Maquinaria menor', carpeta: 'MaqMenor_Eventos',  pref: 'EVT_MM'  },
  herramientas: { etiqueta: 'Herramienta', nombre: 'Herramienta',  carpeta: 'Herramientas_Eventos',  pref: 'EVT_HER' },
};
function _evtClave(item, modulo) { return modulo === 'generadores' ? (item.codigo || '') : String(item.num || ''); }
function _evtDeItem(item, modulo) {
  const et = (_EVT_MODULOS[modulo] || {}).etiqueta || '';
  const clave = _evtClave(item, modulo);
  return allGenEventos.filter(e => e.codigo === clave && (e.modulo || '') === et);
}
let _genEventoModulo = 'generadores';
let _genEventoFotos = [];

function invAbrirEventoGen() {
  if (!invItem || !_EVT_MODULOS[invItem._modulo]) return;
  _genEventoModulo = invItem._modulo;
  const cfg = _EVT_MODULOS[_genEventoModulo];

  document.getElementById('gen-evento-codigo').value = _evtClave(invItem, _genEventoModulo);
  document.getElementById('gen-evento-nombre').textContent =
    [invItem.equipo, invItem.marca, invItem.modelo].filter(Boolean).join(' ') || invItem.equipo;
  const lbl = document.getElementById('gen-evento-lbl-equipo'); if (lbl) lbl.textContent = cfg.nombre;
  const lh = document.getElementById('gen-evento-lbl-horas');
  if (lh) lh.textContent = _genEventoModulo === 'generadores' ? 'Horómetro actual (horas)' : 'Horas de uso (opcional)';
  document.getElementById('gen-evento-fecha').value     = new Date().toISOString().slice(0,10);
  document.getElementById('gen-evento-horometro').value = '';
  document.getElementById('gen-evento-obs').value       = '';
  _genEventoFotos = [];
  renderGenEventoFotos();

  const tipo = document.getElementById('gen-evento-tipo');
  tipo.value = 'Mantención preventiva';

  openPanel('panel-gen-evento');
}

function onGenEventoFotosSelected(input) {
  if (!input.files || !input.files.length) return;
  Array.from(input.files).forEach(file => {
    _comprimirImagen(file).then(c => {
      _genEventoFotos.push({ b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl });
      renderGenEventoFotos();
    }).catch(e => console.error('[GEN EVT FOTO] No se pudo comprimir:', e.message));
  });
  input.value = '';
}

function renderGenEventoFotos() {
  const c = document.getElementById('gen-evento-fotos-preview');
  const cnt = document.getElementById('gen-evento-fotos-count');
  if (!c) return;
  if (_genEventoFotos.length === 0) { c.innerHTML = ''; if (cnt) cnt.textContent = ''; return; }
  if (cnt) cnt.textContent = `${_genEventoFotos.length} foto(s) seleccionada(s)`;
  c.innerHTML = _genEventoFotos.map((f,i) => `
    <div class="foto-thumb-wrap">
      <img src="${f.previewUrl}" class="foto-thumb">
      <button class="foto-thumb-del" onclick="eliminarGenFoto(${i})">✕</button>
    </div>`).join('');
}

function eliminarGenFoto(i) { _genEventoFotos.splice(i,1); renderGenEventoFotos(); }

async function invGuardarEventoGen() {
  const codigo    = document.getElementById('gen-evento-codigo').value;
  const fecha     = document.getElementById('gen-evento-fecha').value;
  const tipo      = document.getElementById('gen-evento-tipo').value;
  const horometro = _numeroParaHoja(document.getElementById('gen-evento-horometro').value);
  const obs       = document.getElementById('gen-evento-obs').value;

  if (!codigo || !fecha) { toast('Completa los campos obligatorios', 'error'); return; }

  const btn = document.querySelector('#panel-gen-evento .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    // Subir fotos
    const fotosSubidas = [];
    if (_genEventoFotos.length > 0) {
      let folderId = DRIVE_INV_FOLDER;
      try { folderId = await findOrCreateFolder('inventario', _EVT_MODULOS[_genEventoModulo].carpeta, DRIVE_INV_FOLDER); } catch(e) {}

      const fechaStr   = new Date().toLocaleDateString('es-CL').replace(/\//g,'-');
      const prefixBase = `${_EVT_MODULOS[_genEventoModulo].pref}_${tipo.replace(/[\s\/]/g,'_')}`;

      for (let i = 0; i < _genEventoFotos.length; i++) {
        const foto = _genEventoFotos[i];
        if (btn) btn.textContent = `Subiendo foto ${i+1}/${_genEventoFotos.length}...`;
        try {
          const ext      = foto.name.split('.').pop() || 'jpg';
          const suffix   = _genEventoFotos.length > 1 ? `_${i+1}` : '';
          const fileName = `${prefixBase}${suffix}_${codigo}_${fechaStr}.${ext}`;
          const r = await driveUpload('inventario', folderId, fileName, foto.mimeType, foto.b64, false);
          fotosSubidas.push(r.name || fileName);
        } catch(fe) { console.error('[GEN EVT FOTO]', fe.message); }
      }
    }

    const fechaReg = "'" + new Date().toLocaleDateString('es-CL');
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');
    const esGen = _genEventoModulo === 'generadores';
    const gen = esGen ? allGeneradores.find(g => g.codigo === codigo) : null;
    const itemEvt = esGen ? gen : (invItem && String(invItem.num) === String(codigo) ? invItem : null);
    const nombreGen = itemEvt
      ? (esGen ? ([itemEvt.marca, itemEvt.modelo].filter(Boolean).join(' ') || itemEvt.equipo)
               : [itemEvt.equipo, itemEvt.marca, itemEvt.modelo].filter(Boolean).join(' '))
      : codigo;

    // Guardar en hoja MANT-GEN
    // Columnas: A=FECHA_REG B=CODIGO C=EQUIPO D=HOROMETRO E=TIPO F=DESC G=FECHA_EVT H=FOTO I=MODULO
    await appendSheet(`'${SHEET_GEN_EVENTOS}'!A:I`, [[
      fechaReg, codigo, nombreGen, horometro, tipo, obs, fechaFmt, fotosSubidas.join(' | '), _EVT_MODULOS[_genEventoModulo].etiqueta
    ]]);

    // Si mantención preventiva: actualizar horómetro/próxima en hoja GENERADORES
    if (gen && tipo === 'Mantención preventiva') {
      const writes = [];
      if (horometro) writes.push(writeSheet(`'${SHEET_GENERADORES}'!K${gen.rowIndex}`, [[horometro]]));
      await Promise.all(writes);
    }

    toast('Evento registrado ✓');
    if (btn) btnEstado(btn, 'ok');
    _genEventoFotos = [];
    _origClosePanel('panel-gen-evento'); 
    const idx = _panelStack.lastIndexOf('panel-gen-evento');
    if (idx !== -1) _panelStack.splice(idx, 1);
    await loadInventario();
    renderInvLista();
    // Refrescar detalle
    if (invItem) invAbrirDetalle(invItem._modulo, invItem.rowIndex);

  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Containers ────────────────────────────────────────────────
let contItem = null;
let _contFoto = null;

// Mapea el nombre de color guardado (predefinido u "otro" libre) a un tono
// real, para mostrar un punto de color junto al texto — así se identifica
// un container de un vistazo, sin tener que leer el nombre.
const _COLOR_HEX = {
  AMARILLO: '#eab308', NARANJO: '#f97316', ROJO: '#dc2626', AZUL: '#2563eb',
  VERDE: '#16a34a', GRIS: '#6b7280', BLANCO: '#e5e7eb', NEGRO: '#1f2937',
};
function _colorHex(nombre) {
  const v = (nombre || '').toUpperCase().trim();
  return _COLOR_HEX[v] || '#94a3b8'; // gris neutro para colores "Otro..."
}

// ── Código de container (001, 002, 003...) ────────────────────
// Se guarda en la columna K de CONTENEDORES. Numeración corrida, sin
// diferenciar por tipo.
function _contSugerirCodigo() {
  const usados = new Set(allContainers.map(c => c.codigo).filter(Boolean));
  let n = 1;
  while (usados.has(String(n).padStart(3, '0'))) n++;
  return String(n).padStart(3, '0');
}
function contSugerirCodigoEn(inputId) {
  const el = document.getElementById(inputId);
  if (el) el.value = _contSugerirCodigo();
}
// Devuelve texto de error si el código ya lo usa otro container, o '' si está bien.
function _contCodigoRepetido(codigo, rowIndexActual) {
  if (!codigo) return '';
  const otro = allContainers.find(c => c.codigo === codigo && c.rowIndex !== rowIndexActual);
  return otro ? `El código ${codigo} ya lo tiene el container N° ${otro.num} (${otro.tipo})` : '';
}

function renderContainers() {
  const searchEl = document.getElementById('cont-search');
  const txt = searchEl ? searchEl.value.toLowerCase() : '';

  const filtrados = allContainers.filter(c => {
    if (!txt) return true;
    return (c.tipo+c.ubicacion+c.estado+c.obs+(c.codigo||'')+(c.codigo ? '' : ' sin codigo sin código')+'').toLowerCase().includes(txt);
  }).sort((a, b) => {
    const cmp = (a.tipo||'').localeCompare(b.tipo||'', 'es');
    if (cmp !== 0) return cmp;
    return (parseInt(a.num)||0) - (parseInt(b.num)||0);
  });

  const html = filtrados.map(c => {
    const icon = invIcono(c.tipo);
    const cls  = c.estado === 'REGULAR' ? 'amber' : c.estado === 'INCOMPLETO' ? 'red' : 'green';
    const borderCls = c.estado === 'REGULAR' ? 'card--obs' : c.estado === 'INCOMPLETO' ? 'card--det' : 'card--op';
    const key = `cont:${c.rowIndex}`;
    const checked = _contSeleccion.has(key);
    const onclickAttr = _contModoSeleccion
      ? `contToggleItemSeleccion(${c.rowIndex})`
      : `contAbrirDetalle(${c.rowIndex})`;
    return `<div class="card ${borderCls}" onclick="${onclickAttr}">
      ${_contModoSeleccion ? `<div class="card-checkbox ${checked?'checked':''}">${checked?'✓':''}</div>` : ''}
      <div class="card-icon" style="font-size: 23px">${icon}</div>
      <div class="card-body">
        <div class="card-title">${c.codigo ? `<span class="cont-codigo">${c.codigo}</span> ${c.tipo}` : `N° ${c.num} · ${c.tipo}`}${c.codigo ? '' : ' <span class="cont-sin-codigo">Sin código</span>'}</div>
        <div class="card-sub">${c.medidas}${c.equipamiento&&c.equipamiento!=='-'?' · '+c.equipamiento:''}</div>
        ${c.color ? `<div class="card-sub" style="display:flex;align-items:center;gap:5px;margin-top:2px">
          <span style="width:9px;height:9px;border-radius:50%;background:${_colorHex(c.color)};border:1px solid rgba(0,0,0,.15);flex:none"></span>
          ${c.color}
        </div>` : ''}
      </div>
      <div class="card-right">
        <span class="badge ${cls}">${c.estado||'Sin estado'}</span>
        <span style="font-size: 12.5px;color:#aaa">${c.ubicacion||'—'}</span>
      </div>
    </div>`;
  }).join('') || emptyState('Sin resultados','Prueba con otro filtro o búsqueda');

  const lista   = document.getElementById('cont-lista');
  const listaDt = document.getElementById('cont-dt-lista');
  if (lista)   lista.innerHTML   = html;
  if (listaDt) listaDt.innerHTML = html;

  // Stats móvil y desktop
  const total   = allContainers.length;
  const bodegas  = allContainers.filter(c => c.tipo.toLowerCase().includes('bodega')).length;
  const oficinas = allContainers.filter(c => c.tipo.toLowerCase().includes('oficina')).length;
  const el = id => document.getElementById(id);
  ['cont-stat-total','cont-dt-stat-total'].forEach(id     => { if (el(id)) animarContador(el(id), total); });
  ['cont-stat-bodega','cont-dt-stat-bodega'].forEach(id   => { if (el(id)) animarContador(el(id), bodegas); });
  ['cont-stat-oficina','cont-dt-stat-oficina'].forEach(id => { if (el(id)) animarContador(el(id), oficinas); });
  const codificados = allContainers.filter(c => c.codigo).length;
  const progTxt = total ? (codificados === total ? `✓ Los ${total} containers ya tienen código` : `Codificados: ${codificados} de ${total} — faltan ${total - codificados} (busca "sin código" para verlos)`) : '';
  ['cont-codif-progreso', 'cont-dt-codif-progreso'].forEach(id => { if (el(id)) { el(id).textContent = progTxt; el(id).classList.toggle('cont-codif-ok', total > 0 && codificados === total); } });
  _actualizarContadorBuscador(['cont-search', 'cont-dt-search'], filtrados.length);
}

function contAbrirDetalle(rowIndex) {
  const c = allContainers.find(i => i.rowIndex === rowIndex);
  if (!c) return;
  contItem = c;

  const icon = invIcono(c.tipo);
  const cls  = c.estado === 'REGULAR' ? 'amber' : c.estado === 'INCOMPLETO' ? 'red' : 'green';

  document.getElementById('cont-detalle-body').innerHTML = `
    <div class="ficha-hero">
      <div class="ficha-hero-icon" style="font-size:36px">${icon}</div>
      <div class="ficha-hero-info">
        <div class="ficha-hero-type">${c.tipo}</div>
        <div class="ficha-hero-name">Container ${c.codigo || ('N° ' + c.num)}</div>
        <div style="margin-top:4px">${c.codigo ? `<span class="cont-codigo cont-codigo--grande">${c.codigo}</span>` : `<span class="cont-sin-codigo">Sin código</span>`}</div>
        <span class="badge ${cls}" style="margin-top:6px;display:inline-block">${c.estado||'Sin estado'}</span>
      </div>
    </div>

    <div class="ficha-section">
      <div class="ficha-sec-title">Información</div>
      <div class="field-row"><span class="fl">Ubicación</span><span class="fv">${c.ubicacion||'—'}</span></div>
      <div class="field-row"><span class="fl">Medidas</span><span class="fv">${c.medidas||'—'}</span></div>
      <div class="field-row"><span class="fl">Color</span><span class="fv">${c.color||'—'}</span></div>
      ${c.equipamiento&&c.equipamiento!=='-'?`<div class="field-row"><span class="fl">Equipamiento</span><span class="fv">${c.equipamiento}</span></div>`:''}
      ${c.fecha&&c.fecha!=='-'?`<div class="field-row"><span class="fl">Fecha arribo</span><span class="fv">${c.fecha}</span></div>`:''}
      ${c.obs?`<div class="ficha-obs"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M12 3 3 19h18Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.3" r="0.9" fill="currentColor"/></svg> ${c.obs}</div>`:''}
    </div>

    ${c.foto?`
    <div class="ficha-section">
      <div class="ficha-sec-title">Foto de referencia</div>
      <div style="padding:8px 0" onclick="invAbrirFotoModal('${c.foto.replace(/'/g,"\\'")}')">
        <div id="cont-foto-thumb-${c.rowIndex}" style="background:#1e293b;border-radius:10px;overflow:hidden;cursor:pointer;position:relative;min-height:60px;display:flex;align-items:center;justify-content:center">
          <span style="color:#64748b;font-size: 14.5px;padding:12px">⏳ Cargando foto...</span>
        </div>
      </div>
    </div>`:''}

    ${_renderHistorialMovimientos(String(c.num || c.rowIndex), 'Container')}

    <button class="action-btn" onclick="contAbrirEditar()" style="margin-top:8px"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M4 20l1-4 11-11 3 3-11 11Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 7l3 3" stroke="currentColor" stroke-width="1.7"/></svg> Editar información</button>
  `;

  openPanel('panel-cont-detalle');

  // Cargar miniatura si hay foto
  if (c.foto) {
    invCargarMiniatura(c.foto, `cont-foto-thumb-${c.rowIndex}`);
  }
}

function contAbrirEditar() {
  if (!contItem) return;
  const c = contItem;

  document.getElementById('cont-edit-row').value    = c.rowIndex;
  document.getElementById('cont-edit-estado').value = c.estado;
  document.getElementById('cont-edit-codigo').value = c.codigo || '';
  document.getElementById('cont-edit-ubicacion').value = c.ubicacion || '';
  _precargarColor('cont-edit-color', c.color || '');
  document.getElementById('cont-edit-equip').value     = c.equipamiento !== '-' ? c.equipamiento : '';
  document.getElementById('cont-edit-obs').value        = c.obs || '';
  _contFoto = null;
  document.getElementById('cont-edit-foto-preview').innerHTML = '';
  document.getElementById('cont-edit-foto-preview').style.display = 'none';

  openPanel('panel-cont-edit');
}

function onContFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _contFoto = { b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl };
    const prev = document.getElementById('cont-edit-foto-preview');
    prev.style.display = 'block';
    prev.innerHTML = `<img src="${c.previewUrl}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px;margin-top:8px">`;
  }).catch(e => { console.error('[CONT FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

// Foto de referencia al crear un container nuevo
let _contNuevoFoto = null;
function onContNuevoFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _contNuevoFoto = { b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl };
    const prev = document.getElementById('cont-nuevo-foto-preview');
    prev.style.display = 'block';
    prev.innerHTML = `<img src="${c.previewUrl}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px">`;
  }).catch(e => { console.error('[CONT NUEVO FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

async function contGuardar() {
  const row    = parseInt(document.getElementById('cont-edit-row').value);
  const estado = document.getElementById('cont-edit-estado').value;
  const ubic   = document.getElementById('cont-edit-ubicacion').value;
  const color  = _valorColor('cont-edit-color');
  const equip  = document.getElementById('cont-edit-equip').value;
  const obs    = document.getElementById('cont-edit-obs').value;
  const codigo = _contNormalizarCodigo(document.getElementById('cont-edit-codigo').value.replace(/\s+/g, ''));
  if (!row) return;
  const errCod = _contCodigoRepetido(codigo, row);
  if (errCod) { toast(errCod, 'error'); return; }

  const btn = document.querySelector('#panel-cont-edit .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    let fotoNombreFinal = undefined; // undefined = sin cambios; string = subida nueva
    // Containers: E=estado(5) F=color(6) G=ubicacion(7) I=equipamiento(9) J=obs(10) C=foto(3)
    toast('Guardando...', 'loading');
    await Promise.all([
      writeSheet(`'${SHEET_CONTAINERS}'!E${row}`, [[estado]]),
      writeSheet(`'${SHEET_CONTAINERS}'!F${row}`, [[color]]),
      writeSheet(`'${SHEET_CONTAINERS}'!G${row}`, [[ubic]]),
      writeSheet(`'${SHEET_CONTAINERS}'!I${row}`, [[equip]]),
      writeSheet(`'${SHEET_CONTAINERS}'!J${row}`, [[obs]]),
      writeSheet(`'${SHEET_CONTAINERS}'!K${row}`, [[_contCodigoParaHoja(codigo)]]),
    ]);

    if (_contFoto) {
      if (btn) btn.textContent = 'Subiendo foto...';
      toast('Subiendo foto...', 'loading');
      try {
        let folderId = DRIVE_INV_FOLDER;
        try {
          const contFolder = await findOrCreateFolder('containers', 'Containers', DRIVE_INV_FOLDER);
          folderId = await findOrCreateFolder('containers', String(contItem.num || row), contFolder);
        } catch(fe) {}
        const ext      = _contFoto.name.split('.').pop() || 'jpg';
        // Ya no hace falta que el nombre sea único a nivel global (cada
        // container tiene su propia carpeta ahora), pero se deja igual de
        // descriptivo por si se navega directo en Drive.
        const fileName = `CONT_${contItem.num}_${Date.now()}.${ext}`;
        const r = await driveUpload('containers', folderId, fileName, _contFoto.mimeType, _contFoto.b64, false);
        await writeSheet(`'${SHEET_CONTAINERS}'!C${row}`, [[r.name]]);
        fotoNombreFinal = r.name;
        toast('Foto subida ✓');
      } catch(fe) { toast('Error foto: '+fe.message, 'error'); }
    }

    toast('Guardado ✓');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-cont-edit'); 
    const idx = _panelStack.lastIndexOf('panel-cont-edit');
    if (idx !== -1) _panelStack.splice(idx, 1);

    // Mismo criterio que en Inventario: actualizar en memoria con lo que
    // ya sabemos que se guardó, en vez de esperar una recarga completa
    // antes de refrescar la pantalla.
    const c = allContainers.find(i => i.rowIndex === row);
    if (c) {
      c.estado = estado; c.color = color; c.ubicacion = ubic; c.equipamiento = equip; c.obs = obs; c.codigo = codigo;
      if (fotoNombreFinal !== undefined) c.foto = fotoNombreFinal;
      contItem = c;
      contAbrirDetalle(row);
      const idxD = _panelStack.lastIndexOf('panel-cont-detalle');
      if (idxD !== -1) _panelStack.splice(idxD, 1);
    }
    renderContainers();

    loadInventario().catch(e => console.warn('[CONT] Recarga de fondo falló:', e.message));

  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Navegación módulos ────────────────────────────────────────
// Muestra u oculta el sidebar de Flota (solo en desktop)
// Muestra/oculta el sidebar nativo de escritorio de Flota (desktop-sidebar +
// desktop-main + desktop-detail) — a diferencia de los demás módulos, Flota
// usa 3 elementos propios en vez del contenedor genérico .inv-desktop-*, así
// que quedaban afuera del crossfade de _pgTransition y aparecían/desaparecían
// de golpe con display:none, sin transición (justo lo que se veía "cortado"
// al entrar a Flota en escritorio). Acá se les agrega el mismo fundido suave
// que ya tiene el resto de la navegación, en vez de tocar _pgTransition
// (que asume un solo elemento "entrante" a la vez).
function _setDesktopSidebarFlota(visible) {
  const esDesktop = window.innerWidth >= 900;
  if (!esDesktop) return;
  const els = ['desktop-sidebar', 'desktop-main', 'desktop-detail']
    .map(id => document.getElementById(id))
    .filter(Boolean);
  if (!els.length) return;

  if (visible) {
    els.forEach(el => {
      el.classList.remove('dt-oculto');
      el.style.transition = 'none';
      el.style.opacity = '0';
    });
    // Doble rAF: mismo truco que el resto de las transiciones — el browser
    // necesita ver el estado inicial (opacity:0) en un frame antes de que
    // la transición al estado final tenga algo desde dónde animar.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      els.forEach(el => {
        el.style.transition = 'opacity 0.22s ease';
        el.style.opacity = '1';
      });
      setTimeout(() => els.forEach(el => { el.style.transition = ''; el.style.opacity = ''; }), 240);
    }));
  } else {
    els.forEach(el => {
      el.style.transition = 'opacity 0.16s ease';
      el.style.opacity = '0';
    });
    setTimeout(() => {
      els.forEach(el => {
        el.classList.add('dt-oculto');
        el.style.transition = '';
        el.style.opacity = '';
      });
    }, 170);
  }
}

// ══ TRANSICIÓN DE NAVEGACIÓN (push/pop simple, una sola pantalla en movimiento) ═══════
// PG_ANIM_MS debe ser >= la duración CSS más larga (enter: 250ms, exit: 220ms)
const PG_ANIM_MS = 260;
const PG_CONTAINERS = ['modulos-home', 'main', 'mod-inventario', 'mod-containers', 'mod-movimientos', 'mod-andamios', 'mod-bitacora'];
let _pgTimeoutId = null;
let _pgAnimEl    = null; // elemento que está animando actualmente
let _pgOnEnd     = null; // listener transitionend activo

// Limpia clases de animación de todos los contenedores
function _pgClearAnimClasses() {
  PG_CONTAINERS.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('pg-push-enter', 'pg-push-enter-active', 'pg-pop-exit-active');
  });
}

// Cancela completamente cualquier animación en curso y deja el DOM limpio
function _pgAbortAnim() {
  if (_pgTimeoutId) { clearTimeout(_pgTimeoutId); _pgTimeoutId = null; }
  if (_pgAnimEl && _pgOnEnd) {
    _pgAnimEl.removeEventListener('transitionend', _pgOnEnd);
    _pgAnimEl.style.willChange  = '';
    _pgAnimEl.style.pointerEvents = '';
    _pgAnimEl = null;
    _pgOnEnd  = null;
  }
  _pgClearAnimClasses();
}

function _pgTransition(saliente, entrante, direccion) {
  if (!entrante) return;

  // Cancelar animación anterior y dejar DOM limpio
  _pgAbortAnim();

  // Desktop: fundido suave (crossfade) en vez del slide de móvil —
  // la navegación es por sidebar persistente, no "empuja" pantallas,
  // pero sí queda con una transición sutil en vez de un salto seco.
  if (window.innerWidth >= 900) {
    PG_CONTAINERS.forEach(id => {
      const el = document.getElementById(id);
      if (el && el !== entrante) el.classList.add('hidden');
    });
    entrante.classList.remove('hidden');
    entrante.classList.add('pg-fade-enter');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      entrante.classList.remove('pg-fade-enter');
      entrante.classList.add('pg-fade-enter-active');
      setTimeout(() => entrante.classList.remove('pg-fade-enter-active'), 220);
    }));
    return;
  }

  // Misma pantalla: cambio instantáneo, sin animación
  if (!saliente || saliente === entrante) {
    PG_CONTAINERS.forEach(id => {
      const el = document.getElementById(id);
      if (el && el !== entrante) el.classList.add('hidden');
    });
    entrante.classList.remove('hidden');
    return;
  }

  // Ocultar pantallas que no participan en esta transición
  PG_CONTAINERS.forEach(id => {
    const el = document.getElementById(id);
    if (el && el !== saliente && el !== entrante) el.classList.add('hidden');
  });

  entrante.classList.remove('hidden');
  saliente.classList.remove('hidden');

  // GPU layer solo en el elemento que anima — evita presión de memoria
  const animEl = direccion === 'forward' ? entrante : saliente;
  animEl.style.willChange    = 'transform';
  animEl.style.pointerEvents = 'none'; // bloquear taps durante la animación
  _pgAnimEl = animEl;

  // Cleanup preciso al terminar (transitionend es exacto, sin lag de setTimeout)
  _pgOnEnd = () => {
    animEl.style.willChange    = '';
    animEl.style.pointerEvents = '';
    saliente.classList.add('hidden');
    _pgClearAnimClasses();
    _pgAnimEl = null;
    _pgOnEnd  = null;
    if (_pgTimeoutId) { clearTimeout(_pgTimeoutId); _pgTimeoutId = null; }
  };
  animEl.addEventListener('transitionend', _pgOnEnd, { once: true });

  // Fallback: por si transitionend no dispara (edge case en algunos browsers)
  _pgTimeoutId = setTimeout(_pgOnEnd, PG_ANIM_MS + 80);

  if (direccion === 'forward') {
    // Doble rAF: el browser registra translateX(100%) en un frame y en el siguiente
    // ya tiene el punto de partida para interpolar → transición garantizada sin reflow síncrono
    entrante.classList.add('pg-push-enter');
    requestAnimationFrame(() => requestAnimationFrame(() => {
      entrante.classList.remove('pg-push-enter');
      entrante.classList.add('pg-push-enter-active');
    }));
  } else {
    // Back: un rAF para que el browser vea el estado inicial antes de añadir la clase de salida
    requestAnimationFrame(() => {
      saliente.classList.add('pg-pop-exit-active');
    });
  }
}

function irAModulo(modulo) {
  // El visor de fotos (foto-modal-overlay) es una ventana aparte del resto
  // de la app (vive pegada a document.body, no dentro de ningún módulo) —
  // si quedaba abierta al cambiar de módulo, se quedaba tapando todo con
  // la foto de lo último que se había abierto, sin importar a dónde
  // navegaras después. Se cierra sola acá, en cualquier navegación.
  if (typeof invCerrarFotoModal === 'function') invCerrarFotoModal();

  const homeEl = document.getElementById('modulos-home');
  document.getElementById('mod-flota').classList.add('hidden');

  // Ocultar instantáneamente cualquier módulo que no sea el destino (no participa en la animación)
  ['mod-inventario', 'mod-containers', 'mod-movimientos', 'mod-andamios', 'mod-bitacora', 'mod-arriendos', 'mod-combustible', 'main'].forEach(id => {
    const el = document.getElementById(id);
    if (el && id !== _moduloElId(modulo)) el.classList.add('hidden');
  });

  // Tema de color por módulo — aplicado en <body> para que también
  // alcance a los paneles de editar/agregar (viven fuera del contenedor del módulo)
  document.body.classList.remove('tema-inv', 'tema-cont', 'tema-mov', 'tema-and', 'tema-bit', 'tema-arr', 'tema-comb');
  if (modulo === 'containers') document.body.classList.add('tema-cont');
  else if (modulo === 'movimientos') document.body.classList.add('tema-mov');
  else if (modulo === 'andamios') document.body.classList.add('tema-and');
  else if (modulo === 'bitacora') document.body.classList.add('tema-bit');
  else if (modulo === 'arriendos') document.body.classList.add('tema-arr');
  else if (modulo === 'combustible') document.body.classList.add('tema-comb');
  else if (modulo !== 'flota') document.body.classList.add('tema-inv');

  if (modulo === 'flota') {
    // Flota usa su propio sidebar desktop nativo
    _setDesktopSidebarFlota(true);
    _pgTransition(homeEl, document.getElementById('main'), 'forward');
    if (typeof chequearAlertaKilometraje === 'function') chequearAlertaKilometraje();
    const hdr = document.querySelector('#main .header');
    if (hdr && !document.getElementById('flota-back-btn')) {
      const backBtn = document.createElement('button');
      backBtn.id = 'flota-back-btn';
      backBtn.className = 'header-btn';
      backBtn.style.cssText = 'font-size: 21px;color:#fff;order:-1';
      backBtn.onclick = () => volverAInicio();
      backBtn.textContent = '‹';
      hdr.insertBefore(backBtn, hdr.firstChild);
    }
  } else if (modulo === 'containers') {
    // Ocultar sidebar de Flota para que no se superponga
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-containers'), 'forward');
    // Diferir el renderizado pesado de la lista un frame para no trabar la animación de entrada
    requestAnimationFrame(() => { _invActivarDesktop('containers'); renderContainers(); });
  } else if (modulo === 'movimientos') {
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-movimientos'), 'forward');
    requestAnimationFrame(() => movhInit());
  } else if (modulo === 'andamios') {
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-andamios'), 'forward');
    requestAnimationFrame(() => { _invActivarDesktop('andamios'); andInit(); });
  } else if (modulo === 'bitacora') {
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-bitacora'), 'forward');
    requestAnimationFrame(() => { _invActivarDesktop('bitacora'); bitInit(); });
  } else if (modulo === 'combustible') {
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-combustible'), 'forward');
    requestAnimationFrame(() => { combInit(); });
  } else if (modulo === 'arriendos') {
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-arriendos'), 'forward');
    requestAnimationFrame(() => { _invActivarDesktop('arriendos'); arrInit(); });
  } else {
    // Inventario (generadores, maqmenor, herramientas)
    _setDesktopSidebarFlota(false);
    _pgTransition(homeEl, document.getElementById('mod-inventario'), 'forward');
    requestAnimationFrame(() => {
      _invActivarDesktop('inventario');
      invSetModulo(modulo === 'generadores' ? 'generadores' : modulo === 'maqmenor' ? 'maqmenor' : modulo === 'topografico' ? 'topografico' : 'herramientas');
    });
  }

  history.pushState({ modulo }, '');
}

// Mapea el nombre lógico de módulo al id de su contenedor raíz
function _moduloElId(modulo) {
  if (modulo === 'flota') return 'main';
  if (modulo === 'containers') return 'mod-containers';
  if (modulo === 'movimientos') return 'mod-movimientos';
  if (modulo === 'andamios') return 'mod-andamios';
  if (modulo === 'bitacora') return 'mod-bitacora';
  if (modulo === 'arriendos') return 'mod-arriendos';
  if (modulo === 'combustible') return 'mod-combustible';
  return 'mod-inventario';
}

// Activa el layout desktop o móvil según el ancho de ventana
function _invActivarDesktop(tipo) {
  const esDesktop = window.innerWidth >= 900;
  if (tipo === 'inventario') {
    const sidebar  = document.getElementById('inv-desktop-sidebar');
    const content  = document.getElementById('inv-desktop-content');
    const mHdr     = document.getElementById('inv-mobile-header');
    const mTabs    = document.getElementById('inv-mobile-tabs');
    const mStats   = document.getElementById('inv-mobile-stats');
    const mSearch  = document.getElementById('inv-mobile-search');
    const mList    = document.getElementById('inv-mobile-list');
    if (sidebar)  sidebar.style.display  = esDesktop ? 'flex'  : 'none';
    if (content)  content.style.display  = esDesktop ? 'flex'  : 'none';
    if (mHdr)     mHdr.style.display     = esDesktop ? 'none'  : '';
    if (mTabs)    mTabs.style.display    = esDesktop ? 'none'  : '';
    if (mStats)   mStats.style.display   = esDesktop ? 'none'  : '';
    if (mSearch)  mSearch.style.display  = esDesktop ? 'none'  : '';
    if (mList)    mList.style.display    = esDesktop ? 'none'  : '';
  } else {
    const pre = tipo === 'andamios' ? 'and' : tipo === 'bitacora' ? 'bit' : tipo === 'arriendos' ? 'arr' : 'cont';
    const sidebar  = document.getElementById(`${pre}-desktop-sidebar`);
    const content  = document.getElementById(`${pre}-desktop-content`);
    const mHdr     = document.getElementById(`${pre}-mobile-header`);
    const mStats   = document.getElementById(`${pre}-mobile-stats`);
    const mSearch  = document.getElementById(`${pre}-mobile-search`);
    const mChips   = document.getElementById(`${pre}-mobile-chips`);
    const mList    = document.getElementById(`${pre}-mobile-list`);
    if (sidebar)  sidebar.style.display  = esDesktop ? 'flex'  : 'none';
    if (content)  content.style.display  = esDesktop ? 'flex'  : 'none';
    if (mHdr)     mHdr.style.display     = esDesktop ? 'none'  : '';
    if (mStats)   mStats.style.display   = esDesktop ? 'none'  : '';
    if (mSearch)  mSearch.style.display  = esDesktop ? 'none'  : '';
    if (mChips)   mChips.style.display   = esDesktop ? 'none'  : '';
    if (mList)    mList.style.display    = esDesktop ? 'none'  : '';
  }
}

// Muestra/esconde el degradé + flechita de "hay más pestañas al costado"
// según si ya se llegó al final del scroll horizontal (o si de entrada
// ya entran todas sin hacer falta deslizar).
function _invTabsOnScroll() {
  const tabs = document.getElementById('inv-mobile-tabs');
  const wrap = document.getElementById('inv-tabs-wrap');
  if (!tabs || !wrap) return;
  const yaLlegoAlFinal = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 4;
  wrap.classList.toggle('scrolled-end', yaLlegoAlFinal);
}

function invSetModulo(mod) {
  invModulo = mod;
  // Tabs móvil
  document.querySelectorAll('.inv-tab').forEach(t => t.classList.remove('active'));
  const tabEl = document.getElementById('inv-tab-' + mod);
  if (tabEl) {
    tabEl.classList.add('active');
    // Si la pestaña quedó fuera de la vista (fila de pestañas más ancha
    // que la pantalla, como pasaba con "Topográfico"), la trae a la
    // vista sola — útil sobre todo cuando se llega acá desde el
    // buscador global, sin haber tocado la pestaña a mano.
    tabEl.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    setTimeout(_invTabsOnScroll, 350); // después de que termine el scroll suave
  }
  // Tabs desktop
  document.querySelectorAll('.inv-desktop-tab').forEach(t => t.classList.remove('active'));
  const dtTab = document.getElementById('inv-dt-tab-' + mod);
  if (dtTab) dtTab.classList.add('active');

  const nombre = mod === 'generadores' ? 'Generadores' : mod === 'maqmenor' ? 'Maq. Menor' : mod === 'topografico' ? 'Equipos Topográficos' : 'Herramientas';
  const tituloMob = document.getElementById('inv-titulo');
  const tituloDt  = document.getElementById('inv-dt-titulo');
  if (tituloMob) tituloMob.textContent = nombre;
  if (tituloDt)  tituloDt.textContent  = nombre;

  renderInvLista();
}

// Sincronizar búsqueda desktop → móvil (renderInvLista lee inv-search)
function invSyncSearch() {
  const dtInput  = document.getElementById('inv-dt-search');
  const mobInput = document.getElementById('inv-search');
  if (dtInput && mobInput) mobInput.value = dtInput.value;
  renderInvLista();
}

// Sincronizar búsqueda desktop → móvil para containers
function contSyncSearch() {
  const dtInput  = document.getElementById('cont-dt-search');
  const mobInput = document.getElementById('cont-search');
  if (dtInput && mobInput) mobInput.value = dtInput.value;
  renderContainers();
}

function volverAInicio() {
  if (typeof invCerrarFotoModal === 'function') invCerrarFotoModal();

  const homeEl = document.getElementById('modulos-home');
  const candidatos = ['mod-inventario', 'mod-containers', 'mod-flota', 'mod-movimientos', 'mod-andamios', 'mod-bitacora', 'mod-arriendos', 'mod-combustible', 'main']
    .map(id => document.getElementById(id));
  const saliente = candidatos.find(el => el && !el.classList.contains('hidden'));

  candidatos.forEach(el => { if (el && el !== saliente) el.classList.add('hidden'); });
  document.body.classList.remove('tema-inv', 'tema-cont', 'tema-mov', 'tema-and', 'tema-bit', 'tema-arr', 'tema-comb');
  // Ocultar sidebar de Flota (con el mismo fundido con el que aparece)
  // para que no quede sobre la home
  _setDesktopSidebarFlota(false);

  _pgTransition(saliente, homeEl, 'back');
}

// ══ AGREGAR NUEVO ÍTEM ══════════════════════════════════════

// Tipos predefinidos por módulo (para el select de equipo)
const TIPOS_MAQ_MENOR = ['SOPLADOR','VIBROAPISONADOR','ASPIRADORA','TURBOCALEFACTOR','COMPRESOR','HIDROLAVADORA','CORTADORA DE ASFALTO','MOTOBOMBA','BOMBA SUMERGIBLE','PLACA COMPACTADORA','BETONERA','UNIDAD MOTRIZ','RODILLO','OTRO'];
const TIPOS_HERRAMIENTA = ['DEMOLEDOR 5 KILOS','DEMOLEDOR 10 KILOS','DEMOLEDOR 9 KILOS','ESMERIL 5"','ESMERIL 7"','ESMERIL 9"','TALADRO PERCUTOR 13"','ROTOMARTILLO','ROTOMARTILLO 7"','PISTOLA IMPACTO','PULIDORA HORMIGÓN','PISTOLA DE CALOR','TERMOFUSORA','REVOLVEDOR','TEODOLITO','OTRO'];
const TIPOS_GENERADOR = ['GENERADOR'];
const TIPOS_TOPOGRAFICO = ['ESTACION TOTAL','NIVEL TOPOGRAFICO','TEODOLITO','GPS TOPOGRAFICO','TRIPODE','MIRA','PRISMA','OTRO'];
const TIPOS_CONTAINER = ['OFICINA','BODEGA','BAÑO','OTRO'];

// Prefijos de código por tipo de equipo (se pueden extender). Los distintos
// "pesos" de demoledor (5/9/10 kilos) comparten el mismo prefijo "DM" a
// propósito — así viene usándose desde antes en la hoja real (DM-001 a
// DM-020 mezclan 5 y 9 kilos), así que la numeración sigue esa misma
// familia en vez de arrancar una serie nueva por cada variante.
const PREFIJOS_TIPO = {
  // Generadores
  'GENERADOR': 'GEN',
  // Maq. Menor
  'SOPLADOR': 'SPL', 'VIBROAPISONADOR': 'VIB', 'ASPIRADORA': 'ASP',
  'TURBOCALEFACTOR': 'TCA', 'COMPRESOR': 'CMP', 'HIDROLAVADORA': 'HID',
  'CORTADORA DE ASFALTO': 'CAS', 'MOTOBOMBA': 'MTB', 'BOMBA SUMERGIBLE': 'BSM',
  'PLACA COMPACTADORA': 'PLC', 'BETONERA': 'BET', 'UNIDAD MOTRIZ': 'UMO',
  'RODILLO': 'ROD',
  // Herramientas: los "pesos"/tamaños de una misma familia comparten
  // numeración a propósito (así viene usándose en la hoja real: DM-001 a
  // DM-020 mezcla demoledores de 5 y 9 kilos; ES-001 a ES-004 mezcla
  // esmeriles de 5", 7" y 9"), en vez de arrancar una serie nueva por
  // cada variante.
  'DEMOLEDOR 5 KILOS': 'DM', 'DEMOLEDOR 10 KILOS': 'DM', 'DEMOLEDOR 9 KILOS': 'DM',
  'ESMERIL 5"': 'ES', 'ESMERIL 7"': 'ES', 'ESMERIL 9"': 'ES',
  'TALADRO PERCUTOR 13"': 'TAL',
  'ROTOMARTILLO': 'RT', 'ROTOMARTILLO 7"': 'RT',
  'PISTOLA DE CALOR': 'PC', 'TERMOFUSORA': 'TF', 'REVOLVEDOR': 'RD',
  'PISTOLA IMPACTO': 'PST', 'PULIDORA HORMIGÓN': 'PA', 'TEODOLITO': 'TEO',
  // Equipos Topográficos
  'ESTACION TOTAL': 'EST', 'NIVEL TOPOGRAFICO': 'NIV', 'GPS TOPOGRAFICO': 'GPS',
  'TRIPODE': 'TRI', 'MIRA': 'MIR', 'PRISMA': 'PRI',
  'OTRO': 'OTR',
};

// Devuelve TODOS los códigos/N° de identificación que existen HOY en
// cualquier categoría del inventario (Generadores, Maq. Menor, Herramientas,
// Equipos Topográficos, Containers) — un solo espacio de nombres compartido,
// a propósito: así una Aspiradora nunca puede terminar con el mismo código
// que un Demoledor, ni ningún otro cruce entre categorías.
function _todosLosCodigosDelSistema() {
  const items = [...allGeneradores, ...allMaqMenor, ...allHerramientas, ...allTopografico, ...allContainers];
  return items
    .map(i => (i.codigo || i.numIdent || '').toString().trim().toUpperCase())
    .filter(Boolean);
}

// Calcula el siguiente código para un tipo dado, buscando en TODOS los ítems
// del sistema (sin importar la categoría — ver _todosLosCodigosDelSistema).
function _nextCodigo(tipo, _datosIgnorado) {
  // Prefijo: usar tabla o generar desde el nombre evitando colisiones
  let prefijo = PREFIJOS_TIPO[tipo];
  if (!prefijo) {
    // Generar prefijo de 3 letras desde palabras clave del nombre
    const palabras = tipo.replace(/[^A-Z0-9 ]/gi, '').toUpperCase().split(' ').filter(Boolean);
    if (palabras.length >= 2) {
      // Iniciales de las primeras 3 palabras
      prefijo = palabras.slice(0, 3).map(p => p[0]).join('');
      if (prefijo.length < 3) prefijo = (palabras[0].slice(0, 3 - prefijo.length + 1) + prefijo.slice(1)).slice(0, 3);
    } else {
      prefijo = (palabras[0] || 'OTR').slice(0, 3);
    }
    prefijo = prefijo.padEnd(3, 'X').slice(0, 3);
  }

  const todosCodigos = _todosLosCodigosDelSistema();

  const re   = new RegExp(`^${prefijo}-(\\d+)$`, 'i');
  const coincidencias = todosCodigos.map(c => c.match(re)).filter(Boolean);
  const nums = coincidencias.map(m => parseInt(m[1])).filter(n => n > 0);
  const siguiente = nums.length > 0 ? Math.max(...nums) + 1 : 1;
  // El ancho de relleno (cuántos ceros adelante) sigue el mismo que ya
  // vienen usando los códigos existentes de este prefijo — si ya hay
  // "DM-001", el siguiente es "DM-021" (3 dígitos), no "DM-21". Si es la
  // primera vez que se usa el prefijo, arranca en 3 dígitos por defecto
  // (así vienen casi todos los códigos ya cargados: DM-001, ES-001,
  // PA-001, PC-001, RT-001, TF-001 — el único caso real con 2 dígitos es
  // GEN-01, que ya tiene precedente propio así que no pasa por acá).
  const anchoActual = coincidencias.length
    ? Math.max(...coincidencias.map(m => m[1].length))
    : 3;
  return `${prefijo}-${String(siguiente).padStart(anchoActual, '0')}`;
}

// Valida que un código/N° de identificación no esté YA usado por otro ítem
// en CUALQUIER categoría del sistema. `excluir` es el código actual del
// ítem que se está editando (si es una edición, para no chocar consigo
// mismo). Devuelve true si está libre, false si ya existe en otro lado.
function _codigoDisponible(codigo, excluir) {
  if (!codigo) return true; // vacío no se valida acá (cada form ya exige lo obligatorio)
  const norm = codigo.toString().trim().toUpperCase();
  const excluirNorm = (excluir || '').toString().trim().toUpperCase();
  if (norm === excluirNorm) return true;
  return !_todosLosCodigosDelSistema().includes(norm);
}

// Mostrar input personalizado cuando se elige OTRO
function _onNuevoEquipoChange() {
  const selEl = document.getElementById('nuevo-equipo');
  const val = selEl.value;
  selEl.classList.remove('select-pendiente'); // ya eligió algo, se saca el aviso visual
  const row = document.getElementById('nuevo-equipo-otro-row');
  if (row) row.style.display = val === 'OTRO' ? '' : 'none';
  _actualizarCodigoAuto();
}

// Foto de referencia en nuevo ítem
let _nuevoInvFoto = null;

function onNuevoInvFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _nuevoInvFoto = { b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl };
    const img  = document.getElementById('nuevo-foto-img');
    const prev = document.getElementById('nuevo-foto-preview');
    const rem  = document.getElementById('nuevo-foto-remove');
    img.src = c.previewUrl;
    prev.style.display = 'block';
    rem.style.display  = 'block';
  }).catch(e => { console.error('[NUEVO FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

function quitarNuevoInvFoto() {
  _nuevoInvFoto = null;
  document.getElementById('nuevo-foto-img').src = '';
  document.getElementById('nuevo-foto-preview').style.display = 'none';
  document.getElementById('nuevo-foto-remove').style.display = 'none';
}

// Certificado de calibración en nuevo ítem (solo Equipos Topográficos)
let _nuevoCalibDoc = null;

function onNuevoCalibDocFileSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  const label = document.getElementById('nuevo-calibdoc-file-label');
  const span = label ? label.querySelector('span') : null;
  _comprimirImagen(file).then(c => {
    _nuevoCalibDoc = { b64: c.b64, name: c.name, mimeType: c.mimeType };
    if (span) span.textContent = c.name;
    if (label) label.classList.add('selected');
  }).catch(e => { console.error('[CALIB DOC NUEVO]', e.message); toast('No se pudo procesar el archivo', 'error'); });
  input.value = '';
}

// ── Tipos "OTRO" que la gente va escribiendo a mano — quedan guardados en
// este navegador para aparecer como opción real la próxima vez, en vez de
// tener que escribirlos de nuevo cada vez. Por módulo, porque un tipo de
// Herramienta no tiene sentido como opción en Maq. Menor.
function _tiposCustomKey(mod) { return `lst_tipos_custom_${mod}`; }
function _getTiposCustom(mod) {
  try { return JSON.parse(localStorage.getItem(_tiposCustomKey(mod)) || '[]'); }
  catch(e) { return []; }
}
function _agregarTipoCustom(mod, tipo) {
  if (!tipo) return;
  const actuales = _getTiposCustom(mod);
  const tipoUpper = tipo.toUpperCase().trim();
  if (tipoUpper && !actuales.includes(tipoUpper)) {
    actuales.push(tipoUpper);
    try { localStorage.setItem(_tiposCustomKey(mod), JSON.stringify(actuales)); } catch(e) {}
  }
}
// Arma la lista final de tipos para el <select>: los de fábrica + los
// "OTRO" que se fueron agregando en este navegador, insertados ANTES de
// la opción "OTRO" (que siempre se deja al final para poder seguir
// escribiendo un tipo nuevo que no esté en ninguna lista todavía).
function _tiposConCustom(mod, base) {
  const custom = _getTiposCustom(mod).filter(t => !base.includes(t));
  if (!custom.length) return base;
  const idxOtro = base.indexOf('OTRO');
  if (idxOtro === -1) return [...base, ...custom];
  return [...base.slice(0, idxOtro), ...custom, ...base.slice(idxOtro)];
}

function invAbrirNuevo() {
  const mod = invModulo;
  const tiposBase = mod === 'generadores' ? TIPOS_GENERADOR
              : mod === 'maqmenor'    ? TIPOS_MAQ_MENOR
              : mod === 'topografico' ? TIPOS_TOPOGRAFICO
              : TIPOS_HERRAMIENTA;
  const tipos = _tiposConCustom(mod, tiposBase);

  // Arranca SIEMPRE en "Selecciona un tipo..." — nunca precargado con el
  // primer tipo de la lista. Antes quedaba el primero ya elegido de
  // entrada, y si alguien no se daba cuenta y guardaba así nomás, el ítem
  // quedaba cargado con un tipo que nunca eligió a propósito.
  const sel = document.getElementById('nuevo-equipo');
  sel.innerHTML = '<option value="" disabled selected>Selecciona un tipo...</option>'
    + tipos.map(t => `<option value="${t}">${t}</option>`).join('');
  sel.classList.add('select-pendiente');

  // Código solo para generadores; maq. menor y herramientas no lo tienen en el sheet
  document.getElementById('nuevo-codigo-row').style.display = mod === 'generadores' ? '' : 'none';
  document.getElementById('nuevo-potencia-row').style.display = mod === 'generadores' ? '' : 'none';
  // N° de identificación aplica a Herramientas, Maq. Menor y Topográfico
  document.getElementById('nuevo-numident-row').style.display = (mod === 'herramientas' || mod === 'maqmenor' || mod === 'topografico') ? '' : 'none';
  // Calibración: solo Equipos Topográficos
  const calRow = document.getElementById('nuevo-calibracion-row');
  if (calRow) calRow.style.display = mod === 'topografico' ? '' : 'none';
  const calDocCard = document.getElementById('nuevo-calibdoc-card');
  if (calDocCard) calDocCard.style.display = mod === 'topografico' ? '' : 'none';
  _nuevoCalibDoc = null;
  const calDocLabel = document.getElementById('nuevo-calibdoc-file-label');
  if (calDocLabel) {
    calDocLabel.classList.remove('selected');
    const span = calDocLabel.querySelector('span');
    if (span) span.textContent = 'Subir certificado';
  }

  // Limpiar campos
  ['nuevo-marca','nuevo-modelo','nuevo-ubicacion','nuevo-potencia','nuevo-equipo-otro','nuevo-color','nuevo-numident','nuevo-proxcal','nuevo-ultcal'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  _precargarColor('nuevo-color', '');
  document.getElementById('nuevo-estado').value = 'OPERATIVO';
  // Reset campo OTRO y foto
  const otroRow = document.getElementById('nuevo-equipo-otro-row');
  if (otroRow) otroRow.style.display = 'none';
  quitarNuevoInvFoto();
  document.getElementById('nuevo-modulo').value = mod;

  // Calcular número correlativo siguiente
  const datos = _invDatos(mod);
  const nextNum = datos.length > 0 ? Math.max(...datos.map(i => parseInt(i.num)||0)) + 1 : 1;
  document.getElementById('nuevo-num').value = nextNum;

  // Sin tipo elegido todavía no hay nada que autocompletar — se limpia
  // (por si quedó algo de la vez anterior que se abrió este panel)
  _actualizarCodigoAuto();

  openPanel('panel-nuevo-inv');
}

// Se llama al cambiar el tipo en el select — recalcula el código sugerido
function _actualizarCodigoAuto() {
  const mod   = document.getElementById('nuevo-modulo').value;
  const tipo  = document.getElementById('nuevo-equipo').value;
  const codigoEl = document.getElementById('nuevo-codigo');
  const numIdentEl = document.getElementById('nuevo-numident');
  if (!tipo) {
    // Todavía no eligió un tipo — no hay nada que autocompletar (evita
    // generar un código con prefijo "OTR" o similar antes de tiempo)
    if (codigoEl) codigoEl.value = '';
    if (numIdentEl) numIdentEl.value = '';
    return;
  }
  const datos = _invDatos(mod);
  if (codigoEl) codigoEl.value = _nextCodigo(tipo, datos);
  // Herramientas / Maq. Menor / Topográfico no tienen "código", usan
  // "N° de identificación" — pero es el mismo espacio de numeración
  // compartido (ver _todosLosCodigosDelSistema), así que se autocompleta
  // igual. La persona lo puede pisar a mano si quiere otra cosa.
  if (numIdentEl && (mod === 'herramientas' || mod === 'maqmenor' || mod === 'topografico')) {
    numIdentEl.value = _nextCodigo(tipo, datos);
  }
}

async function invGuardarNuevo() {
  const mod      = document.getElementById('nuevo-modulo').value;
  const num      = document.getElementById('nuevo-num').value;
  const equipoSel = document.getElementById('nuevo-equipo').value;
  const equipoOtro = document.getElementById('nuevo-equipo-otro')?.value.trim().toUpperCase();
  const equipo   = (equipoSel === 'OTRO' && equipoOtro) ? equipoOtro : equipoSel;
  const marca    = document.getElementById('nuevo-marca').value.trim().toUpperCase();
  const modelo   = document.getElementById('nuevo-modelo').value.trim().toUpperCase();
  const estado   = document.getElementById('nuevo-estado').value;
  const ubicacion= document.getElementById('nuevo-ubicacion').value.trim().toUpperCase();
  const color    = _valorColor('nuevo-color');
  const codigo   = mod === 'generadores' ? document.getElementById('nuevo-codigo').value.trim().toUpperCase() : '';
  const potencia = mod === 'generadores' ? document.getElementById('nuevo-potencia').value.trim().toUpperCase() : '';
  const numIdent = (mod === 'herramientas' || mod === 'maqmenor' || mod === 'topografico') ? document.getElementById('nuevo-numident').value.trim().toUpperCase() : '';
  const proxCal  = mod === 'topografico' ? _invFechaDeInput(document.getElementById('nuevo-proxcal').value) : '';
  const ultCal   = mod === 'topografico' ? _invFechaDeInput(document.getElementById('nuevo-ultcal').value)  : '';

  _limpiarErrores('panel-nuevo-inv');
  let valido = true;
  if (!_campoValido('nuevo-equipo', !!equipoSel)) valido = false;
  if (!_campoValido('nuevo-equipo-otro', equipoSel !== 'OTRO' || !!equipoOtro)) valido = false;
  if (!_campoValido('nuevo-marca', !!marca)) valido = false;
  if (mod === 'generadores' && !_campoValido('nuevo-codigo', !!codigo)) valido = false;
  if (!valido) {
    toast(equipoSel ? 'Completa los campos obligatorios marcados en rojo' : 'Elige un tipo de equipo antes de guardar', 'error');
    _enfocarPrimerError('panel-nuevo-inv');
    return;
  }

  // El código/N° de identificación no puede repetirse en NINGUNA categoría
  // del inventario (ver _codigoDisponible) — sin este chequeo, alguien
  // podría escribir a mano el mismo código que ya tiene otro ítem de un
  // tipo totalmente distinto (ej. una Aspiradora con el código de un
  // Demoledor) y quedarían dos ítems indistinguibles entre sí.
  const codigoAValidar = codigo || numIdent;
  if (codigoAValidar && !_codigoDisponible(codigoAValidar)) {
    toast(`El código "${codigoAValidar}" ya está en uso por otro ítem — usa uno distinto`, 'error');
    const campoId = codigo ? 'nuevo-codigo' : 'nuevo-numident';
    _campoValido(campoId, false);
    _enfocarPrimerError('panel-nuevo-inv');
    return;
  }

  // Re-chequear N° correlativo por si se agregó otro ítem desde que se abrió el formulario
  // (evita duplicados si dos personas registran al mismo tiempo)
  const datosActuales = _invDatos(mod);
  const numFresco = datosActuales.length > 0 ? Math.max(...datosActuales.map(i => parseInt(i.num)||0)) + 1 : 1;
  let numFinal = num;
  if (parseInt(num) !== numFresco) {
    numFinal = numFresco;
    document.getElementById('nuevo-num').value = numFresco;
    toast(`Se actualizó el N° a ${numFresco} (ya se había registrado otro ítem)`, 'info');
  }

  const btn = document.querySelector('#panel-nuevo-inv .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    let sheetName, fila;
    if (mod === 'generadores') {
      // Cols: A=N° B=EQUIPO C=CODIGO D=MARCA E=MODELO F=AÑO G=COLOR H=POTENCIA I=ESTADO J=UBICACION N=OBS
      sheetName = SHEET_GENERADORES;
      fila = [numFinal, equipo, codigo, marca, modelo, '', color, potencia, estado, ubicacion, '', '', '', ''];
    } else if (mod === 'maqmenor') {
      // Cols: A=N° B=EQUIPO C=FOTO D=MARCA E=MODELO F=MOTOR G=COLOR H=ESTADO I=UBICACION J=OBS K=NUM_IDENT
      sheetName = SHEET_MAQ_MENOR;
      fila = [numFinal, equipo, '', marca, modelo, '', color, estado, ubicacion, '', numIdent];
    } else if (mod === 'topografico') {
      // Cols: A=N° B=EQUIPO C=REGISTRO D=MARCA E=MODELO F=SERIE G=COLOR H=ESTADO I=UBICACION J=PROX_CAL K=ULT_CAL L=OBS M=NUM_IDENT
      sheetName = SHEET_TOPOGRAFICO;
      fila = [numFinal, equipo, '', marca, modelo, '', color, estado, ubicacion, proxCal, ultCal, '', numIdent];
    } else {
      // Herramientas: A=N° B=EQUIPO C=REGISTRO D=MARCA E=MODELO F=MOTOR G=COLOR H=ESTADO I=UBICACION J=OBS K=NUM_SERIE
      sheetName = SHEET_HERRAMIENTAS;
      fila = [numFinal, equipo, '', marca, modelo, '', color, estado, ubicacion, '', numIdent];
    }

    await appendSheet(`'${sheetName}'!A:Z`, [fila]);
    toast('✓ Ítem agregado');
    if (btn) btnEstado(btn, 'ok');
    // Si era un tipo escrito a mano ("OTRO"), queda guardado en este
    // navegador para aparecer como opción real la próxima vez que se
    // agregue un ítem de este mismo módulo — no hace falta volver a
    // escribirlo de nuevo cada vez.
    if (equipoSel === 'OTRO' && equipoOtro) _agregarTipoCustom(mod, equipoOtro);

    // Subir foto de referencia si se seleccionó
    let newRowUsado = null;
    if (_nuevoInvFoto) {
      toast('Subiendo foto de referencia...', 'loading');
      try {
        // Obtener rowIndex del nuevo ítem (última fila del sheet)
        const datos = _invDatos(mod);
        const newRow = (datos.length > 0 ? Math.max(...datos.map(i => i.rowIndex||0)) : 1) + 1;
        newRowUsado = newRow;
        const numIdentNuevo = (mod === 'herramientas' || mod === 'maqmenor' || mod === 'topografico') ? document.getElementById('nuevo-numident')?.value.trim() : '';
        const codigoFoto = mod === 'generadores' ? (document.getElementById('nuevo-codigo')?.value || numFinal) : (numIdentNuevo || numFinal);
        const itemParaCarpeta = { codigo: mod === 'generadores' ? codigoFoto : '', numIdent: numIdentNuevo, num: numFinal, equipo, marca, modelo };
        let folderId = DRIVE_INV_FOLDER;
        try {
          const sf = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);
          folderId = await _findOrCreateFolderInv(itemParaCarpeta, sf);
        } catch(fe) { console.warn('[NUEVO FOTO] carpeta fallback'); }
        const ext = _nuevoInvFoto.name.split('.').pop() || 'jpg';
        const fileName = `REF_${codigoFoto}_${sheetName.replace(/ /g,'_')}.${ext}`;
        const result = await driveUpload('inventario', folderId, fileName, _nuevoInvFoto.mimeType, _nuevoInvFoto.b64, false);
        // Determinar columna de foto y fila real
        const colFotoNuevo = mod === 'generadores' ? 'O' : 'C';
        await writeSheet(`'${sheetName}'!${colFotoNuevo}${newRow}`, [[result.name]]);
        toast('Foto subida ✓');
      } catch(fe) { console.error('[NUEVO FOTO]', fe); }
      _nuevoInvFoto = null;
    }

    // Subir certificado de calibración si se seleccionó (solo Equipos
    // Topográficos) — mismo patrón que al editar: el nombre del archivo
    // lleva la fecha de próxima calibración, se guarda en la misma
    // carpeta de Drive del ítem, y su nombre queda en la columna N.
    if (mod === 'topografico' && _nuevoCalibDoc) {
      toast('Subiendo certificado de calibración...', 'loading');
      try {
        const datos = _invDatos(mod);
        const newRow = newRowUsado || (datos.length > 0 ? Math.max(...datos.map(i => i.rowIndex||0)) : 1) + 1;
        const numIdentNuevo = document.getElementById('nuevo-numident')?.value.trim() || numFinal;
        const itemParaCarpeta = { codigo: '', numIdent: numIdentNuevo, num: numFinal, equipo, marca, modelo };
        let folderId = DRIVE_INV_FOLDER;
        try {
          const sf = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);
          folderId = await _findOrCreateFolderInv(itemParaCarpeta, sf);
        } catch(fe) { console.warn('[CALIB DOC NUEVO] carpeta fallback'); }
        const ext = _nuevoCalibDoc.name.split('.').pop() || 'jpg';
        const fechaNombre = proxCal ? proxCal.replace(/\//g, '-') : new Date().toLocaleDateString('es-CL').replace(/\//g, '-');
        const fileName = `CALIBRACION_${numIdentNuevo}_${fechaNombre}.${ext}`;
        const result = await driveUpload('inventario', folderId, fileName, _nuevoCalibDoc.mimeType, _nuevoCalibDoc.b64, false);
        await writeSheet(`'${sheetName}'!N${newRow}`, [[result.name]]);
        toast('Certificado subido ✓');
      } catch(fe) { console.error('[CALIB DOC NUEVO]', fe); toast('Error subiendo el certificado: ' + fe.message, 'error'); }
      _nuevoCalibDoc = null;
    }

    _origClosePanel('panel-nuevo-inv'); 
    const idx = _panelStack.lastIndexOf('panel-nuevo-inv');
    if (idx !== -1) _panelStack.splice(idx, 1);
    await loadInventario();
    renderInvLista();
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Nuevo Container ───────────────────────────────────────────
function contAbrirNuevo() {
  ['cont-nuevo-ubicacion','cont-nuevo-color','cont-nuevo-equip','cont-nuevo-obs'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  _precargarColor('cont-nuevo-color', '');
  document.getElementById('cont-nuevo-tipo').value   = 'OFICINA';
  document.getElementById('cont-nuevo-estado').value = 'REGULAR';
  document.getElementById('cont-nuevo-medidas').value= '6 METROS';
  _contNuevoFoto = null;
  const fp = document.getElementById('cont-nuevo-foto-preview');
  if (fp) { fp.style.display = 'none'; fp.innerHTML = ''; }

  const nextNum = allContainers.length > 0 ? Math.max(...allContainers.map(i => parseInt(i.num)||0)) + 1 : 1;
  document.getElementById('cont-nuevo-num').value = nextNum;
  document.getElementById('cont-nuevo-codigo').value = _contSugerirCodigo();

  openPanel('panel-nuevo-cont');
}

async function contGuardarNuevo() {
  const num      = document.getElementById('cont-nuevo-num').value;
  const tipo     = document.getElementById('cont-nuevo-tipo').value;
  const medidas  = document.getElementById('cont-nuevo-medidas').value.trim().toUpperCase();
  const estado   = document.getElementById('cont-nuevo-estado').value;
  const ubicacion= document.getElementById('cont-nuevo-ubicacion').value.trim().toUpperCase();
  const color    = _valorColor('cont-nuevo-color');
  const equip    = document.getElementById('cont-nuevo-equip').value.trim();
  const obs      = document.getElementById('cont-nuevo-obs').value.trim();
  const codigo   = _contNormalizarCodigo(document.getElementById('cont-nuevo-codigo').value.replace(/\s+/g, ''));

  _limpiarErrores('panel-nuevo-cont');
  let valido = true;
  if (!_campoValido('cont-nuevo-medidas', !!medidas)) valido = false;
  if (!valido) {
    toast('Completa los campos obligatorios marcados en rojo', 'error');
    _enfocarPrimerError('panel-nuevo-cont');
    return;
  }
  const errCodN = _contCodigoRepetido(codigo, -1);
  if (errCodN) { toast(errCodN, 'error'); return; }

  // Re-chequear N° por si se agregó otro container desde que se abrió el formulario
  const numFresco = allContainers.length > 0 ? Math.max(...allContainers.map(i => parseInt(i.num)||0)) + 1 : 1;
  let numFinal = num;
  if (parseInt(num) !== numFresco) {
    numFinal = numFresco;
    document.getElementById('cont-nuevo-num').value = numFresco;
    toast(`Se actualizó el N° a ${numFresco} (ya se había registrado otro container)`, 'info');
  }

  const btn = document.querySelector('#panel-nuevo-cont .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    // Cols: A=N° B=TIPO C=FOTO D=MEDIDAS E=ESTADO F=COLOR G=UBICACION H=FECHA I=EQUIPAMIENTO J=OBS
    const fila = [numFinal, tipo, '', medidas, estado, color, ubicacion, '-', equip || '-', obs, _contCodigoParaHoja(codigo)];
    const appendRes = await appendSheet(`'${SHEET_CONTAINERS}'!A:K`, [fila]);
    toast('✓ Container agregado');
    if (btn) btnEstado(btn, 'ok');

    // Fila real donde Google Sheets confirma que quedó el container recién
    // creado (NO un cálculo adivinado en el cliente: si la lista local
    // estaba desactualizada — otro container agregado/borrado mientras
    // tenías el formulario abierto — adivinar la fila podía escribir la
    // foto encima de OTRO container ya existente).
    const newRow = (appendRes && appendRes.row) || null;

    // Subir foto de referencia si se seleccionó
    if (_contNuevoFoto) {
      if (!newRow) {
        toast('El container se creó, pero no se pudo confirmar su fila para subir la foto — edítalo y súbela de nuevo', 'error');
      } else {
      toast('Subiendo foto de referencia...', 'loading');
      try {
        let folderId = DRIVE_INV_FOLDER;
        try {
          const contFolder = await findOrCreateFolder('containers', 'Containers', DRIVE_INV_FOLDER);
          folderId = await findOrCreateFolder('containers', String(numFinal || newRow), contFolder);
        } catch(fe) {}
        const ext      = _contNuevoFoto.name.split('.').pop() || 'jpg';
        const fileName = `CONT_${numFinal}_${Date.now()}.${ext}`;
        const r = await driveUpload('containers', folderId, fileName, _contNuevoFoto.mimeType, _contNuevoFoto.b64, false);
        await writeSheet(`'${SHEET_CONTAINERS}'!C${newRow}`, [[r.name]]);
        toast('Foto subida ✓');
      } catch(fe) { console.error('[CONT NUEVO FOTO]', fe); }
      }
      _contNuevoFoto = null;
    }

    _origClosePanel('panel-nuevo-cont'); 
    const idx = _panelStack.lastIndexOf('panel-nuevo-cont');
    if (idx !== -1) _panelStack.splice(idx, 1);
    await loadInventario();
    renderContainers();
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Reparar fotos desincronizadas (solo admin) ──────────────────────────
// Bug histórico: al crear un container nuevo con foto, la fila donde se
// guardaba la foto se adivinaba en el cliente en vez de confirmarse con la
// API (ya corregido en contGuardarNuevo). Mientras existió ese bug, subir
// la foto de un container nuevo podía terminar escribiendo su nombre de
// archivo en la fila de OTRO container ya existente, pisando su foto.
//
// Como los archivos siempre se suben con el nombre "CONT_<número>_<fecha>",
// el número de container real queda codificado en el propio nombre del
// archivo en Drive — así que se puede reparar el desorden sin adivinar:
// se listan las fotos de la carpeta "Containers", se agrupan por número
// (quedándose con la más reciente si hay varias para el mismo número), y
// se reescribe la columna Foto de cada container para que apunte a SU
// propio archivo. Solo toca filas donde encuentra una coincidencia seria
// por número — si no encuentra nada para un container, lo deja como está
// y lo reporta al final para subir la foto de nuevo a mano.
async function contRepararFotos() {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (!confirm('Esto revisa la carpeta "Containers" en Drive y vuelve a vincular la foto correcta de cada container según el número que tiene en su nombre de archivo (CONT_<número>_...). Solo actualiza filas donde encuentra una coincidencia clara. ¿Continuar?')) return;

  const btns = document.querySelectorAll('[onclick="contRepararFotos()"]');
  btns.forEach(b => { b.disabled = true; b.textContent = 'Reparando...'; });

  try {
    toast('Buscando carpeta "Containers" en Drive...', 'loading');
    const folderId = await findOrCreateFolder('containers', 'Containers', DRIVE_INV_FOLDER);

    toast('Listando fotos...', 'loading');
    const q = `'${folderId}' in parents and trashed = false`;
    const data = await driveSearch('containers', q, { pageSize: 1000 });
    const files = data.files || [];

    // Agrupa por número de container, quedándose con el archivo más reciente
    // si hay varias fotos subidas a lo largo del tiempo para el mismo número.
    const porNumero = {};
    files.forEach(f => {
      const m = f.name.match(/^CONT_(\d+)_/);
      if (!m) return;
      const num = String(parseInt(m[1], 10));
      if (!porNumero[num] || new Date(f.createdTime) > new Date(porNumero[num].createdTime)) {
        porNumero[num] = f;
      }
    });

    let corregidos = 0, yaEstabanBien = 0, sinFotoEnDrive = 0;
    const corregidosDetalle = [];
    for (const it of allContainers) {
      const match = porNumero[String(parseInt(it.num, 10))];
      if (!match) { sinFotoEnDrive++; continue; }
      if (match.name === it.foto) { yaEstabanBien++; continue; }
      await writeSheet(`'${SHEET_CONTAINERS}'!C${it.rowIndex}`, [[match.name]]);
      corregidos++;
      corregidosDetalle.push(`N°${it.num}`);
    }

    toast(`✓ Reparación terminada: ${corregidos} corregidos, ${yaEstabanBien} ya estaban bien, ${sinFotoEnDrive} sin foto en Drive`);
    if (corregidos > 0) console.log('[CONT REPARAR] Corregidos:', corregidosDetalle.join(', '));
    await loadInventario();
    renderContainers();
  } catch (err) {
    toast('Error al reparar: ' + err.message, 'error');
  } finally {
    btns.forEach(b => { b.disabled = false; b.textContent = '🔧 Reparar fotos desincronizadas'; });
  }
}

// ── Migración: renombrar la carpeta de Drive de cada ítem de Maq. Menor
// o Herramientas para que use el N° de identificación en vez del N°
// normal — solo para los ítems que YA tengan el N° de identificación
// cargado. Los que todavía no lo tengan quedan con su carpeta actual
// hasta que se cargue (no hace falta correr esto de nuevo después: al
// subir una foto nueva para ese ítem, la carpeta correcta se crea sola). ──
async function invMigrarCarpetas(modulo) {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (modulo !== 'maqmenor' && modulo !== 'herramientas' && modulo !== 'topografico') {
    toast('Usa invMigrarCarpetas(\'maqmenor\'), invMigrarCarpetas(\'herramientas\') o invMigrarCarpetas(\'topografico\')', 'error');
    return;
  }
  const datos = _invDatos(modulo);
  const sheetName = modulo === 'maqmenor' ? SHEET_MAQ_MENOR : modulo === 'topografico' ? SHEET_TOPOGRAFICO : SHEET_HERRAMIENTAS;
  const conNumIdent = datos.filter(i => i.numIdent);
  if (!conNumIdent.length) { toast('Ningún ítem tiene N° de identificación cargado todavía', 'error'); return; }
  const etiqueta = modulo === 'maqmenor' ? 'Maq. Menor' : modulo === 'topografico' ? 'Equipos Topográficos' : 'Herramientas';
  if (!confirm(`Esto va a renombrar la carpeta de Drive de ${conNumIdent.length} ítem(s) de ${etiqueta} para que usen "N° de identificación (descripción)" en vez del N° normal solo. ¿Continuar?`)) return;

  try {
    toast('Buscando carpeta de ' + etiqueta + '...', 'loading');
    const sheetFolder = await findOrCreateFolder('inventario', sheetName, DRIVE_INV_FOLDER);

    let ok = 0, saltados = 0, fallidos = 0;
    for (const item of conNumIdent) {
      try {
        const nombreNuevo = _nombreCarpetaInv(item);
        // Busca por N° normal O por N° de identificación — la carpeta puede
        // estar nombrada con cualquiera de los dos, según si ya se había
        // renombrado antes (con el ajuste de "cambiar de carpeta al cambiar
        // el N° de identificación" que ya tenía la app) o no.
        const q = `'${sheetFolder}' in parents and (title contains '${_qEsc(item.num)}' or title contains '${_qEsc(item.numIdent)}') and mimeType='application/vnd.google-apps.folder' and trashed=false`;
        const data = await driveSearch('inventario', q);
        if (!data.files || !data.files.length) { saltados++; continue; } // no tenía carpeta previa (nunca subió foto)
        const folderId = data.files[0].id;
        if (data.files[0].name === nombreNuevo) { ok++; continue; } // ya estaba con el nombre correcto
        await driveRename('inventario', folderId, nombreNuevo);
        ok++;
      } catch(e) {
        console.warn('[MIGRAR CARPETAS INV] N°' + item.num, e.message);
        fallidos++;
      }
    }
    toast(`✓ Migración terminada: ${ok} renombradas, ${saltados} sin carpeta previa, ${fallidos} con error`);
    console.log(`[MIGRAR CARPETAS INV ${modulo}] renombradas=${ok} sin_carpeta=${saltados} fallidos=${fallidos}`);
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}
// subcarpeta propia por cada container (según su N°) ────────────────────
// Se ejecuta una sola vez desde la consola del navegador. No borra nada:
// mueve el archivo (le cambia de carpeta), no crea copias. Es seguro
// correrla más de una vez — si un archivo ya se movió, simplemente no lo
// vuelve a encontrar en la carpeta plana y lo salta.
async function contMigrarCarpetas() {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (!confirm('Esto va a mover cada foto de container desde la carpeta plana "Containers" a una subcarpeta propia por cada container (según su N°). No se borra ni duplica nada, solo se reordena. ¿Continuar?')) return;

  try {
    toast('Buscando carpeta "Containers"...', 'loading');
    const contFolderRoot = await findOrCreateFolder('containers', 'Containers', DRIVE_INV_FOLDER);

    let ok = 0, fallidos = 0, saltados = 0;
    for (const c of allContainers) {
      if (!c.foto) { saltados++; continue; }
      try {
        const q = `'${contFolderRoot}' in parents and title = '${_qEsc(c.foto)}' and trashed = false`;
        const data = await driveSearch('containers', q);
        if (!data.files || !data.files.length) { saltados++; continue; } // ya migrado o no está ahí
        const fileId = data.files[0].id;
        const destFolder = await findOrCreateFolder('containers', String(c.num || c.rowIndex), contFolderRoot);
        await driveMove('containers', fileId, destFolder, contFolderRoot);
        ok++;
      } catch(e) {
        console.warn('[MIGRAR CONTAINERS] N°' + c.num, e.message);
        fallidos++;
      }
    }
    toast(`✓ Migración terminada: ${ok} movidas, ${saltados} sin cambios, ${fallidos} con error`);
    console.log(`[MIGRAR CONTAINERS] movidas=${ok} sin_cambios=${saltados} fallidos=${fallidos}`);
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

// ============================================
// MOVIMIENTOS — Traslados entre obras/bodega
// Hoja MOVIMIENTOS: A=ID B=FECHA_SALIDA C=TIPO_EQUIPO D=CODIGO_EQUIPO
//   E=NOMBRE_EQUIPO F=ORIGEN G=DESTINO H=AUTORIZA I=TRASLADA J=OBS_SALIDA
//   K=REGISTRADO_POR L=GUIA_DESPACHO
// (pendiente futuro: ESTADO / FECHA_RECEPCION / RECIBE / OBS_RECEPCION)
// ============================================

let allMovimientos = [];
let _movPendienteActual = null; // item temporal mientras se llena el form de mover

// Renderiza el historial de movimientos de un equipo (por código) para insertar en su ficha
// tipoEquipo es opcional por compatibilidad, pero SIEMPRE hay que pasarlo:
// codigoEquipo por sí solo no es único entre módulos (ej. un Container N°4 y
// un Generador N°4 comparten el mismo código), así que sin filtrar también
// por tipoEquipo el historial de uno podía mostrar movimientos de otro.
function _renderHistorialMovimientos(codigoEquipo, tipoEquipo) {
  const hist = (allMovimientos || [])
    .filter(m => m.codigoEquipo === codigoEquipo && (!tipoEquipo || m.tipoEquipo === tipoEquipo))
    .sort((a,b) => b.rowIndex - a.rowIndex)
    .slice(0, 8);

  if (hist.length === 0) {
    return `
    <div class="ficha-section">
      <div class="ficha-sec-title">Historial de movimientos</div>
      ${emptyState('Sin movimientos','Este equipo no ha sido trasladado aún')}
    </div>`;
  }

  return `
    <div class="ficha-section">
      <div class="ficha-sec-title">Historial de movimientos</div>
      ${hist.map(m => {
        const recibido = m.estado === 'recibido';
        const badge = recibido
          ? `<span style="background:#dcfce7;color:#15803d;border-radius:99px;padding:1px 7px;font-size: 11.5px;font-weight:700">Recibido</span>`
          : `<span style="background:#fef3c7;color:#b45309;border-radius:99px;padding:1px 7px;font-size: 11.5px;font-weight:700">En tránsito</span>`;
        return `
        <div class="evento-card-mini">
          <div class="evento-tipo-icon"><svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 16h1M3 16V9a1 1 0 0 1 1-1h9v8M12 16h7" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 11h4l3 3v2" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/><circle cx="16" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/></svg></div>
          <div class="mant-body">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px">
              <div class="mant-title" style="margin:0">${m.origen||'—'} → ${m.destino||'—'}</div>
              ${badge}
            </div>
            <div class="mant-meta">${m.fechaSalida}${m.guiaDespacho ? ' · Guía N° ' + m.guiaDespacho : ''}</div>
            ${m.traslada ? `<div class="evento-desc">Traslada: ${m.traslada}${m.autoriza?' · Autoriza: '+m.autoriza:''}</div>` : ''}
            ${m.obsSalida ? `<div class="evento-desc"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M6 2h9l3 3v17H6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h6M9 15h6M9 7h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg> ${m.obsSalida}</div>` : ''}
            ${recibido ? `<div class="evento-desc" style="color:#15803d"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg> Recibido el ${m.fechaRecepcion} por ${m.recibe}</div>` : ''}
          </div>
        </div>`;
      }).join('')}
    </div>`;
}

// Carga todos los movimientos (se usa para historial)
async function loadMovimientos() {
  try {
    const rows = await fetchSheet(`'${SHEET_MOVIMIENTOS}'!A2:Q2000`);
    allMovimientos = (rows || []).map((r, i) => ({
      rowIndex: i + 2,
      id: r[0] || '',
      fechaSalida: r[1] || '',
      tipoEquipo: r[2] || '',
      codigoEquipo: r[3] || '',
      nombreEquipo: r[4] || '',
      origen: r[5] || '',
      destino: r[6] || '',
      autoriza: r[7] || '',
      traslada: r[8] || '',
      obsSalida: r[9] || '',
      registradoPor: r[10] || '',
      guiaDespacho: r[11] || '',
      estado: r[12] || 'en_transito',       // M=ESTADO (vacío = en tránsito por compatibilidad)
      fechaRecepcion: r[13] || '',           // N=FECHA_RECEPCION
      recibe: r[14] || '',                   // O=RECIBE
      obsRecepcion: r[15] || '',             // P=OBS_RECEPCION
      fotoRecepcion: r[16] || '',            // Q=FOTO_RECEPCION
    }));
  } catch (e) {
    console.warn('[MOV] Hoja MOVIMIENTOS no encontrada, se creará al guardar el primer movimiento');
    allMovimientos = [];
  }
}

// ── Abrir panel "Mover" desde Inventario (Generadores/MaqMenor/Herramientas) ──
function abrirMoverInv() {
  if (!invItem) return;
  const nombre = [invItem.marca, invItem.modelo].filter(Boolean).join(' ') || invItem.equipo;
  _abrirPanelMover({
    tipoEquipo: invItem._modulo === 'generadores' ? 'Generador'
              : invItem._modulo === 'maqmenor' ? 'Maq. Menor' : invItem._modulo === 'topografico' ? 'Equipo Topográfico' : 'Herramienta',
    codigoEquipo: invItem.codigo || invItem.numIdent || String(invItem.num || invItem.rowIndex),
    nombreEquipo: nombre,
    ubicacionActual: invItem.ubicacion || '',
    rowIndex: invItem.rowIndex,
    onGuardar: 'inv',
  });
}

// ── Abrir panel "Mover" desde Containers ──
function abrirMoverCont() {
  if (!contItem) return;
  _abrirPanelMover({
    tipoEquipo: 'Container',
    codigoEquipo: String(contItem.num || contItem.rowIndex),
    nombreEquipo: `N° ${contItem.num} · ${contItem.tipo || 'Container'}`,
    ubicacionActual: contItem.ubicacion || '',
    rowIndex: contItem.rowIndex,
    onGuardar: 'cont',
  });
}

function _abrirPanelMover(data) {
  _movPendienteActual = data;
  document.getElementById('mov-tipo-equipo').value = data.tipoEquipo;
  document.getElementById('mov-codigo-equipo').value = data.codigoEquipo;
  document.getElementById('mov-row-index').value = data.rowIndex;
  document.getElementById('mov-nombre-equipo').textContent = `${data.tipoEquipo} — ${data.nombreEquipo}`;
  document.getElementById('mov-origen').value = data.ubicacionActual || '';
  document.getElementById('mov-origen').style.display = '';
  document.getElementById('mov-origen-andamios').style.display = 'none';
  document.getElementById('mov-cantidad-grupo').style.display = 'none';
  document.getElementById('mov-destino').value = '';
  document.getElementById('mov-fecha').value = new Date().toISOString().slice(0,10);
  document.getElementById('mov-guia').value = '';
  document.getElementById('mov-autoriza').value = '';
  document.getElementById('mov-traslada').value = '';
  document.getElementById('mov-obs-salida').value = '';
  openPanel('panel-mover');
}

// ── Abrir panel "Mover" desde Andamios (traslado de cantidad entre ubicaciones) ──
async function abrirMoverAndamios(rowIndex) {
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  if (!it) return;
  _movPendienteActual = { tipoEquipo: 'Andamios', codigoEquipo: it.tipo, rowIndex, nombreEquipo: it.tipo };

  document.getElementById('mov-tipo-equipo').value = 'Andamios';
  document.getElementById('mov-codigo-equipo').value = it.tipo;
  document.getElementById('mov-row-index').value = rowIndex;
  document.getElementById('mov-nombre-equipo').textContent = `Andamios — ${it.tipo}`;
  document.getElementById('mov-destino').value = '';
  document.getElementById('mov-fecha').value = new Date().toISOString().slice(0,10);
  document.getElementById('mov-guia').value = '';
  document.getElementById('mov-autoriza').value = '';
  document.getElementById('mov-traslada').value = '';
  document.getElementById('mov-obs-salida').value = '';

  // Origen: select con las ubicaciones que hoy tienen stock de esta pieza
  // (en vez del campo de texto libre que usan los demás módulos)
  document.getElementById('mov-origen').style.display = 'none';
  const selOrigen = document.getElementById('mov-origen-andamios');
  selOrigen.style.display = '';
  selOrigen.innerHTML = '<option value="">Cargando...</option>';
  document.getElementById('mov-cantidad-grupo').style.display = '';
  document.getElementById('mov-cantidad').value = '';

  openPanel('panel-mover');

  try {
    const rows = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
    const propias = (rows || [])
      .filter(r => parseInt(r[0], 10) === rowIndex && (parseInt(r[3], 10) || 0) > 0)
      .map(r => ({ ubicacion: (r[2] || '').toString().trim(), cantidad: parseInt(r[3], 10) || 0 }))
      .filter(u => u.ubicacion);

    selOrigen.innerHTML = propias.length
      ? propias.map(u => `<option value="${u.ubicacion}">${u.ubicacion} (${u.cantidad} disponibles)</option>`).join('')
      : '<option value="">Sin stock en ninguna ubicación</option>';

    // Sugerencias de destino: todas las ubicaciones ya usadas en cualquier pieza
    const todasLasUbic = new Set((rows || []).map(r => (r[2] || '').toString().trim()).filter(Boolean));
    const dl = document.getElementById('mov-destino-sugeridas');
    if (dl) dl.innerHTML = [...todasLasUbic].sort().map(u => `<option value="${u}">`).join('');
  } catch (e) {
    selOrigen.innerHTML = '<option value="">Error al cargar ubicaciones</option>';
    toast('No se pudieron cargar las ubicaciones: ' + e.message, 'error');
  }
}

async function invGuardarMovimiento() {
  const tipoEquipo   = document.getElementById('mov-tipo-equipo').value;
  const esAndamios   = tipoEquipo === 'Andamios';
  const codigoEquipo = document.getElementById('mov-codigo-equipo').value;
  const rowIndex     = document.getElementById('mov-row-index').value;
  const nombreEquipo = _movPendienteActual ? _movPendienteActual.nombreEquipo : '';
  const origen   = (esAndamios ? document.getElementById('mov-origen-andamios').value : document.getElementById('mov-origen').value).trim();
  const destino  = document.getElementById('mov-destino').value.trim();
  const cantidad = esAndamios ? (parseInt(document.getElementById('mov-cantidad').value, 10) || 0) : null;
  const fecha    = document.getElementById('mov-fecha').value;
  const guia     = document.getElementById('mov-guia').value.trim();
  const autoriza = document.getElementById('mov-autoriza').value.trim();
  const traslada = document.getElementById('mov-traslada').value.trim();
  const obs      = document.getElementById('mov-obs-salida').value.trim();

  if (!fecha) { toast('La fecha del movimiento es obligatoria', 'error'); document.getElementById('mov-fecha').focus(); return; }
  if (!destino) { toast('Completa el destino', 'error'); return; }
  if (esAndamios) {
    if (!origen) { toast('No hay ubicación de origen con stock', 'error'); return; }
    if (origen.toLowerCase() === destino.toLowerCase()) { toast('El origen y el destino no pueden ser el mismo', 'error'); return; }
    if (cantidad <= 0) { toast('Ingresa una cantidad a trasladar mayor a 0', 'error'); document.getElementById('mov-cantidad').focus(); return; }
  }

  const btn = document.querySelector('#panel-mover .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');
    const idMov = 'MOV-' + Date.now();
    const registradoPor = (typeof userEmail !== 'undefined' && userEmail) ? userEmail : '';
    const nombreParaRegistro = esAndamios ? `${cantidad} x ${nombreEquipo}` : nombreEquipo;

    // A=ID B=FECHA_SALIDA C=TIPO D=CODIGO E=NOMBRE F=ORIGEN G=DESTINO H=AUTORIZA
    // I=TRASLADA J=OBS_SALIDA K=REGISTRADO_POR L=GUIA_DESPACHO M=ESTADO
    await appendSheet(`'${SHEET_MOVIMIENTOS}'!A:M`, [[
      idMov, fechaFmt, tipoEquipo, codigoEquipo, nombreParaRegistro,
      origen, destino, autoriza, traslada, obs,
      registradoPor, guia, esAndamios ? 'recibido' : 'en_transito'
    ]]);

    // Actualizar ubicación actual del equipo de inmediato
    if (esAndamios) {
      // Andamios es por cantidad, no un ítem único — el traslado real
      // (restar del origen, sumar en el destino) lo hace el Apps Script,
      // con la misma validación de stock que ya tiene el panel dedicado.
      await _andEscrituraRemota('and_mover_ubicacion', { row: rowIndex, origen, destino, cantidad });
    } else if (_movPendienteActual && _movPendienteActual.onGuardar === 'inv' && invItem) {
      let col = null;
      if (invItem._modulo === 'generadores') col = 'J';
      else if (invItem._modulo === 'maqmenor') col = 'I';
      else if (invItem._modulo === 'herramientas') col = 'I';
      else if (invItem._modulo === 'topografico') col = 'I';
      const sheetName = invItem._modulo === 'generadores' ? SHEET_GENERADORES
                       : invItem._modulo === 'maqmenor' ? SHEET_MAQ_MENOR
                       : invItem._modulo === 'topografico' ? SHEET_TOPOGRAFICO : SHEET_HERRAMIENTAS;
      if (col) await writeSheet(`'${sheetName}'!${col}${rowIndex}`, [[destino]]);
    } else if (_movPendienteActual && _movPendienteActual.onGuardar === 'cont') {
      await writeSheet(`'${SHEET_CONTAINERS}'!G${rowIndex}`, [[destino]]);
    }
    // Nota: para Flota YA NO se actualiza acá la ubicación de la
    // MAQUINARIA — ahora se actualiza sola vía GPS (ver
    // sincronizarUbicacionDesdeGPS en el Apps Script). Registrar un
    // movimiento de un vehículo sigue dejando el registro en el
    // historial de Movimientos como siempre, solo que ya no pisa la
    // ubicación a mano — evita que quede desactualizada si el GPS ya la
    // había corregido, o que un movimiento cargado con demora pise por
    // error una ubicación más reciente que ya puso el GPS.

    toast('✓ Movimiento registrado');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-mover');
    const idx = _panelStack.lastIndexOf('panel-mover');
    if (idx !== -1) _panelStack.splice(idx, 1);

    await loadInventario();
    await loadMovimientos();
    if (esAndamios) await andCargar();
    if (_movPendienteActual && _movPendienteActual.onGuardar === 'cont') renderContainers();
    if (_movPendienteActual && _movPendienteActual.onGuardar === 'flota' && typeof loadData === 'function') {
      await loadData(true);
    }
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Abrir Flota (Maquinaria) — definida aquí porque reutiliza panel-mover ──
function abrirMoverFlota(patente) {
  const eq = (typeof allEquipos !== 'undefined' ? allEquipos : []).find(x => x.patente === patente);
  if (!eq) return;
  _abrirPanelMover({
    tipoEquipo: 'Maquinaria',
    codigoEquipo: eq.patente,
    nombreEquipo: [eq.marca, eq.modelo].filter(Boolean).join(' ') || eq.equipo,
    ubicacionActual: eq.ubicacion || '',
    rowIndex: eq.rowIndex,
    onGuardar: 'flota',
  });
}


// ============================================
// SELECCIÓN MÚLTIPLE — Mover varios ítems a la vez
// ============================================

// ── Inventario (Generadores/MaqMenor/Herramientas) ──
function invToggleModoSeleccion() {
  _invModoSeleccion = !_invModoSeleccion;
  if (!_invModoSeleccion) _invSeleccion.clear();
  const btn = document.getElementById('inv-btn-seleccionar');
  if (btn) btn.textContent = _invModoSeleccion ? '✕ Cancelar' : '☑️ Seleccionar';
  _invActualizarBarraSeleccion();
  renderInvLista();
}

function invCancelarSeleccion() {
  _invModoSeleccion = false;
  _invSeleccion.clear();
  const btn = document.getElementById('inv-btn-seleccionar');
  if (btn) btn.textContent = '☑️ Seleccionar';
  _invActualizarBarraSeleccion();
  renderInvLista();
}

function invToggleItemSeleccion(modulo, rowIndex) {
  const key = `${modulo}:${rowIndex}`;
  if (_invSeleccion.has(key)) _invSeleccion.delete(key);
  else _invSeleccion.add(key);
  _invActualizarBarraSeleccion();
  renderInvLista();
}

function _invActualizarBarraSeleccion() {
  const bar = document.getElementById('inv-sel-bar');
  const count = document.getElementById('inv-sel-count');
  if (!bar) return;
  if (_invModoSeleccion && _invSeleccion.size > 0) {
    bar.classList.remove('hidden');
    if (count) count.textContent = `${_invSeleccion.size} seleccionado${_invSeleccion.size>1?'s':''}`;
  } else {
    bar.classList.add('hidden');
  }
}

// ── Containers ──
function contToggleModoSeleccion() {
  _contModoSeleccion = !_contModoSeleccion;
  if (!_contModoSeleccion) _contSeleccion.clear();
  const btn = document.getElementById('cont-btn-seleccionar');
  if (btn) btn.textContent = _contModoSeleccion ? '✕ Cancelar' : '☑️ Seleccionar';
  _contActualizarBarraSeleccion();
  renderContainers();
}

function contCancelarSeleccion() {
  _contModoSeleccion = false;
  _contSeleccion.clear();
  const btn = document.getElementById('cont-btn-seleccionar');
  if (btn) btn.textContent = '☑️ Seleccionar';
  _contActualizarBarraSeleccion();
  renderContainers();
}

function contToggleItemSeleccion(rowIndex) {
  const key = `cont:${rowIndex}`;
  if (_contSeleccion.has(key)) _contSeleccion.delete(key);
  else _contSeleccion.add(key);
  _contActualizarBarraSeleccion();
  renderContainers();
}

function _contActualizarBarraSeleccion() {
  const bar = document.getElementById('cont-sel-bar');
  const count = document.getElementById('cont-sel-count');
  if (!bar) return;
  if (_contModoSeleccion && _contSeleccion.size > 0) {
    bar.classList.remove('hidden');
    if (count) count.textContent = `${_contSeleccion.size} seleccionado${_contSeleccion.size>1?'s':''}`;
  } else {
    bar.classList.add('hidden');
  }
}

// ── Abrir panel de mover selección (Inventario) ──
function abrirMoverSeleccionInv() {
  _movMultiItems = [];
  _movMultiOverrides = {};
  _invSeleccion.forEach(key => {
    const [modulo, rowIndexStr] = key.split(':');
    const rowIndex = parseInt(rowIndexStr);
    const datos = _invDatos(modulo);
    const item = datos.find(d => d.rowIndex === rowIndex);
    if (!item) return;
    const nombre = [item.marca, item.modelo].filter(Boolean).join(' ') || item.equipo;
    _movMultiItems.push({
      key, modulo, rowIndex,
      tipoEquipo: modulo === 'generadores' ? 'Generador' : modulo === 'maqmenor' ? 'Maq. Menor' : modulo === 'topografico' ? 'Equipo Topográfico' : 'Herramienta',
      codigoEquipo: item.codigo || item.numIdent || String(item.num || item.rowIndex),
      nombreEquipo: nombre,
      ubicacionActual: item.ubicacion || '',
    });
  });
  _abrirPanelMoverMulti();
}

// ── Abrir panel de mover selección (Containers) ──
function abrirMoverSeleccionCont() {
  _movMultiItems = [];
  _movMultiOverrides = {};
  _contSeleccion.forEach(key => {
    const rowIndex = parseInt(key.split(':')[1]);
    const item = allContainers.find(c => c.rowIndex === rowIndex);
    if (!item) return;
    _movMultiItems.push({
      key, modulo: 'cont', rowIndex,
      tipoEquipo: 'Container',
      codigoEquipo: item.codigo || String(item.num || item.rowIndex),
      nombreEquipo: _contNombre(item),
      ubicacionActual: item.ubicacion || '',
    });
  });
  _abrirPanelMoverMulti();
}

function _abrirPanelMoverMulti() {
  if (_movMultiItems.length === 0) { toast('No hay ítems seleccionados', 'error'); return; }
  // Origen por defecto: si todos comparten la misma ubicación, se usa esa; si no, queda vacío
  const ubicaciones = new Set(_movMultiItems.map(i => i.ubicacionActual));
  document.getElementById('movm-origen').value = ubicaciones.size === 1 ? _movMultiItems[0].ubicacionActual : '';
  document.getElementById('movm-destino').value = '';
  document.getElementById('movm-fecha').value = new Date().toISOString().slice(0,10);
  document.getElementById('movm-guia').value = '';
  document.getElementById('movm-autoriza').value = '';
  document.getElementById('movm-traslada').value = '';
  document.getElementById('movm-obs-salida').value = '';
  document.getElementById('movm-items-titulo').textContent = `Ítems seleccionados (${_movMultiItems.length})`;
  _movMultiRefrescarLista();
  openPanel('panel-mover-multi');
}

function _movMultiRefrescarLista() {
  const destinoGeneral = document.getElementById('movm-destino') ? document.getElementById('movm-destino').value.trim() : '';
  const cont = document.getElementById('movm-items-lista');
  if (!cont) return;
  cont.innerHTML = _movMultiItems.map((item, idx) => {
    const ov = _movMultiOverrides[item.key];
    const destinoMostrado = (ov && ov.destino) ? ov.destino : (destinoGeneral || '—');
    const personalizado = !!(ov && (ov.destino || ov.guia || ov.obs));
    return `<div class="movm-item-card" onclick="abrirOverrideItemMulti(${idx})">
      <div>
        <div class="movm-item-title">${item.tipoEquipo} — ${item.nombreEquipo}</div>
        <div class="movm-item-sub">→ ${destinoMostrado}${personalizado ? ' (personalizado)' : ''}</div>
      </div>
      <button type="button" class="btn-detalle-mini" title="Ver detalles y fotos" onclick="event.stopPropagation();movhVerDetalle('${item.modulo}',${item.rowIndex})">
        <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/><path d="M12 11v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="8" r="1" fill="currentColor"/></svg>
      </button>
      <span style="color:#94a3b8"><svg viewBox="0 0 24 24" fill="none" style="width:14px;height:14px"><path d="M4 20l1-4 11-11 3 3-11 11Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 7l3 3" stroke="currentColor" stroke-width="1.7"/></svg></span>
    </div>`;
  }).join('');
}

// ── Agregar más ítems a una selección múltiple ya en curso ─────
// Se abre ENCIMA de panel-mover-multi (sin cerrarlo), así que todo lo ya
// escrito en el formulario (origen, destino, fecha, guía, etc.) y los ítems
// ya elegidos se mantienen intactos — no hace falta cancelar ni volver atrás.
let _agregarMultiSeleccion = new Set();

function abrirAgregarItemsMulti() {
  _agregarMultiSeleccion = new Set();
  const buscador = document.getElementById('agregarmulti-search');
  if (buscador) buscador.value = '';
  agregarItemsMultiRenderLista();
  openPanel('panel-agregar-items-multi');
}

function agregarItemsMultiToggle(key) {
  if (_agregarMultiSeleccion.has(key)) _agregarMultiSeleccion.delete(key);
  else _agregarMultiSeleccion.add(key);
  agregarItemsMultiRenderLista();
}

function agregarItemsMultiRenderLista() {
  const yaElegidos = new Set(_movMultiItems.map(i => i.key));
  const searchEl = document.getElementById('agregarmulti-search');
  const txt = searchEl ? searchEl.value.toLowerCase() : '';

  let items = _movhTodosLosItems().filter(i => !yaElegidos.has(i.key));
  if (txt) {
    items = items.filter(i => (i.nombreEquipo + i.codigoEquipo + i.ubicacionActual + i.tipoEquipo).toLowerCase().includes(txt));
  }
  items.sort((a, b) => a.nombreEquipo.localeCompare(b.nombreEquipo, 'es'));

  const html = items.map(item => {
    const checked = _agregarMultiSeleccion.has(item.key);
    return `<div class="card" onclick="agregarItemsMultiToggle('${item.key}')">
      <div class="card-checkbox movh-checkbox ${checked ? 'checked' : ''}">${checked ? '✓' : ''}</div>
      <div class="card-icon">${item.icon}</div>
      <div class="card-body">
        <div class="card-title">${item.nombreEquipo}</div>
        <div class="card-sub">${item.tipoEquipo} · ${item.codigoEquipo}</div>
      </div>
      <div class="card-right">
        <span style="font-size: 12.5px;color:#aaa">${item.ubicacionActual || '—'}</span>
      </div>
    </div>`;
  }).join('') || emptyState('Sin resultados', yaElegidos.size > 0 ? 'Ya agregaste todo lo que coincide con la búsqueda' : 'Prueba con otro filtro o búsqueda');

  const cont = document.getElementById('agregarmulti-lista');
  if (cont) cont.innerHTML = html;
  _actualizarContadorBuscador('agregarmulti-search', items.length);
}

function agregarItemsMultiConfirmar() {
  if (_agregarMultiSeleccion.size === 0) { toast('No elegiste ningún ítem', 'error'); return; }
  const todos = _movhTodosLosItems();
  let agregados = 0;
  _agregarMultiSeleccion.forEach(key => {
    const item = todos.find(i => i.key === key);
    if (item && !_movMultiItems.some(i => i.key === key)) {
      _movMultiItems.push(item);
      agregados++;
    }
  });

  _origClosePanel('panel-agregar-items-multi');
  const idx = _panelStack.lastIndexOf('panel-agregar-items-multi');
  if (idx !== -1) _panelStack.splice(idx, 1);

  document.getElementById('movm-items-titulo').textContent = `Ítems seleccionados (${_movMultiItems.length})`;
  _movMultiRefrescarLista();
  toast(`${agregados} ítem${agregados === 1 ? '' : 's'} agregado${agregados === 1 ? '' : 's'} ✓`);
}

function abrirOverrideItemMulti(idx) {
  const item = _movMultiItems[idx];
  if (!item) return;
  document.getElementById('movmi-idx').value = idx;
  document.getElementById('movmi-nombre').textContent = `${item.tipoEquipo} — ${item.nombreEquipo}`;
  const ov = _movMultiOverrides[item.key] || {};
  document.getElementById('movmi-destino').value = ov.destino || '';
  document.getElementById('movmi-guia').value = ov.guia || '';
  document.getElementById('movmi-obs').value = ov.obs || '';
  openPanel('panel-mover-multi-item');
}

function guardarOverrideItemMulti() {
  const idx = parseInt(document.getElementById('movmi-idx').value);
  const item = _movMultiItems[idx];
  if (!item) return;
  const destino = document.getElementById('movmi-destino').value.trim();
  const guia = document.getElementById('movmi-guia').value.trim();
  const obs = document.getElementById('movmi-obs').value.trim();
  if (destino || guia || obs) {
    _movMultiOverrides[item.key] = { destino, guia, obs };
  } else {
    delete _movMultiOverrides[item.key];
  }
  _origClosePanel('panel-mover-multi-item');
  const idx2 = _panelStack.lastIndexOf('panel-mover-multi-item');
  if (idx2 !== -1) _panelStack.splice(idx2, 1);
  _movMultiRefrescarLista();
}

function quitarItemDeSeleccionMulti() {
  const idx = parseInt(document.getElementById('movmi-idx').value);
  const item = _movMultiItems[idx];
  if (!item) return;
  _movMultiItems.splice(idx, 1);
  delete _movMultiOverrides[item.key];
  // También desmarcar de la selección original (sea cual sea su origen)
  if (item.modulo === 'cont') _contSeleccion.delete(item.key);
  else if (item.modulo !== 'flota') _invSeleccion.delete(item.key);
  if (typeof movhSeleccion !== 'undefined') movhSeleccion.delete(item.key);

  _origClosePanel('panel-mover-multi-item');
  const idx2 = _panelStack.lastIndexOf('panel-mover-multi-item');
  if (idx2 !== -1) _panelStack.splice(idx2, 1);

  if (_movMultiItems.length === 0) {
    toast('Selección vacía');
    _origClosePanel('panel-mover-multi');
    const idx3 = _panelStack.lastIndexOf('panel-mover-multi');
    if (idx3 !== -1) _panelStack.splice(idx3, 1);
    return;
  }
  document.getElementById('movm-items-titulo').textContent = `Ítems seleccionados (${_movMultiItems.length})`;
  _movMultiRefrescarLista();
}

async function guardarMovimientoMulti() {
  const origenGeneral   = document.getElementById('movm-origen').value.trim();
  const destinoGeneral  = document.getElementById('movm-destino').value.trim();
  const fecha            = document.getElementById('movm-fecha').value;
  const guiaGeneral       = document.getElementById('movm-guia').value.trim();
  const autoriza          = document.getElementById('movm-autoriza').value.trim();
  const traslada           = document.getElementById('movm-traslada').value.trim();
  const obsGeneral        = document.getElementById('movm-obs-salida').value.trim();

  if (!fecha) { toast('La fecha del movimiento es obligatoria', 'error'); document.getElementById('movm-fecha').focus(); return; }
  if (!destinoGeneral) { toast('Completa el destino general', 'error'); return; }
  if (_movMultiItems.length === 0) { toast('No hay ítems seleccionados', 'error'); return; }

  const btn = document.querySelector('#panel-mover-multi .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');
    const registradoPor = (typeof userEmail !== 'undefined' && userEmail) ? userEmail : '';

    const filas = [];
    const writes = [];
    // Un solo timestamp compartido para todo el lote (antes se generaba uno
    // por ítem dentro del bucle, así que ni siquiera quedaban con un ID en
    // común de forma confiable). Con esto, todas las filas de este mismo
    // movimiento múltiple quedan identificables como "un mismo lote" —
    // necesario para poder confirmar la recepción de todas juntas.
    const batchId = Date.now();

    for (const item of _movMultiItems) {
      const ov = _movMultiOverrides[item.key] || {};
      const destino = ov.destino || destinoGeneral;
      const guia = ov.guia || guiaGeneral;
      const obs = ov.obs || obsGeneral;
      const idMov = 'MOV-' + batchId + '-' + item.rowIndex;

      filas.push([
        // Antes acá siempre quedaba '' (vacío): eso hacía que este movimiento
        // nunca apareciera en el historial propio del equipo, porque ese
        // historial filtra comparando el código exacto.
        idMov, fechaFmt, item.tipoEquipo, item.codigoEquipo || '', item.nombreEquipo,
        origenGeneral || item.ubicacionActual, destino, autoriza, traslada, obs,
        registradoPor, guia, 'en_transito'
      ]);

      // Actualizar ubicación en la hoja correspondiente (Flota queda
      // afuera a propósito: su ubicación ahora la actualiza sola el GPS,
      // ver comentario en guardarMovimiento())
      if (item.modulo === 'cont') {
        writes.push(writeSheet(`'${SHEET_CONTAINERS}'!G${item.rowIndex}`, [[destino]]));
      } else if (item.modulo === 'flota') {
        // sin escritura acá a propósito
      } else {
        let col = item.modulo === 'generadores' ? 'J' : 'I';
        const sheetName = item.modulo === 'generadores' ? SHEET_GENERADORES
                         : item.modulo === 'maqmenor' ? SHEET_MAQ_MENOR
                         : item.modulo === 'topografico' ? SHEET_TOPOGRAFICO : SHEET_HERRAMIENTAS;
        writes.push(writeSheet(`'${sheetName}'!${col}${item.rowIndex}`, [[destino]]));
      }
    }

    await appendSheet(`'${SHEET_MOVIMIENTOS}'!A:M`, filas);
    await Promise.all(writes);

    toast(`✓ ${filas.length} movimientos registrados`);
    if (btn) btnEstado(btn, 'ok');

    _origClosePanel('panel-mover-multi');
    const idx = _panelStack.lastIndexOf('panel-mover-multi');
    if (idx !== -1) _panelStack.splice(idx, 1);

    // Salir de modo selección y refrescar todo — las recargas ahora
    // corren en SEGUNDO PLANO en vez de bloquear acá: antes esto eran 3
    // recargas completas SEGUIDAS (Inventario, Movimientos, Flota) antes
    // de que el panel terminara de cerrarse de verdad — con equipos de
    // varios módulos mezclados en un mismo lote, esa espera se sentía
    // larga. Cada módulo se vuelve a dibujar solo apenas su propia
    // recarga de fondo termina.
    invCancelarSeleccion();
    contCancelarSeleccion();
    movhCancelarSeleccion();
    renderContainers();
    movhRenderLista();
    movhRenderHistorial();

    loadInventario().then(() => { renderContainers(); }).catch(e => console.warn('[MULTI] Recarga Inventario falló:', e.message));
    loadMovimientos().then(() => { movhRenderLista(); movhRenderHistorial(); }).catch(e => console.warn('[MULTI] Recarga Movimientos falló:', e.message));
    if (typeof loadData === 'function') loadData(true).catch(e => console.warn('[MULTI] Recarga Flota falló:', e.message));
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ============================================
// MÓDULO MOVIMIENTOS — vista centralizada
// Lista equipos de TODOS los tipos (flota, generadores, maq. menor,
// herramientas, containers) en un solo lugar para registrar traslados,
// más una pestaña de Historial. Reemplaza los botones "Registrar
// movimiento" que antes vivían dentro de cada ficha individual.
// ============================================

let movhTab = 'registrar';
let movhFiltroTipo = 'todos';
let movhSeleccion = new Set(); // claves "modulo:rowIndex"

function movhInit() {
  movhTab = 'registrar';
  movhFiltroTipo = 'todos';
  movhSeleccion.clear();
  document.querySelectorAll('.movh-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'registrar'));
  document.querySelectorAll('.movh-chip').forEach(c => c.classList.toggle('active', c.dataset.tipo === 'todos'));
  document.getElementById('movh-vista-registrar').classList.remove('hidden');
  document.getElementById('movh-vista-pendientes').classList.add('hidden');
  document.getElementById('movh-vista-historial').classList.add('hidden');
  const dtList = document.getElementById('movh-dt-list-wrap');
  const dtPend = document.getElementById('movh-dt-pendientes-wrap');
  const dtHist = document.getElementById('movh-dt-historial-wrap');
  if (dtList) dtList.classList.remove('hidden');
  if (dtPend) dtPend.classList.add('hidden');
  if (dtHist) dtHist.classList.add('hidden');
  const dtTitulo = document.getElementById('movh-dt-titulo');
  if (dtTitulo) dtTitulo.textContent = 'Registrar movimiento';
  const dtSearchWrap = document.getElementById('movh-dt-search-wrap');
  const dtChips = document.getElementById('movh-dt-chips');
  if (dtSearchWrap) dtSearchWrap.style.display = '';
  if (dtChips) dtChips.style.display = 'flex';
  _movhActivarDesktop();
  movhRenderLista();
  movhRenderPendientes();
  movhRenderHistorial();
}

// Activa el layout desktop (sidebar + área central) o el móvil según el ancho de ventana
function _movhActivarDesktop() {
  const esDesktop = window.innerWidth >= 900;
  const sidebar = document.getElementById('movh-desktop-sidebar');
  const content = document.getElementById('movh-desktop-content');
  if (sidebar) sidebar.style.display = esDesktop ? 'flex' : 'none';
  if (content) content.style.display = esDesktop ? 'flex' : 'none';
}

function movhSetTab(tab) {
  movhTab = tab;
  document.querySelectorAll('.movh-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === tab));
  document.getElementById('movh-vista-registrar').classList.toggle('hidden', tab !== 'registrar');
  document.getElementById('movh-vista-pendientes').classList.toggle('hidden', tab !== 'pendientes');
  document.getElementById('movh-vista-historial').classList.toggle('hidden', tab !== 'historial');
  const dtList = document.getElementById('movh-dt-list-wrap');
  const dtPend = document.getElementById('movh-dt-pendientes-wrap');
  const dtHist = document.getElementById('movh-dt-historial-wrap');
  const dtTitulo = document.getElementById('movh-dt-titulo');
  const dtSearchWrap = document.getElementById('movh-dt-search-wrap');
  const dtChips = document.getElementById('movh-dt-chips');
  if (dtList) dtList.classList.toggle('hidden', tab !== 'registrar');
  if (dtPend) dtPend.classList.toggle('hidden', tab !== 'pendientes');
  if (dtHist) dtHist.classList.toggle('hidden', tab !== 'historial');
  const titulos = { registrar: 'Registrar movimiento', pendientes: 'Pendientes de recepción', historial: 'Historial de movimientos' };
  if (dtTitulo) dtTitulo.textContent = titulos[tab] || '';
  if (dtSearchWrap) dtSearchWrap.style.display = tab === 'registrar' ? '' : 'none';
  if (dtChips) dtChips.style.display = tab === 'registrar' ? 'flex' : 'none';
  if (tab === 'pendientes') movhRenderPendientes();
  if (tab === 'historial') movhRenderHistorial();
}

function movhSetFiltroTipo(tipo) {
  movhFiltroTipo = tipo;
  document.querySelectorAll('.movh-chip').forEach(c => c.classList.toggle('active', c.dataset.tipo === tipo));
  movhRenderLista();
}

// Sincroniza búsqueda desktop → móvil (movhRenderLista lee movh-search)
function movhSyncSearch() {
  const dtInput = document.getElementById('movh-dt-search');
  const mobInput = document.getElementById('movh-search');
  if (dtInput && mobInput) mobInput.value = dtInput.value;
  movhRenderLista();
}

// Construye la lista unificada de equipos (todos los módulos) con su ubicación actual
function _movhTodosLosItems() {
  const items = [];
  (typeof allEquipos !== 'undefined' ? allEquipos : []).forEach(e => {
    const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' ');
    items.push({
      key: `flota:${e.rowIndex}`, modulo: 'flota', rowIndex: e.rowIndex,
      tipoEquipo: 'Maquinaria',
      codigoEquipo: e.patente,
      nombreEquipo: [e.equipo, marcaModelo].filter(Boolean).join(' — ') || e.patente,
      ubicacionActual: e.ubicacion || '',
      icon: iconoEquipo(e.equipo),
    });
  });
  (typeof allGeneradores !== 'undefined' ? allGeneradores : []).forEach(e => {
    const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' ');
    items.push({
      key: `generadores:${e.rowIndex}`, modulo: 'generadores', rowIndex: e.rowIndex,
      tipoEquipo: 'Generador',
      codigoEquipo: e.codigo || e.numIdent || String(e.num || e.rowIndex),
      nombreEquipo: [e.equipo, marcaModelo].filter(Boolean).join(' — ') || 'Generador',
      ubicacionActual: e.ubicacion || '',
      icon: invIcono(e.equipo),
    });
  });
  (typeof allMaqMenor !== 'undefined' ? allMaqMenor : []).forEach(e => {
    const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' ');
    items.push({
      key: `maqmenor:${e.rowIndex}`, modulo: 'maqmenor', rowIndex: e.rowIndex,
      tipoEquipo: 'Maq. Menor',
      codigoEquipo: e.codigo || e.numIdent || String(e.num || e.rowIndex),
      nombreEquipo: [e.equipo, marcaModelo].filter(Boolean).join(' — ') || 'Maq. Menor',
      ubicacionActual: e.ubicacion || '',
      icon: invIcono(e.equipo),
    });
  });
  (typeof allHerramientas !== 'undefined' ? allHerramientas : []).forEach(e => {
    const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' ');
    items.push({
      key: `herramientas:${e.rowIndex}`, modulo: 'herramientas', rowIndex: e.rowIndex,
      tipoEquipo: 'Herramienta',
      codigoEquipo: e.codigo || e.numIdent || String(e.num || e.rowIndex),
      nombreEquipo: [e.equipo, marcaModelo].filter(Boolean).join(' — ') || 'Herramienta',
      ubicacionActual: e.ubicacion || '',
      icon: invIcono(e.equipo),
    });
  });
  (typeof allTopografico !== 'undefined' ? allTopografico : []).forEach(e => {
    const marcaModelo = [e.marca, e.modelo].filter(Boolean).join(' ');
    items.push({
      key: `topografico:${e.rowIndex}`, modulo: 'topografico', rowIndex: e.rowIndex,
      tipoEquipo: 'Equipo Topográfico',
      codigoEquipo: e.codigo || e.numIdent || String(e.num || e.rowIndex),
      nombreEquipo: [e.equipo, marcaModelo].filter(Boolean).join(' — ') || 'Equipo Topográfico',
      ubicacionActual: e.ubicacion || '',
      icon: invIcono(e.equipo),
    });
  });
  (typeof allContainers !== 'undefined' ? allContainers : []).forEach(e => {
    items.push({
      key: `cont:${e.rowIndex}`, modulo: 'cont', rowIndex: e.rowIndex,
      tipoEquipo: 'Container',
      codigoEquipo: e.codigo || String(e.num || e.rowIndex),
      nombreEquipo: _contNombre(e),
      ubicacionActual: e.ubicacion || '',
      icon: invIcono(e.tipo),
    });
  });
  return items;
}

function movhRenderLista() {
  const searchEl = document.getElementById('movh-search');
  const txt = searchEl ? searchEl.value.toLowerCase() : '';

  let items = _movhTodosLosItems();
  if (movhFiltroTipo !== 'todos') items = items.filter(i => i.modulo === movhFiltroTipo);
  if (txt) {
    items = items.filter(i => (i.nombreEquipo + i.codigoEquipo + i.ubicacionActual + i.tipoEquipo).toLowerCase().includes(txt));
  }
  items.sort((a, b) => a.nombreEquipo.localeCompare(b.nombreEquipo, 'es'));

  const html = items.map(item => {
    const checked = movhSeleccion.has(item.key);
    return `<div class="card" onclick="movhToggleItem('${item.key}')">
      <div class="card-checkbox movh-checkbox ${checked ? 'checked' : ''}">${checked ? '✓' : ''}</div>
      <div class="card-icon">${item.icon}</div>
      <div class="card-body">
        <div class="card-title">${item.nombreEquipo}</div>
        <div class="card-sub">${item.tipoEquipo} · ${item.codigoEquipo}</div>
      </div>
      <div class="card-right">
        <span style="font-size: 12.5px;color:#aaa">${item.ubicacionActual || '—'}</span>
        <button type="button" class="btn-detalle-mini" title="Ver detalles y fotos" onclick="event.stopPropagation();movhVerDetalle('${item.modulo}',${item.rowIndex})">
          <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.6"/><path d="M12 11v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="8" r="1" fill="currentColor"/></svg>
        </button>
      </div>
    </div>`;
  }).join('') || emptyState('Sin resultados','Prueba con otro filtro o búsqueda');


  const lista = document.getElementById('movh-lista');
  const listaDt = document.getElementById('movh-dt-lista');
  if (lista) lista.innerHTML = html;
  if (listaDt) listaDt.innerHTML = html;
  _movhActualizarBarra();
  _actualizarContadorBuscador(['movh-search', 'movh-dt-search'], items.length);
}

// Abre la ficha completa (datos + fotos) de un equipo/ítem desde el módulo de Movimientos,
// sin alterar la selección en curso. Usa el visor de detalle correcto según el módulo de origen.
function movhVerDetalle(modulo, rowIndex) {
  if (modulo === 'flota') {
    const eq = (typeof allEquipos !== 'undefined' ? allEquipos : []).find(e => e.rowIndex === rowIndex);
    if (!eq) { toast('Equipo no encontrado', 'error'); return; }
    openFicha(eq.patente, true);
  } else if (modulo === 'cont') {
    const c = (typeof allContainers !== 'undefined' ? allContainers : []).find(i => i.rowIndex === rowIndex);
    if (!c) { toast('Container no encontrado', 'error'); return; }
    contAbrirDetalle(rowIndex);
  } else {
    invAbrirDetalle(modulo, rowIndex, true);
  }
}

function movhToggleItem(key) {
  if (typeof userRole !== 'undefined' && userRole === 'viewer') return; // solo lectura, no puede seleccionar
  if (movhSeleccion.has(key)) movhSeleccion.delete(key);
  else movhSeleccion.add(key);
  movhRenderLista();
}

function movhCancelarSeleccion() {
  movhSeleccion.clear();
  movhRenderLista();
}

function _movhActualizarBarra() {
  const bar = document.getElementById('movh-selbar');
  const barDt = document.getElementById('movh-selbar-desktop');
  const count = document.getElementById('movh-sel-count');
  const countDt = document.getElementById('movh-sel-count-dt');
  const txt = `${movhSeleccion.size} seleccionados`;
  [{bar, count}, {bar: barDt, count: countDt}].forEach(({bar, count}) => {
    if (!bar) return;
    if (movhSeleccion.size > 0) {
      bar.classList.remove('hidden');
      bar.classList.add('show');
      if (count) count.textContent = txt;
    } else {
      bar.classList.add('hidden');
      bar.classList.remove('show');
    }
  });
}

// Abre el panel de mover (reutiliza panel-mover-multi) con los ítems seleccionados,
// sea cual sea su tipo (flota, inventario o containers)
function movhAbrirMoverSeleccion() {
  const todos = _movhTodosLosItems();
  _movMultiItems = [];
  _movMultiOverrides = {};
  movhSeleccion.forEach(key => {
    const item = todos.find(i => i.key === key);
    if (item) _movMultiItems.push(item);
  });
  _abrirPanelMoverMulti();
}

// Renderiza la lista de movimientos pendientes de recepción + badge en tabs
// Extrae la "clave de lote" de un id de movimiento (formato 'MOV-{batchId}-{rowIndex}'
// para movimientos múltiples). Devuelve null si es un movimiento individual
// (formato 'MOV-{timestamp}', sin el tercer segmento).
function _movBatchKey(id) {
  const partes = (id || '').split('-');
  return partes.length >= 3 ? partes[0] + '-' + partes[1] : null;
}

// Clave de agrupación real de un movimiento: primero intenta el lote interno
// (_movBatchKey — cuando se registraron juntos desde "Trasladar varios").
// Si no hay lote pero SÍ hay Guía de despacho, agrupa por guía + fecha +
// ruta — así quedan juntos aunque cada pieza se haya cargado por separado
// (ej. varios tipos de Andamios movidos con la misma guía uno por uno),
// que es el caso real que importa: "es el mismo traslado" lo define la
// guía, no cómo se haya cargado en la app. Sin lote ni guía, es un
// movimiento suelto y no se agrupa con nada.
function _movGrupoKey(m) {
  const batchKey = _movBatchKey(m.id);
  if (batchKey) return batchKey;
  if (m.guiaDespacho && m.guiaDespacho.trim()) {
    return ['guia', m.guiaDespacho.trim(), m.fechaSalida || '', m.origen || '', m.destino || ''].join('|');
  }
  return null;
}

function movhRenderPendientes() {
  const pendientesRaw = (allMovimientos || [])
    .filter(m => !m.estado || m.estado === 'en_transito')
    .sort((a, b) => b.rowIndex - a.rowIndex);

  // Agrupar por lote (mismos ítems movidos juntos desde "Trasladar varios") —
  // así se pueden confirmar todos con una sola acción en vez de uno por uno.
  // Los movimientos individuales (sin lote) se muestran igual que antes.
  const grupos = [];      // [{ key, items: [m,...] }]
  const yaAgrupado = new Set();
  pendientesRaw.forEach(m => {
    if (yaAgrupado.has(m.rowIndex)) return;
    const key = _movGrupoKey(m);
    if (!key) { grupos.push({ key: null, items: [m] }); return; }
    const items = pendientesRaw.filter(x => _movGrupoKey(x) === key);
    items.forEach(x => yaAgrupado.add(x.rowIndex));
    grupos.push({ key, items });
  });

  // Actualizar badges en ambas tabs (móvil y desktop) — cuenta ítems, no grupos
  const n = pendientesRaw.length;
  ['movh-dt-badge-pend', 'movh-mob-badge-pend'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (n > 0) { el.style.display = 'inline'; el.textContent = n; }
    else el.style.display = 'none';
  });

  const svgCamion = `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 16h1M3 16V9a1 1 0 0 1 1-1h9v8M12 16h7" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 11h4l3 3v2" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/><circle cx="16" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/></svg>`;

  let html;
  if (grupos.length === 0) {
    html = emptyState('Sin pendientes', 'Todos los movimientos han sido recepcionados');
  } else {
    html = grupos.map(g => {
      const esLote = g.items.length > 1;
      const m = g.items[0]; // datos comunes del lote (origen/destino/fecha/guía son iguales para todos)
      const mismoTipo = g.items.every(x => x.tipoEquipo === m.tipoEquipo);
      const titulo = esLote
        ? (mismoTipo && m.tipoEquipo ? `${m.tipoEquipo} — ${g.items.length} ítems` : `${g.items.length} ítems`)
        : `${m.tipoEquipo || '—'} — ${m.nombreEquipo || '—'}`;
      const onclickAttr = esLote
        ? `movAbrirRecepcionLote('${(g.key || '').replace(/'/g, "\\'")}')`
        : `movAbrirRecepcion('${m.id}', ${m.rowIndex})`;
      return `
      <div class="evento-card-mini evento-card-mini--clickable" onclick="${onclickAttr}" style="cursor:pointer">
        <div class="evento-tipo-icon" style="background:linear-gradient(135deg,#f59e0b,#d97706)">${svgCamion}</div>
        <div class="mant-body" style="flex:1">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <div class="mant-title">${titulo}</div>
            <span style="background:#fef3c7;color:#b45309;border-radius:99px;padding:2px 8px;font-size: 11.5px;font-weight:700;white-space:nowrap">En tránsito</span>
          </div>
          ${esLote ? `<div class="evento-desc" style="color:var(--ink-soft)">${g.items.map(x => x.nombreEquipo || x.tipoEquipo).join(' · ')}</div>` : ''}
          <div class="mant-meta">${m.fechaSalida} · ${m.origen || '—'} → ${m.destino || '—'}${m.guiaDespacho ? ' · Guía N° ' + m.guiaDespacho : ''}</div>
          ${m.traslada ? `<div class="evento-desc">Traslada: ${m.traslada}${m.autoriza ? ' · Autoriza: ' + m.autoriza : ''}</div>` : ''}
        </div>
        <div style="flex-shrink:0;padding-left:6px;color:#94a3b8">
          <svg viewBox="0 0 24 24" fill="none" style="width:16px;height:16px"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
      </div>`;
    }).join('');
  }

  const mob = document.getElementById('movh-pendientes-lista');
  const dt  = document.getElementById('movh-dt-pendientes-lista');
  if (mob) mob.innerHTML = html;
  if (dt)  dt.innerHTML  = html;
}

// Variable para la foto de recepción pendiente
let _recvFotoRef = null;

// Abre el panel de recepción con los datos del movimiento
function movAbrirRecepcion(movId, rowIndex) {
  const m = (allMovimientos || []).find(x => x.id === movId && x.rowIndex === rowIndex)
         || (allMovimientos || []).find(x => x.rowIndex === rowIndex);
  if (!m) { toast('Movimiento no encontrado', 'error'); return; }

  _recvFotoRef = null;
  document.getElementById('recv-mov-id').value = m.id;
  document.getElementById('recv-row-index').value = m.rowIndex;
  document.getElementById('recv-fecha').value = new Date().toISOString().slice(0, 10);
  document.getElementById('recv-recibe').value = '';
  document.getElementById('recv-obs').value = '';
  // Limpiar foto
  const prevWrap = document.getElementById('recv-foto-preview');
  const prevImg  = document.getElementById('recv-foto-preview-img');
  const lblFoto  = document.getElementById('recv-foto-label');
  const statusFoto = document.getElementById('recv-foto-status');
  if (prevWrap) prevWrap.style.display = 'none';
  if (prevImg)  prevImg.src = '';
  if (lblFoto)  lblFoto.textContent = 'Seleccionar foto…';
  if (statusFoto) statusFoto.style.display = 'none';
  // Rellenar resumen
  document.getElementById('recv-resumen-equipo').textContent = `${m.tipoEquipo || ''} — ${m.nombreEquipo || ''}`;
  const metaParts = [
    m.fechaSalida,
    m.origen && m.destino ? `${m.origen} → ${m.destino}` : (m.destino || ''),
    m.guiaDespacho ? `Guía N° ${m.guiaDespacho}` : '',
    m.traslada ? `Traslada: ${m.traslada}` : '',
  ].filter(Boolean);
  document.getElementById('recv-resumen-meta').textContent = metaParts.join(' · ');

  document.getElementById('recv-lote-ids').value = '';
  openPanel('panel-recepcionar');
}

// Abre el panel de recepción para TODOS los ítems de un mismo lote (movidos
// juntos con "Trasladar varios") a la vez, en vez de uno por uno. Reutiliza
// el mismo panel de recepción individual: la fecha/quién recibe/obs/foto que
// se cargan ahí se aplican a todas las filas del lote al confirmar.
function movAbrirRecepcionLote(batchKey) {
  const items = (allMovimientos || [])
    .filter(m => (!m.estado || m.estado === 'en_transito') && _movGrupoKey(m) === batchKey);
  if (!items.length) { toast('Movimientos no encontrados', 'error'); return; }

  _recvFotoRef = null;
  document.getElementById('recv-mov-id').value = '';
  document.getElementById('recv-row-index').value = '';
  document.getElementById('recv-lote-ids').value = JSON.stringify(items.map(m => ({ id: m.id, rowIndex: m.rowIndex })));
  document.getElementById('recv-fecha').value = new Date().toISOString().slice(0, 10);
  document.getElementById('recv-recibe').value = '';
  document.getElementById('recv-obs').value = '';
  const prevWrap = document.getElementById('recv-foto-preview');
  const prevImg  = document.getElementById('recv-foto-preview-img');
  const lblFoto  = document.getElementById('recv-foto-label');
  const statusFoto = document.getElementById('recv-foto-status');
  if (prevWrap) prevWrap.style.display = 'none';
  if (prevImg)  prevImg.src = '';
  if (lblFoto)  lblFoto.textContent = 'Seleccionar foto…';
  if (statusFoto) statusFoto.style.display = 'none';

  const m0 = items[0];
  document.getElementById('recv-resumen-equipo').innerHTML =
    `${items.length} ítems<br><span style="font-weight:400;font-size: 13.5px">${items.map(x => x.nombreEquipo || x.tipoEquipo).join(' · ')}</span>`;
  const metaParts = [
    m0.fechaSalida,
    m0.origen && m0.destino ? `${m0.origen} → ${m0.destino}` : (m0.destino || ''),
    m0.guiaDespacho ? `Guía N° ${m0.guiaDespacho}` : '',
    m0.traslada ? `Traslada: ${m0.traslada}` : '',
  ].filter(Boolean);
  document.getElementById('recv-resumen-meta').textContent = metaParts.join(' · ');

  openPanel('panel-recepcionar');
}

// Maneja la selección de foto de recepción
function onRecvFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _recvFotoRef = { b64: c.b64, name: c.name, mimeType: c.mimeType, previewUrl: c.previewUrl };
    const prevWrap = document.getElementById('recv-foto-preview');
    const prevImg  = document.getElementById('recv-foto-preview-img');
    const lblFoto  = document.getElementById('recv-foto-label');
    if (prevImg)  prevImg.src = c.previewUrl;
    if (prevWrap) prevWrap.style.display = 'block';
    if (lblFoto)  lblFoto.textContent = c.name;
  }).catch(e => { console.error('[RECV FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

// Guarda la recepción: escribe en columnas M(estado), N, O, P, Q del Sheet.
// Si recv-lote-ids tiene contenido, escribe la misma recepción (fecha,
// quién recibe, obs, foto) en TODAS las filas del lote, no solo una.
async function movGuardarRecepcion() {
  const movId    = document.getElementById('recv-mov-id').value;
  const rowIndex = parseInt(document.getElementById('recv-row-index').value);
  const fecha    = document.getElementById('recv-fecha').value;
  const recibe   = document.getElementById('recv-recibe').value.trim();
  const obs      = document.getElementById('recv-obs').value.trim();
  let loteIds = [];
  try { loteIds = JSON.parse(document.getElementById('recv-lote-ids').value || '[]'); } catch(e) {}
  const esLote = loteIds.length > 0;
  const filasDestino = esLote ? loteIds : [{ id: movId, rowIndex }];

  if (!fecha)  { toast('La fecha de recepción es obligatoria', 'error'); document.getElementById('recv-fecha').focus(); return; }
  if (!recibe) { toast('Indica quién recibe', 'error'); document.getElementById('recv-recibe').focus(); return; }

  const btn = document.querySelector('#panel-recepcionar .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');
    let fotoNombre = '';

    // Subir foto a Drive si hay una seleccionada (una sola vez, se reutiliza
    // el mismo archivo para todas las filas del lote)
    if (_recvFotoRef) {
      const statusEl = document.getElementById('recv-foto-status');
      if (statusEl) { statusEl.style.display = 'block'; statusEl.textContent = 'Subiendo foto…'; }
      try {
        let folderId = DRIVE_INV_FOLDER;
        try {
          const recvFolder = await findOrCreateFolder('mover', 'Recepciones_Movimientos', DRIVE_INV_FOLDER);
          folderId = recvFolder;
        } catch(fe) { console.warn('[RECV FOTO] Carpeta fallback:', fe.message); }

        const ext      = _recvFotoRef.name.split('.').pop() || 'jpg';
        const fileName = `RECV_${movId || rowIndex}_${fecha.replace(/-/g,'')}.${ext}`;

        const result = await driveUpload('mover', folderId, fileName, _recvFotoRef.mimeType, _recvFotoRef.b64, false);
        fotoNombre = result.name;
        if (statusEl) statusEl.textContent = 'Foto subida ✓';
      } catch(fe) {
        console.error('[RECV FOTO]', fe.message);
        toast('Error subiendo foto: ' + fe.message, 'error');
      }
    }

    // Escribir columnas M=ESTADO, N=FECHA_RECEPCION, O=RECIBE, P=OBS_RECEPCION, Q=FOTO
    // en cada fila del lote (o la única fila, si es un movimiento individual)
    if (esLote && btn) btn.textContent = `Guardando 1/${filasDestino.length}...`;
    for (let i = 0; i < filasDestino.length; i++) {
      if (esLote && btn) btn.textContent = `Guardando ${i+1}/${filasDestino.length}...`;
      await writeSheet(`'${SHEET_MOVIMIENTOS}'!M${filasDestino[i].rowIndex}:Q${filasDestino[i].rowIndex}`, [[
        'recibido', fechaFmt, recibe, obs, fotoNombre
      ]]);
    }

    toast(esLote ? `Recepción confirmada ✓ (${filasDestino.length} ítems)` : 'Recepción confirmada ✓');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-recepcionar');
    const idx = _panelStack.lastIndexOf('panel-recepcionar');
    if (idx !== -1) _panelStack.splice(idx, 1);

    await loadMovimientos();
    movhRenderPendientes();
    movhRenderHistorial();
    // Actualizar historial en fichas de equipos también
    if (typeof renderInvLista === 'function') renderInvLista();

  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// Renderiza el historial global de movimientos (todos los tipos), más recientes primero
function movhRenderHistorial() {
  const cont = document.getElementById('movh-historial-lista');
  const contDt = document.getElementById('movh-dt-historial-lista');

  // Busca por pieza/equipo, código, ubicación, guía de despacho, quién
  // traslada/autoriza/recibe — todo lo que suele identificar un traslado.
  const searchEl = document.getElementById('movh-hist-search');
  const txt = searchEl ? searchEl.value.toLowerCase().trim() : '';

  // Agrupar por lote (mismo criterio que en Pendientes) — un traslado
  // múltiple se ve como una sola entrada con todos sus ítems adentro, en
  // vez de una fila repetida por cada cosa que se movió.
  const todosSinFiltrar = (allMovimientos || []).slice();
  const todos = !txt ? todosSinFiltrar : todosSinFiltrar.filter(m => (
    (m.nombreEquipo || '') + (m.tipoEquipo || '') + (m.codigoEquipo || '') +
    (m.origen || '') + (m.destino || '') + (m.guiaDespacho || '') +
    (m.traslada || '') + (m.autoriza || '') + (m.recibe || '')
  ).toLowerCase().includes(txt));
  const gruposMap = new Map(); // key -> [m,...]
  const sueltos = [];
  todos.forEach(m => {
    const key = _movGrupoKey(m);
    if (!key) { sueltos.push(m); return; }
    if (!gruposMap.has(key)) gruposMap.set(key, []);
    gruposMap.get(key).push(m);
  });
  const grupos = [
    ...sueltos.map(m => ({ items: [m] })),
    ...Array.from(gruposMap.values()).map(items => ({ items })),
  ];
  grupos.sort((a, b) => Math.max(...b.items.map(x => x.rowIndex)) - Math.max(...a.items.map(x => x.rowIndex)));
  const hist = grupos.slice(0, 100);

  let html;
  if (hist.length === 0) {
    html = txt
      ? emptyState('Sin resultados', 'Prueba con otro filtro o búsqueda')
      : emptyState('Sin movimientos', 'No hay traslados registrados');
  } else {
    html = hist.map(g => {
      const esLote = g.items.length > 1;
      const m = g.items[0]; // datos comunes del lote
      const todosRecibidos  = g.items.every(x => x.estado === 'recibido');
      const algunoRecibido  = g.items.some(x => x.estado === 'recibido');
      const recibido = todosRecibidos;
      let badge;
      if (todosRecibidos) {
        badge = `<span style="background:#dcfce7;color:#15803d;border-radius:99px;padding:2px 8px;font-size: 11.5px;font-weight:700;white-space:nowrap">Recibido</span>`;
      } else if (esLote && algunoRecibido) {
        badge = `<span style="background:#fef3c7;color:#b45309;border-radius:99px;padding:2px 8px;font-size: 11.5px;font-weight:700;white-space:nowrap">Parcial: ${g.items.filter(x=>x.estado==='recibido').length}/${g.items.length} recibidos</span>`;
      } else {
        badge = `<span style="background:#fef3c7;color:#b45309;border-radius:99px;padding:2px 8px;font-size: 11.5px;font-weight:700;white-space:nowrap">En tránsito</span>`;
      }
      const mismoTipo = g.items.every(x => x.tipoEquipo === m.tipoEquipo);
      const titulo = esLote
        ? (mismoTipo && m.tipoEquipo ? `${m.tipoEquipo} — ${g.items.length} ítems` : `${g.items.length} ítems`)
        : `${m.tipoEquipo || '—'} — ${m.nombreEquipo || '—'}`;
      return `
      <div class="evento-card-mini">
        <div class="evento-tipo-icon"><svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 16h1M3 16V9a1 1 0 0 1 1-1h9v8M12 16h7" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 11h4l3 3v2" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="7" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/><circle cx="16" cy="16.5" r="1.6" stroke="white" stroke-width="1.6"/></svg></div>
        <div class="mant-body">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:2px">
            <div class="mant-title" style="margin:0">${titulo}</div>
            ${badge}
          </div>
          ${esLote ? `<div class="evento-desc" style="color:var(--ink-soft)">${g.items.map(x => x.nombreEquipo || x.tipoEquipo).join(' · ')}</div>` : ''}
          <div class="mant-meta">${m.fechaSalida} · ${m.origen || '—'} → ${m.destino || '—'}${m.guiaDespacho ? ' · Guía N° ' + m.guiaDespacho : ''}</div>
          ${m.traslada ? `<div class="evento-desc">Traslada: ${m.traslada}${m.autoriza ? ' · Autoriza: ' + m.autoriza : ''}</div>` : ''}
          ${m.obsSalida ? `<div class="evento-desc"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M6 2h9l3 3v17H6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h6M9 15h6M9 7h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg> ${m.obsSalida}</div>` : ''}
          ${recibido && (m.fechaRecepcion || m.recibe) ? `<div class="evento-desc" style="color:#15803d"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg> Recibido el ${m.fechaRecepcion} por ${m.recibe}${m.obsRecepcion ? ' · ' + m.obsRecepcion : ''}</div>` : ''}
        </div>
      </div>`;
    }).join('');
  }
  if (cont) cont.innerHTML = html;
  if (contDt) contDt.innerHTML = html;
  _actualizarContadorBuscador(['movh-hist-search', 'movh-hist-dt-search'], todos.length);
}

// Sincronizar búsqueda desktop → móvil para el historial de movimientos
// (movhRenderHistorial lee movh-hist-search)
function movhHistSyncSearch() {
  const dtInput  = document.getElementById('movh-hist-dt-search');
  const mobInput = document.getElementById('movh-hist-search');
  if (dtInput && mobInput) mobInput.value = dtInput.value;
  movhRenderHistorial();
}

// ══════════════════════════════════════════════════════════════
// MÓDULO ANDAMIOS — Conteo de piezas
// Hoja 'ANDAMIOS' en el mismo Sheet: A=TIPO B=FOTO(nombre archivo en Drive)
// C=CANTIDAD D=OBS E=SISTEMA ('Europeo' | 'Multidireccional')
// ══════════════════════════════════════════════════════════════
const SHEET_ANDAMIOS = 'ANDAMIOS';
const SHEET_AND_HIST = 'AND-HISTORIAL'; // historial de cambios de cantidad (lo escribe el Apps Script)
const SHEET_AND_UBIC = 'AND-UBICACIONES'; // cantidad por pieza + ubicación (lo escribe el Apps Script)
let allAndamios = [];      // [{ rowIndex, tipo, foto, cantidad, obs, sistema }]
let andItemActual = null;  // ítem abierto en panel-and-edit
let _andNuevoFoto = null;
let _andEditFoto  = null;
let _andGuardando = false; // evita doble-tap en +/- mientras se escribe a Sheets
let andFiltroSistema = ''; // '' = todos, 'Europeo', 'Multidireccional'

// Andamios no tiene un rol propio: usa el mismo esquema del resto de la app,
// donde solo 'admin' puede modificar. 'mover' existe para poder registrar
// movimientos en el módulo Movimientos, pero eso NO debería darle permiso
// para editar/contar piezas acá — antes esta función solo revisaba 'viewer'
// y dejaba a 'mover' con vía libre para todo en este módulo.
function _andSoloLectura() {
  if (typeof userRole === 'undefined') return false;
  if (userRole === 'admin') return false;
  if (typeof userRoles !== 'undefined' && userRoles.includes('andamios')) return false;
  return true;
}

// Envía una escritura de Andamios al Apps Script — ahora es un envoltorio
// fino sobre _appsScriptCall() (app-v2.js), el mismo helper que ya usan
// writeSheet()/appendSheet() para todos los demás módulos. Se deja esta
// función con su nombre de siempre para no tener que tocar cada uno de
// los llamados a and_* ya existentes en este archivo.
async function _andEscrituraRemota(accion, params) {
  return _appsScriptCall(accion, params);
}
const _andThumbCache = {}; // { nombreArchivo: {imgUrl, fallbackUrl} } — evita re-consultar Drive en cada render

// Carga (o recarga) los datos desde Sheets y renderiza
async function andCargar() {
  try {
    // Las dos hojas se piden EN PARALELO — antes se esperaba a que
    // terminara de traer ANDAMIOS entero para recién ahí empezar a pedir
    // AND-UBICACIONES, aunque una no depende de la otra para nada.
    const [rows, rowsUbic] = await Promise.all([
      fetchSheet(`'${SHEET_ANDAMIOS}'!A2:F500`),
      fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`).catch(e => {
        console.warn('[ANDAMIOS] No se pudo traer AND-UBICACIONES, se usa la columna C tal cual:', e.message);
        return null;
      }),
    ]);

    allAndamios = (rows || [])
      .map((r, i) => ({
        rowIndex: i + 2, // fila real en la hoja (offset por header en fila 1)
        tipo: r[0] || '',
        foto: r[1] || '',
        cantidad: parseInt(r[2]) || 0, // se pisa más abajo con la suma real de ubicaciones, si hay
        obs: r[3] || '',
        sistema: r[4] || 'Europeo', // filas antiguas sin columna E se asumen Europeo
        bajas: parseInt(r[5]) || 0, // filas antiguas sin columna F se asumen 0
      }))
      .filter(x => x.tipo); // ignora filas vacías

    // El total de cada pieza pasa a ser SIEMPRE la suma de sus filas en
    // AND-UBICACIONES — así "Total de piezas contadas" arriba y "Resumen
    // general por ubicación" quedan matemáticamente obligados a coincidir,
    // en vez de depender de que la columna C de ANDAMIOS esté bien
    // sincronizada (que era justo lo que se podía desincronizar y mostraba
    // números distintos en cada lado). Si una pieza todavía no tiene
    // ninguna fila de ubicación cargada (nunca se migró), se deja el valor
    // de la columna C como estaba, para no mostrarla de golpe en 0.
    if (rowsUbic) {
      const sumaPorFila = {};
      const tieneUbicaciones = {};
      rowsUbic.forEach(r => {
        const fila = parseInt(r[0], 10);
        if (!fila) return;
        tieneUbicaciones[fila] = true;
        sumaPorFila[fila] = (sumaPorFila[fila] || 0) + (parseInt(r[3], 10) || 0);
      });
      allAndamios.forEach(it => {
        if (tieneUbicaciones[it.rowIndex]) it.cantidad = sumaPorFila[it.rowIndex] || 0;
      });
    }
  } catch (e) {
    console.warn('[ANDAMIOS] Hoja no encontrada aún, se creará al guardar el primer tipo', e.message);
    allAndamios = [];
  }
  andRenderLista();
}

function andInit() {
  andCargar();
}

// Orden y etiqueta de cada sistema de andamio — un solo lugar para agregar
// nuevos sistemas en el futuro sin tener que tocar varios ternarios sueltos.
const AND_SISTEMAS = {
  Europeo:          { orden: 0, etiqueta: 'Andamio Europeo' },
  Multidireccional: { orden: 1, etiqueta: 'Andamio Multidireccional' },
  Nacional:         { orden: 2, etiqueta: 'Andamio Nacional' },
};
function andEtiquetaSistema(sistema) {
  return (AND_SISTEMAS[sistema] || AND_SISTEMAS.Europeo).etiqueta;
}
function andOrdenSistema(sistema) {
  return (AND_SISTEMAS[sistema] || AND_SISTEMAS.Europeo).orden;
}

function andRenderLista() {
  // Oculta el botón de importación inicial en cuanto ya existan piezas cargadas
  const mostrarImport = allAndamios.length === 0 ? '' : 'none';
  const importBar = document.getElementById('and-import-bar');
  if (importBar) importBar.style.display = mostrarImport;
  const importBarDt = document.getElementById('and-dt-import-bar');
  if (importBarDt) importBarDt.style.display = mostrarImport;

  // Sincroniza el texto de búsqueda entre el buscador móvil y el desktop
  const searchEl   = document.getElementById('and-search');
  const searchDtEl = document.getElementById('and-dt-search');
  const txt = (searchEl ? searchEl.value : searchDtEl ? searchDtEl.value : '').toLowerCase();

  const modoBaja = andFiltroSistema === 'BAJA';

  const filtrados = allAndamios
    .filter(it => !txt || (it.tipo + it.obs).toLowerCase().includes(txt))
    .filter(it => modoBaja || !andFiltroSistema || it.sistema === andFiltroSistema)
    .sort((a, b) => {
      // Agrupa por sistema (Europeo, luego Multidireccional, luego Nacional) y alfabético dentro de cada grupo
      if (a.sistema !== b.sistema) return andOrdenSistema(a.sistema) - andOrdenSistema(b.sistema);
      return a.tipo.localeCompare(b.tipo, 'es');
    });

  // suffix distingue los ids entre la copia móvil ('') y la copia desktop ('-dt')
  // para que ambas puedan coexistir en el DOM sin chocar
  const buildHtml = (suffix) => {
    if (!filtrados.length) return emptyState('Sin piezas registradas', 'Toca el botón ＋ para agregar el primer tipo de pieza');
    let html = '';
    let sistemaActual = null;
    filtrados.forEach(it => {
      // Encabezado de sección al cambiar de sistema (con "Todos" o en modo Bajas, para saber a cuál sistema pertenece cada pieza)
      if ((!andFiltroSistema || modoBaja) && it.sistema !== sistemaActual) {
        sistemaActual = it.sistema;
        const etiqueta = andEtiquetaSistema(sistemaActual);
        html += `<div class="and-section-header">${etiqueta}</div>`;
      }
      html += modoBaja ? `
    <div class="and-card and-card--baja">
      <div class="and-thumb" id="and-thumb${suffix}-${it.rowIndex}" onclick="andVerFoto(${it.rowIndex})">
        ${it.foto ? '' : `<svg viewBox="0 0 24 24" fill="none" style="width:24px;height:24px"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" stroke="currentColor" stroke-width="1.6"/></svg>`}
      </div>
      <div class="and-info" onclick="andAbrirEditar(${it.rowIndex})">
        <div class="and-nombre">${it.tipo}</div>
        <div class="and-obs">${it.cantidad} buenas</div>
      </div>
      <div class="and-counter and-counter--baja">
        <button class="and-btn and-btn--minus" onclick="andCambiarBaja(${it.rowIndex},-1)">−</button>
        <span class="and-num" id="and-baja${suffix}-${it.rowIndex}" onclick="andEditarBajaInline(${it.rowIndex}, this)">${it.bajas}</span>
        <button class="and-btn and-btn--baja" onclick="andCambiarBaja(${it.rowIndex},1)">+</button>
      </div>
      <button class="and-hist-btn" onclick="event.stopPropagation();andVerHistorial(${it.rowIndex})" title="Ver historial de cambios">
        <svg viewBox="0 0 24 24" fill="none" style="width:16px;height:16px"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
    </div>` : `
    <div class="and-card">
      <div class="and-thumb" id="and-thumb${suffix}-${it.rowIndex}" onclick="andVerFoto(${it.rowIndex})">
        ${it.foto ? '' : `<svg viewBox="0 0 24 24" fill="none" style="width:24px;height:24px"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.2" stroke="currentColor" stroke-width="1.6"/></svg>`}
      </div>
      <div class="and-info" onclick="andAbrirEditar(${it.rowIndex})">
        <div class="and-nombre">${it.tipo}</div>
        ${it.obs ? `<div class="and-obs">${it.obs}</div>` : ''}
      </div>
      <div class="and-counter">
        <span class="and-num and-num--fijo">${it.cantidad}</span>
      </div>
      <div class="and-acciones">
        <button class="and-hist-btn" onclick="event.stopPropagation();andVerUbicaciones(${it.rowIndex})" title="Ver ubicaciones">
          <svg viewBox="0 0 24 24" fill="none"><path d="M12 21s-6.5-5.6-6.5-10.5A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.5C18.5 15.4 12 21 12 21Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="10.5" r="2.2" stroke="currentColor" stroke-width="1.7"/></svg>
        </button>
        <button class="and-hist-btn" onclick="event.stopPropagation();andVerHistorial(${it.rowIndex})" title="Ver historial de cambios">
          <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    </div>`;
    });
    return html;
  };

  const lista   = document.getElementById('and-lista');
  const listaDt = document.getElementById('and-dt-lista');
  if (lista)   lista.innerHTML   = buildHtml('');
  if (listaDt) listaDt.innerHTML = buildHtml('-dt');

  // Cargar miniaturas de foto (async, no bloquea el render) en ambas copias.
  // Primero se resuelven TODAS juntas en pocos lotes (ver
  // _andResolverThumbsBatch) y recién ahí se pintan una por una — así cada
  // invCargarMiniaturaAndamio individual encuentra su foto ya en caché en
  // vez de disparar su propia búsqueda a Drive.
  const nombresFotos = filtrados.filter(it => it.foto).map(it => it.foto);
  _andResolverThumbsBatch(nombresFotos).then(() => {
    filtrados.forEach(it => {
      if (!it.foto) return;
      invCargarMiniaturaAndamio(it.foto, `and-thumb-${it.rowIndex}`);
      invCargarMiniaturaAndamio(it.foto, `and-thumb-dt-${it.rowIndex}`);
    });
  });

  // El total: en modo normal suma las piezas BUENAS (cantidad) de todo el catálogo,
  // sin importar el filtro de sistema activo; en modo "Dados de baja" muestra el
  // total de piezas dadas de baja en su lugar.
  const total = modoBaja
    ? allAndamios.reduce((sum, it) => sum + (it.bajas || 0), 0)
    : allAndamios.reduce((sum, it) => sum + (it.cantidad || 0), 0);
  const totalEl = document.getElementById('and-total');
  if (totalEl) animarContador(totalEl, total);
  const totalDtEl = document.getElementById('and-dt-total');
  if (totalDtEl) animarContador(totalDtEl, total);
  const totalLabelEls = document.querySelectorAll('.and-total-label');
  totalLabelEls.forEach(el => { el.textContent = modoBaja ? 'Total dadas de baja' : 'Total de piezas contadas'; });
  _actualizarContadorBuscador(['and-search', 'and-dt-search'], filtrados.length);
}

// ── Historial de cambios de cantidad (por pieza) ─────────────────────────
// Lee AND-HISTORIAL directo desde Sheets (igual que se lee ANDAMIOS: con el
// token del propio usuario, no requiere pasar por el Apps Script porque es
// solo lectura). Cada fila la escribe el Apps Script cuando alguien cambia
// una cantidad, con el email verificado de quien hizo el cambio.
async function andVerHistorial(rowIndex) {
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  const titEl = document.getElementById('and-historial-titulo');
  if (titEl) titEl.textContent = it ? `Historial — ${it.tipo}` : 'Historial de cambios';

  const cont = document.getElementById('and-historial-lista');
  if (cont) cont.innerHTML = '<div class="empty">Cargando...</div>';
  openPanel('panel-and-historial');

  try {
    const rows = await fetchSheet(`'${SHEET_AND_HIST}'!A2:H5000`);
    const entradas = (rows || [])
      .filter(r => parseInt(r[1], 10) === rowIndex)
      .reverse(); // la hoja crece hacia abajo (más nuevo al final) → mostrar más reciente primero

    if (!entradas.length) {
      cont.innerHTML = emptyState(
        'Sin cambios registrados todavía',
        'Los cambios de cantidad y de bajas que se hagan de ahora en adelante van a quedar guardados acá, con fecha y quién los hizo.'
      );
      return;
    }

    cont.innerHTML = entradas.map(r => {
      const [fecha, , , anterior, nueva, diff, usuario, campo] = r;
      const esBaja = (campo || '').toString().trim() === 'Baja';
      const subio = (diff || '').toString().trim().startsWith('+');
      const colorTxt = subio ? '#1a8a4a' : '#c0392b';
      const etiquetaCampo = esBaja ? 'Bajas' : 'Cantidad';
      return `<div class="evento-card-mini">
        <div class="evento-tipo-icon ${esBaja ? 'gray' : (subio ? 'green' : 'red')}">
          <svg viewBox="0 0 24 24" fill="none" style="width:16px;height:16px"><path d="${subio ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'}" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </div>
        <div class="mant-body">
          <div class="mant-title">${etiquetaCampo}: ${anterior} → ${nueva} <span style="font-weight:800;color:${colorTxt}">(${diff})</span></div>
          <div class="mant-meta">${fecha}${usuario ? ' · ' + usuario : ''}</div>
        </div>
      </div>`;
    }).join('');
  } catch (e) {
    if (cont) cont.innerHTML = emptyState('No se pudo cargar el historial', e.message);
  }
}

// ── Ubicaciones y traslados (por pieza) ──────────────────────────────────
// El total de cada pieza (columna Cantidad) ahora es la SUMA de lo que hay
// en cada ubicación — el Apps Script lo recalcula solo cada vez que se
// toca una ubicación. Acá solo se lee (fetchSheet directo, como el resto
// de las lecturas) y se escribe vía Apps Script (and_set_ubicacion /
// and_mover_ubicacion), igual que el resto de Andamios.
let _andUbicRowActual = null;

// Migración de una sola vez: carga el stock actual de cada pieza (que ya
// existía antes de este cambio) como "Bodega" en AND-UBICACIONES. Sin
// esto, la primera vez que se toque cualquier ubicación de una pieza
// vieja, su total se recalcularía a 0. Segura de correr más de una vez —
// se saltea las piezas que ya tengan alguna ubicación cargada.
//   andMigrarUbicaciones()
// ── Migración: mover fotos de la carpeta plana "Andamios" a una
// subcarpeta propia por cada tipo de pieza — misma lógica que
// contMigrarCarpetas(), adaptada a Andamios. Segura de correr más de una
// vez: si una foto ya se movió, simplemente no la vuelve a encontrar en
// la carpeta plana y la salta. ──────────────────────────────────────────
async function andMigrarCarpetas() {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (!confirm('Esto va a mover cada foto de Andamios desde la carpeta plana "Andamios" a una subcarpeta propia por tipo de pieza. No se borra ni duplica nada, solo se reordena. ¿Continuar?')) return;

  try {
    toast('Buscando carpeta "Andamios"...', 'loading');
    const andFolderRoot = await findOrCreateFolder('andamios', 'Andamios', DRIVE_INV_FOLDER);

    let ok = 0, fallidos = 0, saltados = 0;
    for (const it of allAndamios) {
      if (!it.foto) { saltados++; continue; }
      try {
        const q = `'${andFolderRoot}' in parents and title = '${_qEsc(it.foto)}' and trashed = false`;
        const data = await driveSearch('andamios', q);
        if (!data.files || !data.files.length) { saltados++; continue; }
        const fileId = data.files[0].id;
        const destFolder = await findOrCreateFolder('andamios', (it.tipo || '').replace(/[^a-zA-Z0-9 ]+/g,'').trim() || it.tipo, andFolderRoot);
        await driveMove('andamios', fileId, destFolder, andFolderRoot);
        ok++;
      } catch(e) {
        console.warn('[MIGRAR ANDAMIOS]', it.tipo, e.message);
        fallidos++;
      }
    }
    toast(`✓ Migración terminada: ${ok} movidas, ${saltados} sin cambios, ${fallidos} con error`);
    console.log(`[MIGRAR ANDAMIOS] movidas=${ok} sin_cambios=${saltados} fallidos=${fallidos}`);
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

// ── Reparar + migrar: para fotos que están en la carpeta plana "Andamios"
// pero que NUNCA quedaron vinculadas en la hoja (columna foto vacía) — por
// ejemplo si en algún momento se subieron directo en Drive, o si and_set_foto
// no llegó a guardarse. Intenta adivinar a qué pieza pertenece cada foto
// suelta por el NOMBRE del archivo (que arranca con "AND_<tipo>_..."),
// y si encuentra una coincidencia clara: la vincula en la hoja Y la mueve
// a la subcarpeta de esa pieza, todo en un solo paso.
// Los archivos que no se puedan relacionar con ninguna pieza por el nombre
// (por ejemplo si alguien subió una foto directo a Drive con un nombre
// cualquiera, tipo "IMG_1234.jpg") quedan sin tocar — esos hay que
// asignarlos a mano desde la ficha de la pieza correspondiente.
async function andRepararFotos() {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (!confirm('Esto revisa la carpeta plana "Andamios" en Drive, intenta adivinar a qué pieza pertenece cada foto suelta por su nombre de archivo, la vincula en la hoja y la mueve a la subcarpeta de esa pieza. Solo actúa donde encuentra una coincidencia clara por nombre. ¿Continuar?')) return;

  try {
    toast('Buscando carpeta "Andamios"...', 'loading');
    const andFolderRoot = await findOrCreateFolder('andamios', 'Andamios', DRIVE_INV_FOLDER);

    toast('Listando fotos sueltas...', 'loading');
    const q = `'${andFolderRoot}' in parents and trashed = false and mimeType != 'application/vnd.google-apps.folder'`;
    const data = await driveSearch('andamios', q, { pageSize: 1000 });
    const sueltos = data.files || [];
    if (!sueltos.length) { toast('No hay fotos sueltas en la carpeta plana — nada que reparar'); return; }

    // Para cada pieza, el prefijo exacto que usa la app al subir su foto
    const piezasConPrefijo = allAndamios.map(it => ({
      it,
      prefijo: `AND_${(it.tipo || '').replace(/[^a-zA-Z0-9]+/g,'_')}_`,
    }));

    let vinculadas = 0, sinCoincidencia = 0, fallidas = 0;
    const sinCoincidenciaNombres = [];
    for (const file of sueltos) {
      const match = piezasConPrefijo.find(p => file.name.startsWith(p.prefijo));
      if (!match) { sinCoincidencia++; sinCoincidenciaNombres.push(file.name); continue; }
      try {
        // 1) Vincular en la hoja
        await _andEscrituraRemota('and_set_foto', { row: match.it.rowIndex, foto: file.name });
        // 2) Mover a la subcarpeta de esa pieza
        const destFolder = await findOrCreateFolder('andamios', (match.it.tipo || '').replace(/[^a-zA-Z0-9 ]+/g,'').trim() || match.it.tipo, andFolderRoot);
        await driveMove('andamios', file.id, destFolder, andFolderRoot);
        vinculadas++;
      } catch(e) {
        console.warn('[REPARAR ANDAMIOS]', file.name, e.message);
        fallidas++;
      }
    }

    toast(`✓ Listo: ${vinculadas} vinculadas y movidas, ${sinCoincidencia} sin coincidencia clara, ${fallidas} con error`);
    console.log(`[REPARAR ANDAMIOS] vinculadas=${vinculadas} sin_coincidencia=${sinCoincidencia} fallidas=${fallidas}`);
    if (sinCoincidenciaNombres.length) console.log('[REPARAR ANDAMIOS] Sin coincidencia:', sinCoincidenciaNombres.join(', '));
    await andCargar();
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function andMigrarUbicaciones() {
  try {
    const data = await _andEscrituraRemota('and_migrar_ubicaciones', {});
    console.log(`[MIGRAR UBICACIONES] ✓ ${data.migradas} pieza(s) migrada(s) a "COLIMA".`);
    await andCargar();
  } catch (e) {
    console.error('[MIGRAR UBICACIONES] Error:', e.message);
  }
}

// Renombra una ubicación a otro nombre en TODAS las piezas de una sola vez
// (suma cantidades si el destino ya existía en alguna pieza, en vez de
// duplicar). Llamar desde la consola, por ejemplo:
//   andRenombrarUbicacion('Bodega', 'COLIMA')
async function andRenombrarUbicacion(desde, hacia) {
  try {
    const data = await _andEscrituraRemota('and_renombrar_ubicacion', { desde, hacia });
    console.log(`[RENOMBRAR UBICACIÓN] ✓ ${data.renombradas} fila(s) pasadas de "${desde}" a "${hacia}".`);
    await andCargar();
  } catch (e) {
    console.error('[RENOMBRAR UBICACIÓN] Error:', e.message);
  }
}

// ══ Estandarizar ubicaciones EN TODOS LOS MÓDULOS a la vez ═══════════════
// Herramientas de consola (F12 → pestaña Console) para ver y unificar los
// distintos nombres que puede tener una misma ubicación repartidos por
// Flota, Containers, Inventario (Generadores/Maq. Menor/Herramientas/
// Topográfico) y Andamios — cada módulo guarda la ubicación como texto
// libre por su cuenta, así que es fácil terminar con "Colima", "COLIMA" y
// "Bodega Colima" siendo en realidad el mismo lugar.
//
// Paso 1 — mirar qué hay:
//   listarUbicaciones()
// Muestra una tabla con cada nombre distinto encontrado, en qué módulo(s)
// aparece y cuántas veces — no cambia nada, es solo para decidir el mapeo.
//
// Paso 2 — unificar:
//   renombrarUbicacionGlobal('Bodega Colima', 'COLIMA')
// Repetir una vez por cada nombre viejo que haya que corregir. Ya
// actualiza TODOS los módulos de una sola vez (Andamios incluido).
function listarUbicaciones() {
  const porUbic = {}; // 'nombre tal cual aparece' -> { modulo: cantidad }
  const agregar = (modulo, valor) => {
    const nombre = (valor || '').toString().trim();
    if (!nombre) return;
    if (!porUbic[nombre]) porUbic[nombre] = {};
    porUbic[nombre][modulo] = (porUbic[nombre][modulo] || 0) + 1;
  };
  (typeof allEquipos !== 'undefined' ? allEquipos : []).forEach(e => agregar('Flota', e.ubicacion));
  (typeof allContainers !== 'undefined' ? allContainers : []).forEach(c => agregar('Containers', c.ubicacion));
  (typeof allGeneradores !== 'undefined' ? allGeneradores : []).forEach(g => agregar('Generadores', g.ubicacion));
  (typeof allMaqMenor !== 'undefined' ? allMaqMenor : []).forEach(m => agregar('Maq. Menor', m.ubicacion));
  (typeof allHerramientas !== 'undefined' ? allHerramientas : []).forEach(h => agregar('Herramientas', h.ubicacion));
  (typeof allTopografico !== 'undefined' ? allTopografico : []).forEach(t => agregar('Topográfico', t.ubicacion));

  const filas = Object.keys(porUbic).sort((a, b) => a.localeCompare(b, 'es')).map(nombre => ({
    Ubicación: nombre,
    'Aparece en': Object.keys(porUbic[nombre]).join(', '),
    'Filas (Flota/Cont./Inv.)': Object.values(porUbic[nombre]).reduce((s, n) => s + n, 0),
  }));

  console.table(filas);
  console.log('(Andamios usa su propia hoja de ubicaciones — sus nombres actuales se ven en la pantalla de "Resumen por ubicación" del módulo.)');
  console.log('Para unificar: renombrarUbicacionGlobal("nombre viejo", "nombre nuevo")');
  return filas;
}

// Renombra una ubicación EN TODOS LOS MÓDULOS a la vez (Flota, Containers,
// Generadores, Maq. Menor, Herramientas, Topográfico y Andamios), sin
// tener que ir módulo por módulo. Coincidencia sin distinguir mayúsculas
// ni espacios de más, pero el nombre nuevo se guarda tal cual se escriba.
async function renombrarUbicacionGlobal(desde, hacia) {
  const clave = (desde || '').trim().toLowerCase();
  const nuevo = (hacia || '').trim();
  if (!clave || !nuevo) { console.error('Uso: renombrarUbicacionGlobal("nombre viejo", "nombre nuevo")'); return; }

  const writes = [];
  let total = 0;
  const procesar = (arr, sheetName, col) => {
    (arr || []).forEach(item => {
      if ((item.ubicacion || '').toString().trim().toLowerCase() === clave) {
        writes.push(writeSheet(`'${sheetName}'!${col}${item.rowIndex}`, [[nuevo]]));
        total++;
      }
    });
  };
  procesar(typeof allEquipos !== 'undefined' ? allEquipos : [], CONFIG.SHEET_MAQUINARIA, 'K');
  procesar(typeof allContainers !== 'undefined' ? allContainers : [], SHEET_CONTAINERS, 'G');
  procesar(typeof allGeneradores !== 'undefined' ? allGeneradores : [], SHEET_GENERADORES, 'J');
  procesar(typeof allMaqMenor !== 'undefined' ? allMaqMenor : [], SHEET_MAQ_MENOR, 'I');
  procesar(typeof allHerramientas !== 'undefined' ? allHerramientas : [], SHEET_HERRAMIENTAS, 'I');
  procesar(typeof allTopografico !== 'undefined' ? allTopografico : [], SHEET_TOPOGRAFICO, 'I');

  try {
    await Promise.all(writes);
  } catch (e) {
    console.error('[RENOMBRAR GLOBAL] Error escribiendo Flota/Containers/Inventario:', e.message);
  }

  // Andamios usa su propia lógica (suma cantidades si el destino ya
  // existía en alguna pieza, en vez de duplicar la fila).
  let andamiosRenombradas = 0;
  try {
    const data = await _andEscrituraRemota('and_renombrar_ubicacion', { desde, hacia: nuevo });
    andamiosRenombradas = data.renombradas || 0;
  } catch (e) {
    console.warn('[RENOMBRAR GLOBAL] Andamios (puede que no hubiera nada que renombrar ahí):', e.message);
  }

  console.log(`[RENOMBRAR GLOBAL] ✓ "${desde}" → "${nuevo}": ${total} fila(s) en Flota/Containers/Inventario + ${andamiosRenombradas} en Andamios.`);

  // Recargar todo para que se vea reflejado sin tener que recargar la página
  if (typeof loadData === 'function') await loadData(true);
  if (typeof loadInventario === 'function') await loadInventario();
  if (typeof andCargar === 'function') await andCargar();
  console.log('[RENOMBRAR GLOBAL] Datos recargados ✓');
}

// Limpia filas duplicadas en AND-UBICACIONES (la misma pieza+ubicación
// cargada varias veces, algo que puede pasar por bugs viejos ya
// corregidos) — se queda con el ÚLTIMO valor cargado para cada
// combinación y borra las filas viejas. SIEMPRE muestra primero una
// vista previa (sin tocar nada) y pide confirmación antes de aplicar el
// cambio de verdad. Llamar desde la consola: andLimpiarDuplicadosUbicaciones()
async function andLimpiarDuplicadosUbicaciones() {
  try {
    console.log('[LIMPIAR DUPLICADOS] Revisando AND-UBICACIONES (vista previa, todavía no se toca nada)...');
    const preview = await _andEscrituraRemota('and_limpiar_duplicados_ubicaciones', { dryRun: 'true' });

    if (!preview.piezas_con_duplicados) {
      console.log('[LIMPIAR DUPLICADOS] ✓ No se encontraron filas duplicadas. No hay nada que limpiar.');
      toast('No hay duplicados para limpiar');
      return;
    }

    console.log(`[LIMPIAR DUPLICADOS] Se encontraron ${preview.piezas_con_duplicados} pieza(s) con filas duplicadas (${preview.filas_borradas} fila(s) de sobra en total). Detalle:`);
    console.table(preview.reporte.map(r => ({
      Fila: r.fila,
      Tipo: r.tipo,
      Ubicación: r.ubicacion,
      'Valores encontrados': r.valores_encontrados.join(' → '),
      'Se va a quedar con': r.valor_que_queda,
    })));
    console.log('Si esos valores finales se ven correctos, corre: andLimpiarDuplicadosUbicacionesConfirmar()  ← para aplicar el cambio de verdad.');

    // Sin confirmar=true, se queda en modo vista previa nomás (no escribe nada)
  } catch (e) {
    console.error('[LIMPIAR DUPLICADOS] Error:', e.message);
  }
}
// Segunda función separada para el paso de confirmación, así no hay que
// creerle a un solo parámetro booleano perdido en medio de la llamada.
async function andLimpiarDuplicadosUbicacionesConfirmar() {
  try {
    toast('Limpiando duplicados...', 'loading');
    const data = await _andEscrituraRemota('and_limpiar_duplicados_ubicaciones', { dryRun: 'false' });
    console.log(`[LIMPIAR DUPLICADOS] ✓ Se borraron ${data.filas_borradas} fila(s) duplicada(s) de ${data.piezas_con_duplicados} pieza(s). Los totales de ANDAMIOS se recalcularon solos.`);
    toast(`✓ Se limpiaron ${data.filas_borradas} fila(s) duplicada(s)`);
    await andCargar();
  } catch (e) {
    console.error('[LIMPIAR DUPLICADOS] Error:', e.message);
    toast('Error: ' + e.message, 'error');
  }
}

// Recorre TODAS las piezas y corrige cualquiera que tenga la columna de
// cantidad (C, en ANDAMIOS) desactualizada respecto de lo que realmente
// suma en AND-UBICACIONES — sin importar si tiene una sola ubicación
// (COLIMA) o varias. Este es justo el caso que "andDiagnosticarTotales"
// NO alcanzaba a detectar antes: una pieza CON ubicaciones cargadas,
// pero donde la columna C quedó con un número viejo de antes de que
// existiera bien el sistema de ubicaciones. Muestra vista previa
// primero, no escribe nada hasta que confirmas.
// Llamar desde la consola: andRecalcularTodosTotales()
async function andRecalcularTodosTotales() {
  try {
    console.log('[RECALCULAR TOTALES] Revisando todas las piezas (vista previa, todavía no se toca nada)...');
    const preview = await _andEscrituraRemota('and_recalcular_todos', { dryRun: 'true' });

    if (!preview.piezas_corregidas) {
      console.log('[RECALCULAR TOTALES] ✓ Todas las piezas ya tienen la columna de cantidad al día. No hay nada que corregir.');
      toast('Todo está al día, nada que corregir');
      return;
    }

    console.log(`[RECALCULAR TOTALES] ${preview.piezas_corregidas} pieza(s) tienen la columna de cantidad desactualizada:`);
    console.table(preview.cambios.map(c => ({
      Fila: c.fila,
      Tipo: c.tipo,
      'Columna C (actual)': c.cantidad_columna_c,
      'Suma real de ubicaciones': c.cantidad_real_ubicaciones,
    })));
    console.log('Ojo: esto asume que AND-UBICACIONES es la correcta y la columna C está atrasada — no siempre es así (puede ser al revés). Antes de confirmar, fíjate que cada número tenga sentido según lo que sabes del stock real.');
    console.log('Si esos valores se ven correctos, corre: andRecalcularTodosTotalesConfirmar()  ← para aplicar el cambio de verdad.');
  } catch (e) {
    console.error('[RECALCULAR TOTALES] Error:', e.message);
  }
}
async function andRecalcularTodosTotalesConfirmar() {
  try {
    toast('Recalculando totales...', 'loading');
    const data = await _andEscrituraRemota('and_recalcular_todos', { dryRun: 'false' });
    console.log(`[RECALCULAR TOTALES] ✓ Se corrigieron ${data.piezas_corregidas} pieza(s).`);
    toast(`✓ Se corrigieron ${data.piezas_corregidas} pieza(s)`);
    await andCargar();
  } catch (e) {
    console.error('[RECALCULAR TOTALES] Error:', e.message);
    toast('Error: ' + e.message, 'error');
  }
}

// Explica por qué "Total de piezas contadas" (arriba en Andamios) y el
// total de "Resumen general por ubicación" pueden no coincidir. Los dos
// SUMAN AND-UBICACIONES, pero de forma distinta:
//   - El total de arriba (andCargar): por cada pieza, si tiene alguna fila
//     en AND-UBICACIONES suma esas filas; si NO tiene ninguna, usa como
//     respaldo la columna C de ANDAMIOS (para no mostrar 0 en piezas que
//     todavía no se migraron a ubicaciones).
//   - El resumen por ubicación: solo suma filas de AND-UBICACIONES que
//     tengan tipo, ubicación Y cantidad>0 — una fila con la ubicación en
//     blanco, o una pieza que nunca tuvo ninguna fila cargada, no aparece
//     ahí (no hay dónde agruparla).
// Esta función NO escribe nada — solo lee y compara, para encontrar
// exactamente qué pieza(s) explican la diferencia. Llamar desde la
// consola: andDiagnosticarTotales()
async function andDiagnosticarTotales() {
  try {
    console.log('[DIAGNÓSTICO] Leyendo ANDAMIOS y AND-UBICACIONES...');
    const [rowsAnd, rowsUbic] = await Promise.all([
      fetchSheet(`'${SHEET_ANDAMIOS}'!A2:F500`),
      fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`),
    ]);

    const piezas = (rowsAnd || [])
      .map((r, i) => ({ rowIndex: i + 2, tipo: r[0] || '', colimaColC: parseInt(r[2], 10) || 0 }))
      .filter(p => p.tipo);

    const sumaPorFila = {};      // como en andCargar: suma TODO lo que tenga esa fila, sin filtrar por ubicación
    const tieneUbicaciones = {};
    const sumaValida = {};       // como en el resumen: solo filas con ubicación no vacía y cantidad>0
    const filasIgnoradasPorResumen = []; // filas que SÍ suman en el total de arriba pero NO en el resumen

    (rowsUbic || []).forEach((r, i) => {
      const fila = parseInt(r[0], 10);
      if (!fila) return;
      const tipo = r[1] || '';
      const ubicacion = (r[2] || '').toString().trim();
      const cantidad = parseInt(r[3], 10) || 0;

      tieneUbicaciones[fila] = true;
      sumaPorFila[fila] = (sumaPorFila[fila] || 0) + cantidad;

      if (ubicacion && cantidad > 0) {
        sumaValida[fila] = (sumaValida[fila] || 0) + cantidad;
      } else if (cantidad !== 0) {
        filasIgnoradasPorResumen.push({ fila: 'AND-UBICACIONES fila ' + (i + 2), pieza: fila, tipo, ubicacion: ubicacion || '(vacío)', cantidad });
      }
    });

    let totalArriba = 0, totalResumen = 0;
    const piezasSinUbicaciones = [];
    const piezasColumnaDesactualizada = []; // caso nuevo: SÍ tiene ubicaciones, pero la columna C no coincide con lo que suman

    piezas.forEach(p => {
      const cantArriba = tieneUbicaciones[p.rowIndex] ? (sumaPorFila[p.rowIndex] || 0) : p.colimaColC;
      totalArriba += cantArriba;
      totalResumen += sumaValida[p.rowIndex] || 0;
      if (!tieneUbicaciones[p.rowIndex] && p.colimaColC > 0) {
        piezasSinUbicaciones.push({ fila: p.rowIndex, tipo: p.tipo, cantidad_columna_c: p.colimaColC });
      }
      if (tieneUbicaciones[p.rowIndex] && (sumaPorFila[p.rowIndex] || 0) !== p.colimaColC) {
        piezasColumnaDesactualizada.push({ fila: p.rowIndex, tipo: p.tipo, cantidad_columna_c: p.colimaColC, suma_real_ubicaciones: sumaPorFila[p.rowIndex] || 0 });
      }
    });

    console.log(`[DIAGNÓSTICO] Total "arriba en Andamios": ${totalArriba}`);
    console.log(`[DIAGNÓSTICO] Total "Resumen por ubicación": ${totalResumen}`);
    console.log(`[DIAGNÓSTICO] Diferencia: ${totalArriba - totalResumen}`);

    if (piezasSinUbicaciones.length) {
      console.log(`[DIAGNÓSTICO] ${piezasSinUbicaciones.length} pieza(s) SIN ninguna fila en AND-UBICACIONES todavía (usan la columna C como respaldo, y por eso no aparecen en el resumen por ubicación):`);
      console.table(piezasSinUbicaciones);
      console.log('→ Para que estas queden incluidas en el resumen y ya no generen diferencia, corre: andMigrarUbicaciones()');
    }
    if (filasIgnoradasPorResumen.length) {
      console.log(`[DIAGNÓSTICO] ${filasIgnoradasPorResumen.length} fila(s) en AND-UBICACIONES con ubicación en blanco (suman en el total de arriba, pero el resumen no sabe bajo qué obra agruparlas):`);
      console.table(filasIgnoradasPorResumen);
      console.log('→ Estas hay que corregirlas a mano en el Sheet, poniéndoles una ubicación (ej: COLIMA).');
    }
    if (piezasColumnaDesactualizada.length) {
      console.log(`[DIAGNÓSTICO] ${piezasColumnaDesactualizada.length} pieza(s) CON ubicaciones cargadas, pero cuya columna C quedó con un número viejo (no coincide con lo que suman sus ubicaciones):`);
      console.table(piezasColumnaDesactualizada);
      console.log('→ Corré: andRecalcularTodosTotales() para corregirlas.');
    }
    if (!piezasSinUbicaciones.length && !filasIgnoradasPorResumen.length && !piezasColumnaDesactualizada.length) {
      console.log('[DIAGNÓSTICO] No se encontró ninguna causa conocida — si igual hay diferencia, avísame el número exacto para revisar más a fondo.');
    }
  } catch (e) {
    console.error('[DIAGNÓSTICO] Error:', e.message);
  }
}

// ── Resumen general por ubicación (todas las piezas, agrupadas) ──────────
// Vista inversa a "Ubicaciones por pieza": acá se agrupa por ubicación y
// se lista qué piezas (y cuánto de cada una) hay en cada obra/bodega.
let _andResumenUbicCache = null; // [{ ubicacion, items: [{tipo, cantidad}], total }]

async function andVerResumenUbicaciones() {
  const cont = document.getElementById('and-resumen-ubic-lista');
  if (cont) cont.innerHTML = '<div class="empty">Cargando...</div>';
  document.getElementById('and-resumen-buscar').value = '';
  openPanel('panel-and-resumen-ubic');

  try {
    const rows = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
    const porUbicacion = {};
    (rows || []).forEach(r => {
      const tipo = (r[1] || '').toString().trim();
      const ubicacion = (r[2] || '').toString().trim();
      const cantidad = parseInt(r[3], 10) || 0;
      if (!ubicacion || !tipo || cantidad <= 0) return;
      if (!porUbicacion[ubicacion]) porUbicacion[ubicacion] = [];
      porUbicacion[ubicacion].push({ tipo, cantidad });
    });

    _andResumenUbicCache = Object.keys(porUbicacion)
      .sort((a, b) => a.localeCompare(b, 'es'))
      .map(ubicacion => {
        const items = porUbicacion[ubicacion].sort((a, b) => a.tipo.localeCompare(b.tipo, 'es'));
        const total = items.reduce((sum, it) => sum + it.cantidad, 0);
        return { ubicacion, items, total };
      });

    andRenderResumenUbicaciones();
  } catch (e) {
    if (cont) cont.innerHTML = emptyState('No se pudo cargar el resumen', e.message);
  }
}

function andRenderResumenUbicaciones() {
  const cont = document.getElementById('and-resumen-ubic-lista');
  if (!cont || !_andResumenUbicCache) return;
  const txt = (document.getElementById('and-resumen-buscar').value || '').toLowerCase().trim();

  const grupos = !txt ? _andResumenUbicCache : _andResumenUbicCache
    .map(g => ({
      ubicacion: g.ubicacion,
      total: g.total,
      items: g.ubicacion.toLowerCase().includes(txt) ? g.items : g.items.filter(it => it.tipo.toLowerCase().includes(txt)),
    }))
    .filter(g => g.items.length);

  if (!grupos.length) {
    cont.innerHTML = emptyState('Sin resultados', 'No hay stock que coincida con la búsqueda.');
    _actualizarContadorBuscador('and-resumen-buscar', 0);
    return;
  }

  cont.innerHTML = grupos.map(g => `
    <div class="and-resumen-grupo-header">
      <span class="and-resumen-grupo-nombre">${g.ubicacion}</span>
      <span class="and-resumen-grupo-total">${g.total} piezas</span>
    </div>
    <button class="and-trasladar-desde-btn" onclick="andAbrirMoverVarios('${g.ubicacion.replace(/'/g, "\\'")}')">↔ Trasladar varias piezas desde acá</button>
    ${g.items.map(it => `
      <div class="and-ubic-row">
        <span class="and-ubic-nombre">${it.tipo}</span>
        <span class="and-resumen-badge">${it.cantidad}</span>
      </div>`).join('')}
  `).join('');
  _actualizarContadorBuscador('and-resumen-buscar', grupos.reduce((s, g) => s + g.items.length, 0));
}

// Genera un Google Doc con el resumen completo (todas las ubicaciones,
// todas las piezas) — reutiliza _crearDocDesdeHtml, la misma función que
// arma los Docs de Ficha Técnica. Queda en la carpeta de Andamios en Drive.
// Junta TODOS los módulos (Flota, Generadores, Maq. Menor, Herramientas,
// Containers y Andamios) agrupados por ubicación, para un resumen general
// de toda la flota — no solo Andamios. Si algún módulo todavía no está
// cargado en esta sesión, lo carga antes de armar el documento.
// Nombre de cada módulo tal cual aparece como clave dentro de porUbicacion,
// en el orden en que se quiere mostrar tanto en el checklist del panel
// como en el encabezado del documento.
const MODULOS_RESUMEN = ['Flota', 'Generadores', 'Maquinaria Menor', 'Herramientas', 'Containers', 'Andamios'];

// Recolecta y agrupa TODOS los datos (sin filtrar) — { ubicacion: { NombreModulo: [...] } }.
// Se separa de la generación del documento para poder reusar la misma
// recolección tanto para poblar el panel de filtros (ubicaciones disponibles)
// como para armar el documento final ya filtrado.
async function _recolectarDatosResumen(forzarRecarga) {
  const cargas = [];
  if ((forzarRecarga || !allEquipos.length) && typeof loadData === 'function') cargas.push(loadData(true));
  if (forzarRecarga || (!allGeneradores.length && !allMaqMenor.length && !allHerramientas.length && !allContainers.length)) {
    cargas.push(loadInventario());
  }
  if (cargas.length) await Promise.all(cargas);

  const porUbicacion = {};
  const agregar = (ubicacion, modulo, texto) => {
    const u = (ubicacion || '').toString().trim() || 'Sin ubicación';
    if (!porUbicacion[u]) porUbicacion[u] = {};
    if (!porUbicacion[u][modulo]) porUbicacion[u][modulo] = [];
    porUbicacion[u][modulo].push(texto);
  };

  allEquipos.forEach(e => agregar(e.ubicacion, 'Flota', `${e.equipo || 'Vehículo'} — ${e.marca || ''} ${e.modelo || ''} (${e.patente || 's/patente'})`.replace(/\s+/g,' ')));
  allGeneradores.forEach(g => agregar(g.ubicacion, 'Generadores', `${g.equipo} — ${g.marca || ''} ${g.modelo || ''}${g.codigo ? ' (' + g.codigo + ')' : ''}`.replace(/\s+/g,' ')));
  allMaqMenor.forEach(m => agregar(m.ubicacion, 'Maquinaria Menor', `${m.equipo} — ${m.marca || ''} ${m.modelo || ''}${m.numIdent ? ' (' + m.numIdent + ')' : ''}`.replace(/\s+/g,' ')));
  allHerramientas.forEach(h => agregar(h.ubicacion, 'Herramientas', `${h.equipo} — ${h.marca || ''} ${h.modelo || ''}${h.numIdent ? ' (' + h.numIdent + ')' : ''}`.replace(/\s+/g,' ')));
  allContainers.forEach(c => agregar(c.ubicacion, 'Containers', `Container ${c.codigo || ('N°' + c.num)} — ${c.tipo || ''} (${c.medidas || ''})`.replace(/\s+/g,' ')));

  // Andamios: se agrega aparte, ya viene agrupado por ubicación (cantidad, no ítems únicos).
  const rowsUbic = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
  (rowsUbic || []).forEach(r => {
    const tipo = (r[1] || '').toString().trim();
    const cantidad = parseInt(r[3], 10) || 0;
    if (tipo && cantidad > 0) agregar(r[2], 'Andamios', { tipo, cantidad });
  });

  return porUbicacion;
}

// ── Panel "Resumen personalizado" — elegir ubicación y tipo(s) de maquinaria ──
async function abrirPanelResumenPersonalizado() {
  const btn = document.getElementById('home-resumen-btn-doc');
  if (btn) { btn.disabled = true; btn.textContent = 'Cargando datos...'; }
  try {
    const porUbicacion = await _recolectarDatosResumen(false);
    _resumenPersonalizadoCache = porUbicacion;

    const ubicaciones = Object.keys(porUbicacion).sort((a, b) => a.localeCompare(b, 'es'));
    const selectUbic = document.getElementById('rp-ubicacion');
    if (selectUbic) {
      selectUbic.innerHTML = '<option value="">Todas las ubicaciones</option>' +
        ubicaciones.map(u => `<option value="${u.replace(/"/g,'&quot;')}">${u}</option>`).join('');
    }

    // Solo se ofrecen como checkbox los módulos que efectivamente tienen
    // datos cargados — no tiene sentido dejar tildar "Containers" si no hay
    // ni un container en toda la app.
    const modulosConDatos = MODULOS_RESUMEN.filter(mod =>
      ubicaciones.some(u => porUbicacion[u][mod] && porUbicacion[u][mod].length));
    const cont = document.getElementById('rp-modulos-lista');
    if (cont) {
      cont.innerHTML = modulosConDatos.map(mod =>
        `<label class="checklist-1000h-item"><input type="checkbox" class="rp-chk-modulo" value="${mod}" checked><span>${mod}</span></label>`
      ).join('') || '<div class="nota">No hay datos cargados todavía.</div>';
    }

    if (!ubicaciones.length) {
      toast('No se encontró ningún dato cargado para armar el resumen', 'error');
      return;
    }
    openPanel('panel-resumen-personalizado');
  } catch (e) {
    toast('No se pudieron cargar los datos: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3v5h5M9 13h6M9 17h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg> Generar resumen'; }
  }
}
let _resumenPersonalizadoCache = null;

// Botón "Seleccionar todas / Ninguna" del checklist de tipos de maquinaria.
function rpToggleTodosModulos() {
  const chks = document.querySelectorAll('.rp-chk-modulo');
  const algunaSinTildar = [...chks].some(c => !c.checked);
  chks.forEach(c => c.checked = algunaSinTildar);
}

// Lee lo elegido en el panel y dispara la generación del documento filtrado.
async function confirmarResumenPersonalizado() {
  const ubicacion = (document.getElementById('rp-ubicacion') || {}).value || '';
  const modulos = [...document.querySelectorAll('.rp-chk-modulo:checked')].map(c => c.value);
  if (!modulos.length) { toast('Elige al menos un tipo de maquinaria', 'error'); return; }
  await generarDocResumenGeneral({ ubicacion, modulos });
}

// Genera y abre el documento de resumen, opcionalmente filtrado por
// ubicación y/o por tipo(s) de maquinaria (módulos).
// opciones.ubicacion: '' o ausente = todas las ubicaciones.
// opciones.modulos: array de nombres de MODULOS_RESUMEN, o ausente = todos.
async function generarDocResumenGeneral(opciones) {
  opciones = opciones || {};
  const filtroUbicacion = (opciones.ubicacion || '').trim();
  const filtroModulos = Array.isArray(opciones.modulos) && opciones.modulos.length ? opciones.modulos : null;

  const btn = document.getElementById('rp-generar-btn') || document.getElementById('home-resumen-btn-doc');
  const porUbicacion = _resumenPersonalizadoCache || await _recolectarDatosResumen(false);

  const fecha = new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const modulosParaTitulo = filtroModulos || MODULOS_RESUMEN;
  await _construirYAbrirDocResumen(porUbicacion, {
    btn,
    filtroUbicacion,
    filtroModulos,
    tituloDoc: filtroUbicacion ? `RESUMEN — ${filtroUbicacion.toUpperCase()}` : 'RESUMEN GENERAL POR UBICACIÓN',
    subtituloHeader: modulosParaTitulo.map(m => m.toUpperCase()).join(' · '),
    nombreArchivo: filtroUbicacion ? `Resumen — ${filtroUbicacion} — ${fecha}` : `Resumen General — ${fecha}`,
    mensajeSinDatos: filtroUbicacion
      ? `No se encontraron datos para "${filtroUbicacion}" con los tipos elegidos`
      : 'No se encontró ningún dato para los filtros elegidos',
    alTerminar: () => { if (document.getElementById('panel-resumen-personalizado')) closePanel('panel-resumen-personalizado'); },
  });
}

// ── Núcleo compartido: arma el HTML del resumen a partir de una estructura
// { ubicacion: { NombreModulo: [items] } } ya agrupada, y crea el Google
// Doc. Lo usan tanto "Generar resumen" (todos los datos, con filtros de
// ubicación/módulo) como el resumen acotado a lo que arroja el buscador
// global (ver generarResumenDeBusquedaGlobal) — mismo formato de documento
// en los dos casos, solo cambia qué datos entran.
async function _construirYAbrirDocResumen(porUbicacion, cfg) {
  const btn = cfg.btn;
  const textoOriginal = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.textContent = 'Generando documento...'; }

  try {
    const escapar = (s) => (s || '').toString().replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const filtroModulos = cfg.filtroModulos || null;

    let ubicaciones = Object.keys(porUbicacion).sort((a, b) => a.localeCompare(b, 'es'));
    if (cfg.filtroUbicacion) ubicaciones = ubicaciones.filter(u => u === cfg.filtroUbicacion);
    // Descarta ubicaciones que, tras aplicar el filtro de módulos, se quedan sin nada que mostrar.
    ubicaciones = ubicaciones.filter(u =>
      Object.keys(porUbicacion[u]).some(mod => !filtroModulos || filtroModulos.includes(mod)));

    if (!ubicaciones.length) {
      toast(cfg.mensajeSinDatos || 'No se encontró ningún dato para armar el resumen', 'error');
      return;
    }

    const totalItems = ubicaciones.reduce((sum, u) =>
      sum + Object.keys(porUbicacion[u])
        .filter(mod => !filtroModulos || filtroModulos.includes(mod))
        .reduce((s2, mod) => {
          if (mod === 'Andamios') return s2 + porUbicacion[u][mod].reduce((s3, it) => s3 + it.cantidad, 0);
          return s2 + porUbicacion[u][mod].length;
        }, 0), 0);

    const secciones = ubicaciones.map(u => {
      const modulos = porUbicacion[u];
      const clavesModulo = Object.keys(modulos).filter(mod => !filtroModulos || filtroModulos.includes(mod)).sort();
      const cantidadEnUbic = clavesModulo.reduce((s, mod) => {
        if (mod === 'Andamios') return s + modulos[mod].reduce((s2, it) => s2 + it.cantidad, 0);
        return s + modulos[mod].length;
      }, 0);
      const bloquesModulo = clavesModulo.map(mod => {
        const esAndamios = mod === 'Andamios';
        const filas = esAndamios
          ? modulos[mod]
              .sort((a, b) => a.tipo.localeCompare(b.tipo, 'es'))
              .map(it => `<tr><td>${escapar(it.tipo)}</td><td class="col-cantidad">${it.cantidad}</td></tr>`).join('')
          : modulos[mod].map(txt => `<tr><td colspan="2">${escapar(txt)}</td></tr>`).join('');
        return `
          <div class="subtitulo-modulo">${escapar(mod)}</div>
          <table class="grilla">
            ${esAndamios ? '<tr><th>TIPO DE PIEZA</th><th class="col-cantidad">CANTIDAD</th></tr>' : ''}
            ${filas}
          </table>
        `;
      }).join('');
      return `
        <div class="seccion"><span class="txt">${escapar(u)}</span>&nbsp;&nbsp;·&nbsp;&nbsp;<span class="total-grupo">${cantidadEnUbic} ítem(s)</span></div>
        ${bloquesModulo}
      `;
    }).join('');

    const fecha = new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const hora = new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      @page { margin: 0.4in 0.6in; }
      body { font-family: 'Trebuchet MS', Arial, sans-serif; color: #263646; font-size: 14px; line-height: 1.4; }
      p, div { margin: 0; padding: 0; }
      td p, th p { margin: 0; }
      table.header-tabla { width: 100%; border-collapse: collapse; }
      table.header-tabla td { background: #0f3d66; color: #fff; text-align: center; padding: 16px 20px; border: none; }
      .empresa { font-size: 12.5px; letter-spacing: 3px; color: #9fc3e8; font-weight: bold; margin-bottom: 4px; }
      .titulo { font-size: 19px; font-weight: bold; letter-spacing: 1px; }
      .subtitulo { font-size: 12.5px; color: #cfe3f5; margin-top: 3px; letter-spacing: 1px; }
      .fecha-gen { text-align: center; color: #8697a8; font-size: 12px; font-style: italic; margin: 10px 0 4px; }
      .seccion { margin-top: 16px; margin-bottom: 2px; border-bottom: 2px solid #0f3d66; padding-bottom: 0px; }
      .seccion .txt { color: #0f3d66; font-weight: bold; font-size: 16.5px; letter-spacing: 0.3px; }
      .seccion .total-grupo { color: #6f8aa3; font-weight: bold; font-size: 13px; }
      .subtitulo-modulo { color: #6f8aa3; font-weight: bold; font-size: 12px; letter-spacing: 0.8px; margin: 6px 0 1px; }
      table.grilla { width: 100%; border-collapse: collapse; }
      table.grilla td { border: 1px solid #e3ebf3; padding: 4px 11px; font-size: 13.5px; }
      table.grilla tr:nth-child(even) td { background: #f7fafd; }
      .col-cantidad { text-align: right; font-weight: 800; color: #0f3d66; font-size: 15.5px; width: 90px; }
      table.grilla th.col-cantidad { color: #fff; text-align: right; }
    </style></head><body>
      <table class="header-tabla"><tr><td>
        <div class="empresa">CONSTRUCTORA LST</div>
        <div class="titulo">${escapar(cfg.tituloDoc)}</div>
        <div class="subtitulo">${escapar(cfg.subtituloHeader)}</div>
      </td></tr></table>
      <div class="fecha-gen">Generado el ${fecha} a las ${hora} — ${totalItems} ítem(s) en ${ubicaciones.length} ubicación(es)</div>
      ${secciones}
    </body></html>`;

    let carpetaResumenes = CONFIG.DRIVE_ROOT_FOLDER;
    try {
      carpetaResumenes = await findOrCreateFolder('admin', 'Resúmenes Generales', CONFIG.DRIVE_ROOT_FOLDER);
    } catch (fe) {
      console.warn('No se pudo crear/ubicar la carpeta "Resúmenes Generales", se usa la carpeta raíz:', fe.message);
    }
    const archivo = await _crearDocDesdeHtml(cfg.nombreArchivo, html, carpetaResumenes);
    const url = `https://docs.google.com/document/d/${archivo.id}/edit`;
    toast('✓ Documento generado');
    window.open(url, '_blank');
    if (cfg.alTerminar) cfg.alTerminar();
  } catch (e) {
    toast('No se pudo generar el documento: ' + e.message, 'error');
  } finally {
    if (btn) { btn.disabled = false; btn.innerHTML = textoOriginal; }
  }
}

// ── Trasladar VARIAS piezas de Andamios a la vez ──────────────────────────
// A diferencia de abrirMoverAndamios() (una pieza puntual), acá se elige
// primero un origen y se pueden cargar cantidades para varios tipos de
// pieza en un solo movimiento — para no tener que repetir el formulario
// una vez por cada tipo cuando se traslada un lote grande.
let _andMoverVariosPiezas = [];

async function andAbrirMoverVarios(origenPreseleccionado) {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }

  const selOrigen = document.getElementById('andmv-origen');
  selOrigen.innerHTML = '<option value="">Cargando...</option>';
  document.getElementById('andmv-destino').value = '';
  document.getElementById('andmv-fecha').value = new Date().toISOString().slice(0, 10);
  document.getElementById('andmv-guia').value = '';
  document.getElementById('andmv-autoriza').value = '';
  document.getElementById('andmv-traslada').value = '';
  document.getElementById('andmv-obs').value = '';
  document.getElementById('andmv-piezas-lista').innerHTML = '';

  openPanel('panel-and-mover-varios');

  try {
    const rows = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
    const ubicaciones = [...new Set((rows || []).map(r => (r[2] || '').toString().trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'es'));

    if (!ubicaciones.length) {
      selOrigen.innerHTML = '<option value="">Sin ubicaciones cargadas todavía</option>';
      document.getElementById('andmv-piezas-lista').innerHTML = emptyState('Sin stock cargado', 'Todavía no hay ninguna pieza asignada a una ubicación.');
      return;
    }

    selOrigen.innerHTML = ubicaciones.map(u => `<option value="${u}">${u}</option>`).join('');
    if (origenPreseleccionado && ubicaciones.some(u => u.toLowerCase() === origenPreseleccionado.toLowerCase())) {
      selOrigen.value = ubicaciones.find(u => u.toLowerCase() === origenPreseleccionado.toLowerCase());
    }

    const dl = document.getElementById('andmv-destino-sugeridas');
    if (dl) dl.innerHTML = ubicaciones.map(u => `<option value="${u}">`).join('');

    await andCargarPiezasOrigenMover();
  } catch (e) {
    toast('No se pudieron cargar las ubicaciones: ' + e.message, 'error');
  }
}

// Se llama cada vez que cambia el "Desde" — refresca la lista de piezas
// disponibles para trasladar desde esa ubicación puntual.
async function andCargarPiezasOrigenMover() {
  const origen = document.getElementById('andmv-origen').value;
  const cont = document.getElementById('andmv-piezas-lista');
  if (!origen) { cont.innerHTML = ''; _andMoverVariosPiezas = []; return; }
  cont.innerHTML = '<div class="empty">Cargando...</div>';

  try {
    const rows = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
    _andMoverVariosPiezas = (rows || [])
      .filter(r => (r[2] || '').toString().trim().toLowerCase() === origen.toLowerCase() && (parseInt(r[3], 10) || 0) > 0)
      .map(r => ({ rowIndex: parseInt(r[0], 10), tipo: (r[1] || '').toString().trim(), disponible: parseInt(r[3], 10) || 0 }))
      .filter(p => p.tipo)
      .sort((a, b) => a.tipo.localeCompare(b.tipo, 'es'));

    if (!_andMoverVariosPiezas.length) {
      cont.innerHTML = emptyState('Sin stock en esta ubicación', 'No hay ninguna pieza cargada ahí todavía.');
      return;
    }

    cont.innerHTML = _andMoverVariosPiezas.map(p => `
      <div class="and-ubic-row">
        <span class="and-ubic-nombre">${p.tipo}<div style="font-size: 12.5px;color:var(--ink-soft);font-weight:400">Disponible: ${p.disponible}</div></span>
        <input type="number" min="0" max="${p.disponible}" class="andmv-cantidad-input"
               data-row="${p.rowIndex}" data-tipo="${p.tipo.replace(/"/g, '&quot;')}" data-disponible="${p.disponible}"
               placeholder="0" style="width:64px;text-align:center;flex-shrink:0">
      </div>`).join('');
  } catch (e) {
    cont.innerHTML = emptyState('No se pudo cargar', e.message);
  }
}

async function andConfirmarMoverVarios() {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }

  const origen   = document.getElementById('andmv-origen').value;
  const destino  = document.getElementById('andmv-destino').value.trim();
  const fecha    = document.getElementById('andmv-fecha').value;
  const guia     = document.getElementById('andmv-guia').value.trim();
  const autoriza = document.getElementById('andmv-autoriza').value.trim();
  const traslada = document.getElementById('andmv-traslada').value.trim();
  const obs      = document.getElementById('andmv-obs').value.trim();

  if (!origen) { toast('Elegí desde dónde trasladar', 'error'); return; }
  if (!destino) { toast('Completá el destino', 'error'); return; }
  if (origen.toLowerCase() === destino.toLowerCase()) { toast('El origen y el destino no pueden ser el mismo', 'error'); return; }
  if (!fecha) { toast('La fecha es obligatoria', 'error'); document.getElementById('andmv-fecha').focus(); return; }

  const aTrasladar = [];
  for (const inp of document.querySelectorAll('.andmv-cantidad-input')) {
    const cantidad = parseInt(inp.value, 10) || 0;
    if (cantidad <= 0) continue;
    const disponible = parseInt(inp.dataset.disponible, 10) || 0;
    if (cantidad > disponible) {
      toast(`"${inp.dataset.tipo}" no tiene esa cantidad disponible (hay ${disponible})`, 'error');
      inp.focus();
      return;
    }
    aTrasladar.push({ rowIndex: parseInt(inp.dataset.row, 10), tipo: inp.dataset.tipo, cantidad });
  }
  if (!aTrasladar.length) { toast('Ingresá al menos una cantidad a trasladar', 'error'); return; }

  toast(`Trasladando ${aTrasladar.length} tipo(s) de pieza...`, 'loading');
  try {
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');

    // Una sola llamada al servidor con TODAS las piezas juntas — antes
    // eran varias idas y vueltas en paralelo (una tanda de "mover" +
    // otra de "anotar en el historial"); ahora el servidor hace las dos
    // cosas en una sola ejecución, así que es una sola espera de red en
    // vez de varias, sin importar cuántos tipos de pieza se muevan.
    const resultado = await _andEscrituraRemota('and_mover_varias', {
      origen, destino, fecha: fechaFmt, guia, autoriza, traslada, obs,
      items: JSON.stringify(aTrasladar.map(item => ({ row: item.rowIndex, tipo: item.tipo, cantidad: item.cantidad }))),
    });

    const ok = resultado.ok || 0;
    const conError = resultado.errores || [];

    if (conError.length) {
      toast(`${ok} traslado(s) OK, ${conError.length} con error — revisa la consola`, 'error');
      console.error('[MOVER VARIOS ANDAMIOS] Con error:', conError);
    } else {
      toast(`✓ Se trasladaron ${ok} tipo(s) de pieza a ${destino}`);
    }

    _origClosePanel('panel-and-mover-varios');
    const idx = _panelStack.lastIndexOf('panel-and-mover-varios');
    if (idx !== -1) _panelStack.splice(idx, 1);

    // Recargar en segundo plano, SIN bloquear el cierre del panel — la
    // persona ya ve la confirmación y puede seguir usando la app mientras
    // esto termina de actualizarse solo.
    andCargar().catch(e => console.warn('[ANDAMIOS] Recarga de fondo falló:', e.message));
    loadMovimientos().catch(e => console.warn('[MOVIMIENTOS] Recarga de fondo falló:', e.message));
  } catch (e) {
    toast('No se pudo completar el traslado: ' + e.message, 'error');
  }
}

async function andVerUbicaciones(rowIndex) {
  _andUbicRowActual = rowIndex;
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  const titEl = document.getElementById('and-ubicaciones-titulo');
  if (titEl) titEl.textContent = it ? `Ubicaciones — ${it.tipo}` : 'Ubicaciones';

  const cont = document.getElementById('and-ubicaciones-lista');
  if (cont) cont.innerHTML = '<div class="empty">Cargando...</div>';
  openPanel('panel-and-ubicaciones');

  try {
    const rows = await fetchSheet(`'${SHEET_AND_UBIC}'!A2:D5000`);
    const propias = (rows || [])
      .filter(r => parseInt(r[0], 10) === rowIndex && (r[3] || '').toString().trim() !== '')
      .map(r => ({ ubicacion: (r[2] || '').toString().trim(), cantidad: parseInt(r[3], 10) || 0 }))
      .filter(u => u.ubicacion)
      .sort((a, b) => b.cantidad - a.cantidad);

    if (!propias.length) {
      cont.innerHTML = emptyState('Sin ubicaciones cargadas todavía', 'Usa "Registrar movimiento" abajo para empezar a repartir el stock entre obras.');
    } else {
      cont.innerHTML = propias.map(u => `
        <div class="and-ubic-row">
          <span class="and-ubic-nombre">${u.ubicacion}</span>
          <span class="and-num" style="color:var(--accent-dark)" onclick="andEditarUbicacionInline(${rowIndex}, '${u.ubicacion.replace(/'/g, "\\'")}', this)">${u.cantidad}</span>
        </div>`).join('');
    }
  } catch (e) {
    if (cont) cont.innerHTML = emptyState('No se pudo cargar las ubicaciones', e.message);
  }
}

// Edición rápida de la cantidad en una ubicación puntual (corrección de
// conteo) — mismo patrón de tap-to-edit que ya existe para cantidad/bajas.
function andEditarUbicacionInline(rowIndex, ubicacion, spanEl) {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  if (spanEl.tagName === 'INPUT') return;

  const valorActual = spanEl.textContent;
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '0';
  input.className = 'and-num-input';
  input.value = valorActual;
  spanEl.replaceWith(input);
  input.focus();
  input.select();

  let resuelto = false;
  const confirmar = async () => {
    if (resuelto) return;
    resuelto = true;
    const nueva = Math.max(0, parseInt(input.value) || 0);
    try {
      await _andEscrituraRemota('and_set_ubicacion', { row: rowIndex, ubicacion, cantidad: nueva });
      toast('✓ Ubicación actualizada');
      await andCargar();
      andVerUbicaciones(rowIndex);
    } catch (e) {
      toast('No se pudo guardar: ' + e.message, 'error');
      andVerUbicaciones(rowIndex);
    }
  };
  input.addEventListener('blur', confirmar);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { resuelto = true; andVerUbicaciones(rowIndex); }
  });
}

// Cambia el filtro por sistema (Todos / Europeo / Multidireccional) y sincroniza
// el estado visual "active" entre los chips móvil y desktop (son dos copias en el DOM)
function andSetFiltroSistema(sistema, btnEl) {
  andFiltroSistema = sistema;
  document.querySelectorAll('#and-chips .chip, #and-dt-chips .chip').forEach(chip => {
    chip.classList.toggle('active', chip.dataset.sistema === sistema);
  });
  andRenderLista();
}

// Sincroniza búsqueda desktop → móvil (andRenderLista lee ambos campos)
function andSyncSearch() {
  const dtInput = document.getElementById('and-dt-search');
  const mobInput = document.getElementById('and-search');
  if (dtInput && mobInput) mobInput.value = dtInput.value;
  andRenderLista();
}

// Miniatura simplificada (reutiliza la búsqueda en Drive por nombre de archivo,
// pero con thumb cuadrado en vez del formato "hero" de fichas).
//
// _andThumbCache guarda tanto resultados YA resueltos ({imgUrl,fallbackUrl})
// como promesas EN CURSO — así, cuando la misma foto se pide dos veces casi
// al mismo tiempo (ej: la copia mobile y la de escritorio de la misma
// tarjeta, que antes disparaban 2 búsquedas idénticas a Drive porque
// ninguna alcanzaba a terminar antes de que empezara la otra), la segunda
// espera la MISMA promesa en vez de volver a golpear la API.
// Resuelve las miniaturas de VARIAS fotos de Andamios en pocas llamadas al
// servidor en vez de una por foto. Antes, una lista con 40 piezas
// distintas disparaba 40 búsquedas de Drive en paralelo (una por foto) en
// cada primer render — además de lento, podía chocar con el límite de
// ejecuciones simultáneas de Apps Script y hacer que algunas fallaran
// (los 404 intermitentes que se ven a veces en la consola). Agrupando
// varios nombres de archivo en una sola consulta "title='a' or title='b'
// or ..." se resuelven de a bloques de _AND_THUMB_LOTE por llamada — una
// lista de 40 pasa de 40 llamadas a solo 3.
const _AND_THUMB_LOTE = 15;
async function _andResolverThumbsBatch(fileNames) {
  const pendientes = [...new Set(fileNames)].filter(f => f && !_andThumbCache[f]);
  if (!pendientes.length) return;

  const lotes = [];
  for (let i = 0; i < pendientes.length; i += _AND_THUMB_LOTE) {
    lotes.push(pendientes.slice(i, i + _AND_THUMB_LOTE));
  }

  await Promise.all(lotes.map(async (lote) => {
    const q = '(' + lote.map(f => `title = '${_qEsc(f)}'`).join(' or ') + ') and trashed = false';
    try {
      const data = await driveSearch('andamios', q, { pageSize: lote.length });
      const porNombre = {};
      (data.files || []).forEach(file => { porNombre[file.name] = file; });
      lote.forEach(nombre => {
        const file = porNombre[nombre];
        if (file) {
          _andThumbCache[nombre] = {
            imgUrl: `https://drive.google.com/uc?export=view&id=${file.id}`,
            fallbackUrl: file.thumbnailLink ? file.thumbnailLink.replace(/=s\d+$/, '=s200') : '',
          };
        }
        // Si no se encontró en este lote, no se cachea nada — el próximo
        // render lo vuelve a intentar en vez de quedar roto para siempre.
      });
    } catch (e) {
      console.warn('[ANDAMIOS] Error cargando lote de fotos:', e.message);
      if (!window._andAvisoPermisoFotos) {
        window._andAvisoPermisoFotos = true;
        toast('No se pudo acceder a las fotos: ' + e.message, 'error');
      }
    }
  }));
}

async function _andResolverThumb(fileName) {
  if (_andThumbCache[fileName]) return _andThumbCache[fileName];

  const promesa = (async () => {
    try {
      const q = `title = '${_qEsc(fileName)}' and trashed = false`;
      let data;
      try {
        data = await driveSearch('andamios', q, { pageSize: 1 });
      } catch (permErr) {
        // No se avisa con un toast por cada foto (serían decenas de avisos), pero
        // queda clarísimo en consola, y si es específicamente un problema de
        // permisos se avisa UNA sola vez por sesión con un toast — es la
        // causa más común de "no me salen las fotos" y antes quedaba invisible.
        console.warn(`[ANDAMIOS] No se pudo cargar foto "${fileName}": ${permErr.message}`);
        if (!window._andAvisoPermisoFotos) {
          window._andAvisoPermisoFotos = true;
          toast('No se pudo acceder a las fotos: ' + permErr.message, 'error');
        }
        return null;
      }
      if (!data.files || data.files.length === 0) {
        console.warn(`[ANDAMIOS] Foto "${fileName}" no encontrada en Drive (¿nombre distinto o archivo movido/borrado?)`);
        return null;
      }
      const file = data.files[0];
      return {
        imgUrl: `https://drive.google.com/uc?export=view&id=${file.id}`,
        fallbackUrl: file.thumbnailLink ? file.thumbnailLink.replace(/=s\d+$/, '=s200') : '',
      };
    } catch (e) {
      return null;
    }
  })();

  _andThumbCache[fileName] = promesa;
  const resultado = await promesa;
  // Si falló, no dejar el fallo cacheado — así el próximo render lo reintenta
  // en vez de quedar roto para siempre en la sesión.
  if (resultado) _andThumbCache[fileName] = resultado;
  else delete _andThumbCache[fileName];
  return resultado;
}

async function invCargarMiniaturaAndamio(fileName, thumbId) {
  const el = document.getElementById(thumbId);
  if (!el || !fileName) return;

  const resultado = await _andResolverThumb(fileName);
  if (!resultado) return; // sin foto válida: se queda el ícono placeholder

  // El elemento pudo haber sido reemplazado por un re-render mientras esperábamos
  // la respuesta de Drive (ej: el usuario siguió escribiendo en el buscador);
  // se vuelve a buscar por id antes de pintar para no escribir sobre un nodo viejo.
  const elAhora = document.getElementById(thumbId);
  if (elAhora) {
    const { imgUrl, fallbackUrl } = resultado;
    elAhora.innerHTML = `<img src="${imgUrl}" alt="Foto" onerror="if(this.src!=='${fallbackUrl}' && '${fallbackUrl}'){this.src='${fallbackUrl}'}">`;
  }
}

// Abre la foto de un tipo en pantalla completa (reutiliza el modal genérico)
function andVerFoto(rowIndex) {
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  if (!it || !it.foto) return;
  invAbrirFotoModal(it.foto);
}

// ── El sistema de conteo rápido (+/- y tap-to-edit sobre el número) se
// quitó a pedido: ahora la única forma de cambiar la cantidad es editando
// la pieza (panel-and-edit → andGuardarEdit), que ajusta específicamente
// el stock en COLIMA. Las funciones andCambiarCantidad / andEditarCantidadInline
// / andSetCantidadAbsoluta que hacían esto ya no existen — si algo las
// sigue llamando, es un rastro viejo que hay que actualizar.

// ── Bajas (piezas dadas de baja) — contador independiente por pieza: no
// resta de "cantidad", solo lleva la cuenta aparte de cuántas de ese tipo
// están dadas de baja. ─────────────────────────────────────────────────
async function andCambiarBaja(rowIndex, delta) {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  if (!it) return;

  const nueva = Math.max(0, (it.bajas || 0) + delta);
  if (nueva === it.bajas) return;
  it.bajas = nueva;

  const num = document.getElementById(`and-baja-${rowIndex}`);
  if (num) animarContador(num, nueva);
  const numDt = document.getElementById(`and-baja-dt-${rowIndex}`);
  if (numDt) animarContador(numDt, nueva);
  const total = allAndamios.reduce((sum, x) => sum + (x.bajas || 0), 0);
  const totalEl = document.getElementById('and-total');
  if (totalEl) animarContador(totalEl, total);
  const totalDtEl = document.getElementById('and-dt-total');
  if (totalDtEl) animarContador(totalDtEl, total);

  try {
    await _andEscrituraRemota('and_set_baja', { row: rowIndex, bajas: nueva });
  } catch (e) {
    toast('No se pudo guardar: ' + e.message, 'error');
    it.bajas = nueva - delta;
    if (num) num.textContent = it.bajas;
    if (numDt) numDt.textContent = it.bajas;
  }
}

function andEditarBajaInline(rowIndex, spanEl) {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  if (spanEl.tagName === 'INPUT') return;

  const valorActual = spanEl.textContent;
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '0';
  input.className = 'and-num-input';
  input.value = valorActual;
  input.id = spanEl.id;
  spanEl.replaceWith(input);
  input.focus();
  input.select();

  let resuelto = false;
  const confirmar = () => {
    if (resuelto) return;
    resuelto = true;
    const nueva = Math.max(0, parseInt(input.value) || 0);
    andSetBajaAbsoluta(rowIndex, nueva);
  };
  input.addEventListener('blur', confirmar);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { resuelto = true; andRenderLista(); }
  });
}

async function andSetBajaAbsoluta(rowIndex, nueva) {
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  if (!it) return;
  const anterior = it.bajas;
  it.bajas = nueva;
  andRenderLista();

  try {
    await _andEscrituraRemota('and_set_baja', { row: rowIndex, bajas: nueva });
    toast('✓ Bajas actualizadas');
  } catch (e) {
    it.bajas = anterior;
    toast('No se pudo guardar: ' + e.message, 'error');
    andRenderLista();
  }
}

// ── Nuevo tipo de pieza ────────────────────────────────────────
function andAbrirNuevo() {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  document.getElementById('and-nuevo-nombre').value = '';
  document.getElementById('and-nuevo-cantidad').value = '0';
  document.getElementById('and-nuevo-obs').value = '';
  document.getElementById('and-nuevo-sistema').value = 'Europeo';
  _andNuevoFoto = null;
  const prev = document.getElementById('and-nuevo-foto-preview');
  prev.innerHTML = ''; prev.style.display = 'none';
  openPanel('panel-and-nuevo');
}

function onAndNuevoFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _andNuevoFoto = { b64: c.b64, name: c.name, mimeType: c.mimeType };
    const prev = document.getElementById('and-nuevo-foto-preview');
    prev.style.display = 'block';
    prev.innerHTML = `<img src="${c.previewUrl}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px;margin-top:8px">`;
  }).catch(e => { console.error('[AND NUEVO FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

async function andGuardarNuevo() {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  const nombre = document.getElementById('and-nuevo-nombre').value.trim();
  const cantidad = parseInt(document.getElementById('and-nuevo-cantidad').value) || 0;
  const obs = document.getElementById('and-nuevo-obs').value.trim();
  const sistema = document.getElementById('and-nuevo-sistema').value || 'Europeo';
  if (!nombre) { toast('El nombre de la pieza es obligatorio', 'error'); document.getElementById('and-nuevo-nombre').focus(); return; }

  const btn = document.querySelector('#panel-and-nuevo .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    toast('Guardando...', 'loading');
    // Se agrega primero sin foto para conocer la fila real (rowIndex) donde quedó
    const resp = await _andEscrituraRemota('and_nuevo', { tipo: nombre, cantidad, obs, sistema });
    const nuevaFila = resp.row;

    let fotoNombre = '';
    if (_andNuevoFoto) {
      if (btn) btn.textContent = 'Subiendo foto...';
      try {
        const andFolder = await findOrCreateFolder('andamios', 'Andamios', DRIVE_INV_FOLDER);
        const folderId = await findOrCreateFolder('andamios', nombre.replace(/[^a-zA-Z0-9 ]+/g,'').trim() || nombre, andFolder);
        const ext = _andNuevoFoto.name.split('.').pop() || 'jpg';
        const fileName = `AND_${nombre.replace(/[^a-zA-Z0-9]+/g,'_')}_${Date.now()}.${ext}`;
        const r = await driveUpload('andamios', folderId, fileName, _andNuevoFoto.mimeType, _andNuevoFoto.b64, false);
        fotoNombre = r.name;
      } catch (fe) { toast('Tipo guardado, pero la foto falló: ' + fe.message, 'error'); }
    }

    await andCargar();
    if (fotoNombre && nuevaFila) {
      await _andEscrituraRemota('and_set_foto', { row: nuevaFila, foto: fotoNombre });
      await andCargar();
    }

    toast('✓ Tipo de pieza agregado');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-and-nuevo');
    const idx = _panelStack.lastIndexOf('panel-and-nuevo');
    if (idx !== -1) _panelStack.splice(idx, 1);
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Editar tipo existente ───────────────────────────────────────
async function andAbrirEditar(rowIndex) {
  const it = allAndamios.find(x => x.rowIndex === rowIndex);
  if (!it) return;
  andItemActual = it;

  document.getElementById('and-edit-row').value = it.rowIndex;
  document.getElementById('and-edit-nombre').value = it.tipo;
  document.getElementById('and-edit-cantidad').value = it.cantidad || 0;
  document.getElementById('and-edit-obs').value = it.obs || '';
  document.getElementById('and-edit-sistema').value = it.sistema || 'Europeo';
  _andEditFoto = null;
  const prev = document.getElementById('and-edit-foto-preview');
  prev.innerHTML = ''; prev.style.display = 'none';

  // Sin vista separada de "solo ver" en este panel: para viewer/mover se
  // deshabilitan los campos en vez de dejarlos editables sin poder guardar.
  const soloLectura = _andSoloLectura();
  ['and-edit-nombre', 'and-edit-cantidad', 'and-edit-obs', 'and-edit-sistema'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = soloLectura;
  });
  const fotoRow = document.getElementById('and-edit-foto-row');
  if (fotoRow) fotoRow.style.display = soloLectura ? 'none' : '';

  openPanel('panel-and-edit');
}

function onAndEditFotoSelected(input) {
  if (!input.files || !input.files.length) return;
  const file = input.files[0];
  _comprimirImagen(file).then(c => {
    _andEditFoto = { b64: c.b64, name: c.name, mimeType: c.mimeType };
    const prev = document.getElementById('and-edit-foto-preview');
    prev.style.display = 'block';
    prev.innerHTML = `<img src="${c.previewUrl}" style="width:100%;max-height:160px;object-fit:cover;border-radius:10px;margin-top:8px">`;
  }).catch(e => { console.error('[AND EDIT FOTO]', e.message); toast('No se pudo procesar la foto', 'error'); });
  input.value = '';
}

async function andGuardarEdit() {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  const row = parseInt(document.getElementById('and-edit-row').value);
  const nombre = document.getElementById('and-edit-nombre').value.trim();
  const cantidad = parseInt(document.getElementById('and-edit-cantidad').value) || 0;
  const obs = document.getElementById('and-edit-obs').value.trim();
  const sistema = document.getElementById('and-edit-sistema').value || 'Europeo';
  if (!row) return;
  if (!nombre) { toast('El nombre de la pieza es obligatorio', 'error'); document.getElementById('and-edit-nombre').focus(); return; }

  const btn = document.querySelector('#panel-and-edit .pnl-action');
  if (btn) btnEstado(btn, 'cargando');

  try {
    toast('Guardando...', 'loading');
    await _andEscrituraRemota('and_editar', { row, tipo: nombre, obs, sistema });
    // La cantidad se guarda aparte, con la acción que SOLO toca COLIMA y
    // recalcula el total sumando todas las ubicaciones (no pisa ni borra
    // el resto si la pieza tiene stock repartido en otras obras).
    if (cantidad !== (andItemActual ? andItemActual.cantidad : 0)) {
      await _andEscrituraRemota('and_set_cantidad', { row, cantidad });
    }

    if (_andEditFoto) {
      if (btn) btn.textContent = 'Subiendo foto...';
      try {
        const andFolder = await findOrCreateFolder('andamios', 'Andamios', DRIVE_INV_FOLDER);
        const folderId = await findOrCreateFolder('andamios', nombre.replace(/[^a-zA-Z0-9 ]+/g,'').trim() || nombre, andFolder);
        const ext = _andEditFoto.name.split('.').pop() || 'jpg';
        const fileName = `AND_${nombre.replace(/[^a-zA-Z0-9]+/g,'_')}_${Date.now()}.${ext}`;
        const r = await driveUpload('andamios', folderId, fileName, _andEditFoto.mimeType, _andEditFoto.b64, false);
        await _andEscrituraRemota('and_set_foto', { row, foto: r.name });
      } catch (fe) { toast('Guardado, pero la foto falló: ' + fe.message, 'error'); }
    }

    toast('✓ Guardado');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-and-edit');
    const idx = _panelStack.lastIndexOf('panel-and-edit');
    if (idx !== -1) _panelStack.splice(idx, 1);

    // Actualización local optimista — igual que en Inventario/Containers.
    // Ojo con "cantidad" puntualmente: el total real depende de que el
    // servidor sume TODAS las ubicaciones de la pieza (no solo lo que se
    // acaba de escribir), así que acá se muestra el valor tipeado como
    // adelanto, y la recarga de fondo lo corrige solo si en realidad
    // había stock repartido en otras obras que cambia el total real.
    const itemLocal = allAndamios.find(i => i.rowIndex === row);
    if (itemLocal) {
      itemLocal.tipo = nombre; itemLocal.obs = obs; itemLocal.sistema = sistema; itemLocal.cantidad = cantidad;
      if (_andEditFoto) itemLocal.foto = _andEditFoto.name; // nombre real puede diferir un toque (fecha), la recarga lo ajusta
      andItemActual = itemLocal;
    }
    andRenderLista();

    andCargar().catch(e => console.warn('[ANDAMIOS] Recarga de fondo falló:', e.message));
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// ── Importación inicial del catálogo Andamio Europeo (Alzatec) ──────────
// Sube cada foto a Drive y agrega la fila correspondiente en la hoja ANDAMIOS.
// Pensada para ejecutarse una sola vez; el botón se oculta solo apenas hay datos.
// Carga andamios-seed.js bajo demanda (800KB con las fotos del catálogo).
// Ya no se incluye como <script> fijo en index.html para que el resto de la
// app (Flota, Inventario, Containers, Movimientos) no tenga que descargar y
// parsear ese peso en CADA apertura, aunque el catálogo ya esté importado.
function _andCargarSeedScript() {
  if (typeof ANDAMIOS_SEED !== 'undefined') return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = 'andamios-seed.js';
    s.onload = () => resolve(typeof ANDAMIOS_SEED !== 'undefined');
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}

async function andImportarSeed() {
  if (_andSoloLectura()) { toast('Sin permisos para modificar', 'error'); return; }
  if (typeof ANDAMIOS_SEED === 'undefined') {
    toast('Cargando catálogo (una vez)...', 'loading');
    const ok = await _andCargarSeedScript();
    if (!ok) { toast('No se pudo cargar el catálogo a importar. Revisa tu conexión.', 'error'); return; }
  }
  if (allAndamios.length > 0) {
    if (!confirm('Ya hay piezas cargadas. ¿Importar de todos modos? Esto puede crear tipos duplicados.')) return;
  } else {
    if (!confirm(`Se importarán ${ANDAMIOS_SEED.length} tipos de pieza (Andamio Europeo + Multidireccional) con sus fotos y cantidades del proyecto. Los tipos sin foto disponible se crean igual, solo sin miniatura. ¿Continuar?`)) return;
  }

  const btns = document.querySelectorAll('#and-import-bar .action-btn, #and-dt-import-bar .action-btn');
  btns.forEach(b => b.disabled = true);

  let folderId = DRIVE_INV_FOLDER;
  let andFolderRoot = DRIVE_INV_FOLDER;
  try { andFolderRoot = await findOrCreateFolder('andamios', 'Andamios', DRIVE_INV_FOLDER); } catch (e) {}

  let ok = 0, fallidos = 0;
  for (let i = 0; i < ANDAMIOS_SEED.length; i++) {
    const item = ANDAMIOS_SEED[i];
    btns.forEach(b => b.textContent = `Importando ${i + 1}/${ANDAMIOS_SEED.length}: ${item.tipo}...`);
    toast(`Importando: ${item.tipo}`);

    let fotoNombre = '';
    if (item.fotoB64) {
      try {
        folderId = await findOrCreateFolder('andamios', item.tipo.replace(/[^a-zA-Z0-9 ]+/g,'').trim() || item.tipo, andFolderRoot);
        const fileName = `AND_${item.tipo.replace(/[^a-zA-Z0-9]+/g, '_')}.jpg`;
        const r = await driveUpload('andamios', folderId, fileName, 'image/jpeg', item.fotoB64, false);
        fotoNombre = r.name;
      } catch (fe) { console.warn('[ANDAMIOS SEED] Foto falló para', item.tipo, fe.message); }
    }

    try {
      const resp = await _andEscrituraRemota('and_nuevo', { tipo: item.tipo, cantidad: item.cantidad, obs: item.obs || '', sistema: item.sistema || 'Europeo' });
      if (fotoNombre && resp.row) {
        await _andEscrituraRemota('and_set_foto', { row: resp.row, foto: fotoNombre });
      }
      ok++;
    } catch (e) {
      fallidos++;
      console.warn('[ANDAMIOS SEED] Fila falló para', item.tipo, e.message);
    }
  }

  btns.forEach(b => { b.disabled = false; b.textContent = '⬇ Importar catálogo completo (Europeo + Multidireccional)'; });
  toast(`✓ Importación terminada: ${ok} piezas agregadas${fallidos ? `, ${fallidos} con error` : ''}`);
  await andCargar();
}



// ── Despiece del andamio europeo (catálogo Alzatec, pág. 17) ──
// Visor propio con zoom por botones y doble toque, porque la app bloquea el
// pellizco del navegador (viewport user-scalable=no). La imagen se precachea
// en el service worker, así que abre aunque no haya señal en obra.
let _despieceZoom = 1;
function andVerDespiece() {
  let ov = document.getElementById('despiece-ov');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'despiece-ov';
    ov.className = 'despiece-ov';
    ov.innerHTML = `
      <div class="despiece-bar">
        <span class="t">Despiece andamio europeo</span>
        <button onclick="_despieceZ(-0.5)" aria-label="Alejar">−</button>
        <button onclick="_despieceZ(0.5)" aria-label="Acercar">+</button>
        <button onclick="andCerrarDespiece()" aria-label="Cerrar">✕</button>
      </div>
      <div class="despiece-scroll" id="despiece-scroll"><img id="despiece-img" src="despiece-andamio-europeo.jpg" alt="Despiece andamio europeo"></div>`;
    document.body.appendChild(ov);
    document.getElementById('despiece-img').addEventListener('dblclick', () => _despieceZ(_despieceZoom >= 2.5 ? -9 : 1));
  }
  ov.style.display = 'flex';
  _despieceZoom = 1;
  _despieceAplicar();
  document.getElementById('despiece-scroll').scrollTop = 0;
}
function _despieceZ(d) { _despieceZoom = Math.min(4, Math.max(1, _despieceZoom + d)); _despieceAplicar(); }
function _despieceAplicar() {
  const img = document.getElementById('despiece-img');
  if (img) img.style.width = (_despieceZoom * 100) + '%';
}
function andCerrarDespiece() {
  const ov = document.getElementById('despiece-ov');
  if (ov) ov.style.display = 'none';
}
