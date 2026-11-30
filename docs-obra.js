// ═══════════════════════════════════════════════════════
// DOCUMENTOS POR OBRA (admin, o quien tenga el rol "documentos" en USUARIOS)
// Elige una obra/ubicación y la app arma un zip con la ficha técnica,
// el manual, el PTS y el registro de difusión SOLO de los modelos de
// equipo que están en esa obra (una carpeta por modelo, sin repetidos).
// El zip lo arma el Apps Script (acción docs_obra) a partir del zip
// maestro "Manuales-y-PTS-LST.zip" que está en Drive.
// La relación equipo → carpeta está en docs-obra-indice.js.
// ═══════════════════════════════════════════════════════

const _dobraEsc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const _dobraNorm = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\.0$/, '').replace(/[^A-Z0-9]/g, '');
const _dobraClave = (i) => `${_dobraNorm(i.equipo)}|${_dobraNorm(i.marca)}|${_dobraNorm(i.modelo)}`;
const _dobraObraKey = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

// Todas las listas de equipos que tienen documentos (Andamios y Containers no)
function _dobraFuentes() {
  return [
    { modulo: 'Flota',                lista: () => (typeof allEquipos !== 'undefined' ? allEquipos : []),           cod: i => i.patente },
    { modulo: 'Generadores',          lista: () => (typeof allGeneradores !== 'undefined' ? allGeneradores : []),   cod: i => i.codigo || i.num },
    { modulo: 'Maquinaria menor',     lista: () => (typeof allMaqMenor !== 'undefined' ? allMaqMenor : []),         cod: i => i.codigo || i.numIdent || i.num },
    { modulo: 'Herramientas',         lista: () => (typeof allHerramientas !== 'undefined' ? allHerramientas : []), cod: i => i.codigo || i.numIdent || i.num },
    { modulo: 'Equipos topográficos', lista: () => (typeof allTopografico !== 'undefined' ? allTopografico : []),   cod: i => i.codigo || i.numIdent || i.num },
  ];
}

// Ubicación efectiva de un equipo. En Flota la ubicación la pone el GPS (no existe
// una zona por obra), así que se usa el destino del ÚLTIMO movimiento registrado del
// vehículo (en tránsito o recibido); si nunca se movió, queda la ubicación del GPS.
function _dobraUbicacion(f, i) {
  if (f.modulo === 'Flota') {
    const pat = _dobraNorm(i.patente);
    const movs = (typeof allMovimientos !== 'undefined' ? allMovimientos : [])
      .filter(m => m.tipoEquipo === 'Maquinaria' && _dobraNorm(m.codigoEquipo) === pat && String(m.destino || '').trim());
    if (pat && movs.length) return movs.sort((a, b) => b.rowIndex - a.rowIndex)[0].destino;
  }
  return i.ubicacion;
}

// Estado legible de un equipo (Flota viene ya interpretado; el resto es texto libre de la hoja)
function _dobraEstado(f, i) {
  let txt, cls = '';
  if (f.modulo === 'Flota') {
    txt = (typeof ESTADO_LABEL !== 'undefined' && ESTADO_LABEL[i.estado]) || i.estadoRaw || 'Sin dato';
    cls = i.estado === 'op' ? 'op' : (i.estado === 'obs' ? 'obs' : (i.estado === 'det' ? 'det' : ''));
  } else {
    txt = String(i.estado || '').trim() || 'Sin dato';
    const t = txt.toLowerCase();
    cls = /revis|observ|falla/.test(t) ? 'rev' : (/operativ/.test(t) ? 'op' : (/deten|baja|repar|malo/.test(t) ? 'det' : ''));
  }
  return { txt, cls };
}

// Equipos de una obra (key normalizada de la ubicación) →
// [{modulo,codigo,equipo,marca,modelo,carpeta,estado,estadoCls,ubicacion}]
function _dobraEquiposDe(obraKey) {
  const out = [];
  _dobraFuentes().forEach(f => f.lista().forEach(i => {
    const ub = _dobraUbicacion(f, i);
    if (_dobraObraKey(ub) !== obraKey) return;
    const carpeta = DOCS_OBRA_INDICE[_dobraClave(i)] || '';
    const est = _dobraEstado(f, i);
    out.push({ modulo: f.modulo, codigo: String(f.cod(i) || ''), equipo: i.equipo || '', marca: i.marca || '', modelo: i.modelo || '', carpeta,
      estado: est.txt, estadoCls: est.cls, ubicacion: String(ub || '') });
  }));
  return out;
}

function _dobraPuede() {
  return userRole === 'admin' || (typeof userRoles !== 'undefined' && (userRoles.includes('documentos') || userRoles.includes('documentos-viewer')));
}

const _dobraArchivos = {};   // obraKey → { carpetaNNN: [{tipo,nombre,url}] } (último armado en esta sesión)
const _dobraLinks = {};      // obraKey → { carpetaUrl, downloadUrl, url, nombre }

function dobraAbrir() {
  if (!_dobraPuede()) { toast('No tienes permiso para ver esto. Pídeselo al administrador.', 'error'); return; }
  const obras = new Map();   // key → { label, n }
  _dobraFuentes().forEach(f => f.lista().forEach(i => {
    const lab = String(_dobraUbicacion(f, i) || '').trim();
    if (!lab) return;
    const k = _dobraObraKey(lab);
    if (!obras.has(k)) obras.set(k, { label: lab, n: 0 });
    obras.get(k).n++;
  }));
  const sel = document.getElementById('dobra-obra');
  sel.innerHTML = '<option value="">Elige una obra o ubicación…</option>' +
    [...obras.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label, 'es'))
      .map(([k, o]) => `<option value="${_dobraEsc(k)}">${_dobraEsc(o.label)} (${o.n})</option>`).join('');
  document.getElementById('dobra-resumen').innerHTML = '';
  document.getElementById('dobra-resultado').innerHTML = '';
  document.getElementById('dobra-lista').innerHTML = '';
  document.getElementById('dobra-btn').style.display = 'none';
  openPanel('panel-dobra');
}

function dobraElegir() {
  const k = document.getElementById('dobra-obra').value;
  const box = document.getElementById('dobra-resumen');
  document.getElementById('dobra-resultado').innerHTML = '';
  if (!k) { box.innerHTML = ''; document.getElementById('dobra-lista').innerHTML = ''; document.getElementById('dobra-btn').style.display = 'none'; return; }
  const eq = _dobraEquiposDe(k);
  const con = eq.filter(e => e.carpeta);
  const modelos = new Set(con.map(e => e.carpeta));
  const sin = eq.length - con.length;
  box.innerHTML =
    `<div class="field-row"><span class="fl">Equipos en la obra</span><span class="fv">${eq.length}</span></div>` +
    `<div class="field-row"><span class="fl">Modelos con documentos</span><span class="fv"><b style="color:#2e7d32">${modelos.size}</b></span></div>` +
    (sin ? `<div class="field-row"><span class="fl">Sin documentos</span><span class="fv"><b style="color:#c62828">${sin}</b></span></div>` : '');
  document.getElementById('dobra-btn').style.display = modelos.size ? '' : 'none';
  _dobraRenderResultado(k);
  _dobraRenderLista(k);
}

function _dobraRenderResultado(k) {
  const res = document.getElementById('dobra-resultado');
  const l = _dobraLinks[k];
  if (!l) { res.innerHTML = '<div class="nota">Aprieta «Preparar documentos de la obra» para dejar listos los documentos y poder abrirlos uno por uno. Toma unos segundos (la primera vez de cada obra, más).</div>'; return; }
  res.innerHTML =
    (l.carpetaUrl ? `<a class="dobra-btn dobra-btn--lleno" href="${_dobraEsc(l.carpetaUrl)}" target="_blank" rel="noopener">Ir a la carpeta en Drive</a>` : '') +
    `<a class="dobra-btn" href="${_dobraEsc(l.downloadUrl)}" target="_blank" rel="noopener">Descargar todo (zip)</a>` +
    (l.faltantes && l.faltantes.length ? `<div class="nota" style="margin-top:8px;color:#c62828">No se encontraron en el zip maestro las carpetas: ${l.faltantes.map(_dobraEsc).join(', ')}</div>` : '');
}

function _dobraRenderLista(k) {
  const cont = document.getElementById('dobra-lista');
  const eq = _dobraEquiposDe(k).sort((a, b) => (a.modulo + a.equipo).localeCompare(b.modulo + b.equipo, 'es'));
  const arch = _dobraArchivos[k] || null;
  const ORDEN = ['Ficha técnica', 'Manual', 'PTS', 'Registro de difusión'];
  cont.innerHTML = eq.map(e => {
    const nombre = [e.equipo, e.marca, e.modelo].filter(Boolean).join(' · ');
    let docs;
    if (!e.carpeta) docs = '<span class="dobra-doc dobra-doc--no">Sin documentos para este modelo</span>';
    else if (!arch) docs = '<span class="dobra-doc dobra-doc--no">Prepara los documentos para abrirlos</span>';
    else {
      const lista = (arch[e.carpeta] || []).slice().sort((a, b) => ORDEN.indexOf(a.tipo) - ORDEN.indexOf(b.tipo));
      docs = lista.length ? lista.map(d => `<a class="dobra-doc" href="${_dobraEsc(d.url)}" target="_blank" rel="noopener">${_dobraEsc(d.tipo)}</a>`).join('')
                          : '<span class="dobra-doc dobra-doc--no">No encontrado en el zip maestro</span>';
    }
    return `<div class="dobra-eq">
      <div class="dobra-eq-top"><div class="dobra-eq-nombre">${_dobraEsc(nombre)}</div><span class="dobra-est${e.estadoCls ? ' dobra-est--' + e.estadoCls : ''}">${_dobraEsc(e.estado)}</span></div>
      <div class="dobra-eq-meta">${_dobraEsc(e.modulo)}${e.codigo ? ' · ' + _dobraEsc(e.codigo) : ''} · ${_dobraEsc(e.ubicacion)}</div>
      <div class="dobra-docs">${docs}</div>
    </div>`;
  }).join('');
}

let _dobraCorriendo = false;
async function dobraGenerar() {
  if (_dobraCorriendo) return;
  if (!_dobraPuede()) { toast('No tienes permiso para esto', 'error'); return; }
  const sel = document.getElementById('dobra-obra');
  const k = sel.value;
  if (!k) return;
  const obra = sel.options[sel.selectedIndex].textContent.replace(/\s*\(\d+\)\s*$/, '');
  const eq = _dobraEquiposDe(k);
  const carpetas = [...new Set(eq.filter(e => e.carpeta).map(e => e.carpeta))];
  if (!carpetas.length) { toast('Esa obra no tiene equipos con documentos', 'error'); return; }
  const btn = document.getElementById('dobra-btn');
  const res = document.getElementById('dobra-resultado');
  _dobraCorriendo = true; btn.disabled = true;
  res.innerHTML = '<div class="nota">Preparando los documentos… puede tardar hasta un par de minutos la primera vez. No cierres la app.</div>';
  try {
    const r = await _appsScriptCall('docs_obra', { obra, carpetas, items: eq });
    if (!r.success) throw new Error(r.error || 'No se pudieron preparar los documentos');
    _dobraArchivos[k] = r.archivosPorCarpeta || {};
    _dobraLinks[k] = { carpetaUrl: r.carpetaUrl, downloadUrl: r.downloadUrl, url: r.url, nombre: r.nombre, faltantes: r.faltantes };
    _dobraRenderResultado(k);
    _dobraRenderLista(k);
    toast('Documentos listos', 'ok');
  } catch (e) {
    res.innerHTML = `<div class="nota" style="color:#c62828">${_dobraEsc(e.message || e)}</div>`;
  } finally {
    _dobraCorriendo = false; btn.disabled = false;
  }
}
