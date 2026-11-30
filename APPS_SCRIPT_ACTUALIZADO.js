// ============================================================
// APPS SCRIPT — LST Flota (versión GET — sin CORS)
// INSTRUCCIONES:
// 1. Extensiones → Apps Script → borrar todo → pegar esto
// 2. 💾 Guardar
// 3. Implementar → Administrar implementaciones → ✏️ → Nueva versión → Implementar
//    (Ejecutar como: "Yo" / Quién tiene acceso: "Cualquier usuario")
// ============================================================

// ID de la planilla — el mismo que SHEET_ID en config.js del lado del cliente.
const SHEET_ID = '1H95qzHeDfnJ0AWc5SK0jU_QkLGolg9_NzNbu4eTRIaw';
const SHEET_ANDAMIOS = 'ANDAMIOS';
const SHEET_USUARIOS = 'USUARIOS';
const SHEET_AND_HIST = 'AND-HISTORIAL'; // historial de cambios de cantidad de Andamios
const SHEET_AND_UBIC = 'AND-UBICACIONES'; // cantidad por pieza + ubicación (obra/bodega)

function doGet(e) {
  if (e.parameter && e.parameter.accion) {
    if (e.parameter.accion === 'sheet_write' || e.parameter.accion === 'sheet_append') {
      return manejarEscrituraGenerica(e.parameter);
    }
    if (e.parameter.accion === 'mi_rol' || e.parameter.accion === 'sheet_read' || e.parameter.accion === 'comb_equipos') {
      return manejarLecturaBodeguero(e.parameter);
    }
    if (e.parameter.accion === 'docs_obra') {
      return manejarDocsObra(e.parameter);
    }
    if (e.parameter.accion.indexOf('drive_') === 0) {
      return manejarDriveGenerico(e.parameter);
    }
    return manejarAccionAndamios(e.parameter);
  }

  // Ping simple
  if (!e.parameter || !e.parameter.fileName) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok' }))
      .setMimeType(ContentService.MimeType.JSON);
  }

  // Subida de archivo via GET params
  try {
    const fileName = e.parameter.fileName;
    const folderId = e.parameter.folderId;
    const mimeType = e.parameter.mimeType || 'application/octet-stream';
    const fileData = e.parameter.fileData;

    console.log('doGet subida:', fileName, folderId, mimeType, 'bytes base64:', fileData ? fileData.length : 0);

    const fileBytes = Utilities.base64Decode(fileData);

    let folder;
    try {
      folder = DriveApp.getFolderById(folderId);
    } catch(err) {
      folder = DriveApp.getRootFolder();
    }

    // Eliminar versión anterior
    const existing = folder.getFilesByName(fileName);
    while (existing.hasNext()) existing.next().setTrashed(true);

    const blob = Utilities.newBlob(fileBytes, mimeType, fileName);
    const file  = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    console.log('Archivo creado:', file.getId());

    return ContentService
      .createTextOutput(JSON.stringify({
        success: true,
        id:   file.getId(),
        name: file.getName(),
        link: file.getUrl()
      }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch(err) {
    console.log('ERROR:', err.toString());
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  // Mantener POST también por compatibilidad
  try {
    const data = JSON.parse(e.postData.contents);
    const fakeGet = { parameter: data };
    return doGet(fakeGet);
  } catch(err) {
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

// ============================================================
// ESCRITURA SERVER-SIDE PARA ANDAMIOS
// ------------------------------------------------------------
// Permite que alguien con rol 'admin' o 'andamios' en la hoja USUARIOS
// pueda contar/agregar/editar/eliminar piezas SIN necesitar permiso de
// Editor directo sobre la planilla — el script se ejecuta con los
// permisos del dueño (quien lo implementó), y valida el rol de quien
// llama antes de escribir nada.
//
// Verificación de identidad: el cliente manda su access_token de Google
// (el mismo que ya usa para leer datos). Este script le pregunta a Google
// mismo a quién pertenece ese token (UrlFetchApp a userinfo) — así el
// email no se puede falsificar desde el navegador, viene verificado por
// Google. Con ese email confirmado, se busca el rol en la hoja USUARIOS.
// ============================================================

function _jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Le pregunta a Google a qué cuenta pertenece este access_token.
// Devuelve el email en minúsculas, o null si el token no es válido/expiró.
//
// Usa 'tokeninfo' primero (NO requiere que el token tenga scope de
// email/profile — funciona siempre con cualquier token válido, es el mismo
// método que ya usa el cliente para esto). 'userinfo' queda solo de
// respaldo, porque ese sí necesita scope adicional y puede fallar con
// "insufficient scope" aunque el token sea válido.
function _emailVerificadoDesdeToken(accessToken) {
  if (!accessToken) return null;
  // Caché 5 min por token (hash): evita 1 llamada a tokeninfo por cada
  // escritura/subida — antes cada foto o guardado hacía 10+ verificaciones.
  let ckey = null;
  try {
    ckey = 'tk_' + Utilities.base64EncodeWebSafe(
      Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, accessToken));
    const hit = CacheService.getScriptCache().get(ckey);
    if (hit) return hit;
  } catch (e) { ckey = null; }
  const _email = _emailVerificadoSinCache(accessToken);
  if (_email && ckey) { try { CacheService.getScriptCache().put(ckey, _email, 300); } catch (e) {} }
  return _email;
}
function _emailVerificadoSinCache(accessToken) {
  try {
    const res = UrlFetchApp.fetch(
      'https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=' + encodeURIComponent(accessToken),
      { muteHttpExceptions: true }
    );
    if (res.getResponseCode() === 200) {
      const data = JSON.parse(res.getContentText());
      const email = (data.email || '').toLowerCase().trim();
      if (email) return email;
    }
  } catch (err) { /* sigue al respaldo */ }

  try {
    const res2 = UrlFetchApp.fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken },
      muteHttpExceptions: true,
    });
    if (res2.getResponseCode() === 200) {
      const data2 = JSON.parse(res2.getContentText());
      return (data2.email || '').toLowerCase().trim() || null;
    }
  } catch (err) { /* nada más que intentar */ }

  return null;
}

// Busca el rol de un email en la hoja USUARIOS (col A=email, col B=rol).
function _rolDe(email) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_USUARIOS);
  if (!sh || sh.getLastRow() < 2) return 'viewer';
  const filas = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  const fila = filas.find(r => (r[0] || '').toString().toLowerCase().trim() === email);
  const rol = fila ? (fila[1] || '').toString().toLowerCase().trim() : '';
  return rol || 'viewer';
}

// ============================================================
// ESCRITURA SERVER-SIDE GENÉRICA — PARA TODA LA APP
// ------------------------------------------------------------
// Lo mismo que ya se hacía solo para Andamios (más abajo), pero
// generalizado: writeSheet()/appendSheet() del cliente (usadas por TODOS
// los módulos: Flota, Inventario, Containers, Movimientos, Bitácora,
// Arriendos) mandan la escritura acá en vez de escribir directo a
// Sheets con el token de quien esté usando la app — así nadie necesita
// que le compartan la planilla como Editor para poder guardar nada,
// solo necesita su rol correspondiente cargado en la hoja USUARIOS.
//
// El cliente sigue armando el mismo "range" de siempre, con la hoja
// entre comillas simples (ej. "'ARRIENDOS'!A5:P5") — acá se separa el
// nombre de hoja de ese range para saber contra qué rol de módulo
// validar. Si el día de mañana se agrega una hoja nueva, agregar su
// nombre a este mapeo (si no está, por seguridad NO se deja escribir).
const ROL_REQUERIDO_POR_HOJA = {
  'MAQUINARIA':            'flota',
  'MANTENCIONES':          'flota',
  'GENERADORES':           'inventario',
  'MAQUINARIA MENOR':      'inventario',
  'HERRAMIENTAS':          'inventario',
  'EQUIPOS TOPOGRAFICOS':  'inventario',
  'MANT-GEN':              'inventario', // eventos de generadores
  'CONTENEDORES':          'containers',
  'MOVIMIENTOS':           'mover',
  'BITACORA':              'chofer',
  'COMBUSTIBLE':           'chofer',
  'CHECKLIST':             'chofer',
  'ARRIENDOS':             'arriendos',
  'COMB-OBRA':             'bodeguero',
  'EQUIPOS-EXTERNOS':      'bodeguero',
  'ANDAMIOS':              'andamios',
  'AND-UBICACIONES':       'andamios',
  'AND-HISTORIAL':         'andamios',
};

// Hojas que el Apps Script crea solo (con su fila de encabezados) si no existen.
const HOJAS_AUTOCREAR = {
  'COMB-OBRA': ['ID','FECHA','OBRA','ORIGEN','IDENT','DESCRIPCION','EMPRESA','LITROS','KM_HORAS','RECIBIO','OBSERVACIONES','REGISTRADO_POR','HORA'],
  'EQUIPOS-EXTERNOS': ['ID','EMPRESA','TIPO','IDENT','DESCRIPCION','OBRA','ESTADO','REGISTRADO_POR'],
  'CHECKLIST': ['ID','FECHA','HORA','PATENTE','TIPO_CHECKLIST','CHOFER','KM_HORAS','RESULTADO','N_FALLAS','DETALLE','FOTOS_GENERALES','OBSERVACIONES','REGISTRADO_POR'],
};

// Mismo criterio que ya usa el cliente para decidir qué puede hacer cada
// persona (ver checkUserRole en app-v2.js): la celda de rol puede traer
// varios roles separados por coma ("flota,containers"), "admin" pasa
// cualquier chequeo, y cualquier otro rol solo pasa el que sea el suyo.
function _tienePermisoParaHoja(email, sheetName) {
  // DATOS (ajuste de valor real por GPS) es un caso aparte, admin
  // únicamente sin excepción — ya lo era del lado del cliente, esto solo
  // lo respalda del lado del servidor.
  if (sheetName === 'DATOS') return _esAdmin(email);

  const rolNecesario = ROL_REQUERIDO_POR_HOJA[sheetName];
  if (!rolNecesario) return false; // hoja no reconocida: por las dudas, no se deja escribir
  return _tienePermisoParaModulo(email, rolNecesario);
}

// Lee la celda de rol de una persona (col A=email, col B=rol) y la separa
// en tokens — la celda puede traer varios roles separados por coma
// ("flota,containers"). Se usa tanto para hojas (_tienePermisoParaHoja)
// como para Drive (_tienePermisoParaModulo) — una sola fuente de verdad.
function _tokensDeRol(email) {
  // Caché de 60 s: cada acción hacía abrir la planilla y leer USUARIOS entera
  // (lo que hacía lentas las búsquedas). Un cambio de rol tarda como máximo 1 minuto en aplicarse.
  const ckey = 'rol_' + email;
  try { const hit = CacheService.getScriptCache().get(ckey); if (hit !== null) return JSON.parse(hit); } catch (e) { /* sin caché */ }
  const res = _tokensDeRolSinCache(email);
  try { CacheService.getScriptCache().put(ckey, JSON.stringify(res), 60); } catch (e) { /* sin caché */ }
  return res;
}
function _tokensDeRolSinCache(email) {
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_USUARIOS);
  if (!sh || sh.getLastRow() < 2) return [];
  const filas = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
  const fila = filas.find(r => (r[0] || '').toString().toLowerCase().trim() === email);
  const celda = fila ? (fila[1] || '').toString().toLowerCase().trim() : '';
  // Mismos alias que acepta la app (ver ALIAS_ROL en app-v2.js): si en USUARIOS
  // alguien quedó con "bitacora", "combustible" o "movimientos" (el nombre
  // visible del módulo en vez del rol real), cuenta como "chofer" / "mover".
  const ALIAS = { 'bitacora': 'chofer', 'bitácora': 'chofer', 'combustible': 'chofer', 'movimientos': 'mover', 'movimiento': 'mover' };
  return celda.split(',').map(t => t.trim()).filter(Boolean).map(t => ALIAS[t] || t);
}

// ── OBRAS ASIGNADAS AL BODEGUERO ─────────────────────────────────────────
// En la hoja USUARIOS, columna C ("OBRA") se anota la obra (o varias separadas
// por coma) de cada bodeguero. Un bodeguero SOLO puede ver y registrar en esas
// obras — se controla aquí, del lado del servidor, no en la app.
// Devuelve null si la persona NO está restringida (admin u otro rol), o la lista
// de obras permitidas (vacía = tiene rol bodeguero pero no se le asignó ninguna).
function _restriccionObra(email) {
  const tokens = _tokensDeRol(email);
  if (tokens.indexOf('admin') >= 0) return null;
  if (tokens.indexOf('bodeguero') < 0 && tokens.indexOf('bodeguero-viewer') < 0) return null;
  const ckey = 'obra_' + email;
  try { const hit = CacheService.getScriptCache().get(ckey); if (hit !== null) return JSON.parse(hit); } catch (e) { /* sin caché */ }
  let obras = [];
  const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_USUARIOS);
  if (sh && sh.getLastRow() >= 2) {
    const filas = sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues();
    const fila = filas.find(r => (r[0] || '').toString().toLowerCase().trim() === email);
    if (fila) obras = (fila[2] || '').toString().split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  }
  try { CacheService.getScriptCache().put(ckey, JSON.stringify(obras), 60); } catch (e) { /* sin caché */ }
  return obras;
}

// Texto de diagnóstico para los mensajes de "sin permiso": dice qué roles
// leyó realmente el script para ese correo en USUARIOS (y si el correo está
// repetido, caso en el que solo cuenta la PRIMERA fila encontrada).
function _diagnosticoRoles(email) {
  try {
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_USUARIOS);
    if (!sh || sh.getLastRow() < 2) return ' [USUARIOS vacía]';
    const filas = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
      .filter(r => (r[0] || '').toString().toLowerCase().trim() === email);
    if (!filas.length) return ' [este correo NO está en USUARIOS]';
    const roles = filas.map(r => '"' + (r[1] || '').toString().trim() + '"').join(' / ');
    return ' [roles en USUARIOS: ' + roles + (filas.length > 1 ? ' — OJO: el correo está repetido ' + filas.length + ' veces, solo cuenta la primera fila' : '') + ']';
  } catch (e) { return ''; }
}
function _esAdmin(email) { return _tokensDeRol(email).includes('admin'); }

// Mismo criterio que ya usa el cliente para decidir qué puede hacer cada
// persona (ver checkUserRole en app-v2.js): "admin" pasa cualquier
// chequeo, cualquier otro rol solo pasa el que sea el suyo. Se usa para
// Drive (subir/buscar/mover fotos) — para hojas de cálculo ver
// _tienePermisoParaHoja, que además sabe traducir nombre de hoja -> rol.
function _tienePermisoParaModulo(email, modulo) {
  const tokens = _tokensDeRol(email);
  if (tokens.includes('admin')) return true;
  if (!modulo) return false;
  return tokens.includes(modulo.toLowerCase());
}


// ============================================================
// LECTURA PARA EL ROL 'bodeguero' (no necesita acceso a la planilla)
// ------------------------------------------------------------
// El bodeguero no tiene que estar compartido en el Google Sheet: todo lo que
// ve el módulo "Combustible en obra" lo lee este script con los permisos del
// dueño, después de verificar el email real contra el token de Google.
//   mi_rol        → los roles de quien llama (para poder iniciar sesión)
//   sheet_read    → filas de COMB-OBRA / EQUIPOS-EXTERNOS (solo esas dos)
//   comb_equipos  → lista de equipos propios (SOLO identificación y nombre:
//                   nada de costos, RUT, ubicaciones ni documentos)
// ============================================================
function manejarLecturaBodeguero(p) {
  try {
    const email = _emailVerificadoDesdeToken(p.accessToken);
    if (!email) return _jsonOut({ success: false, error: 'Sesión de Google inválida o expirada. Vuelve a intentar.' });
    if (p.accion === 'mi_rol') return _jsonOut({ success: true, tokens: _tokensDeRol(email), obras: _restriccionObra(email) });

    if (!_tienePermisoParaModulo(email, 'bodeguero')) {
      return _jsonOut({ success: false, error: 'Tu cuenta (' + email + ') no tiene permiso para esta función.' + _diagnosticoRoles(email) });
    }
    let _ss = null;
    const ss = { getSheetByName: (n) => (_ss || (_ss = SpreadsheetApp.openById(SHEET_ID))).getSheetByName(n) };

    if (p.accion === 'sheet_read') {
      const m = (p.range || '').match(/^'([^']+)'!/);
      const nombre = m ? m[1] : '';
      if (nombre !== 'COMB-OBRA' && nombre !== 'EQUIPOS-EXTERNOS') return _jsonOut({ success: false, error: 'Hoja no permitida: ' + nombre });
      const sh = ss.getSheetByName(nombre);
      if (!sh || sh.getLastRow() < 2) return _jsonOut({ success: true, values: [], rows: [] });
      const todo = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues();
      const rest = _restriccionObra(email);
      if (rest === null) return _jsonOut({ success: true, values: todo, rows: todo.map((_, i) => i + 2) });
      // Bodeguero: solo las filas de SUS obras (y, en equipos externos, los que no tienen obra asignada).
      const colObra = nombre === 'COMB-OBRA' ? 2 : 5;
      const values = [], rows = [];
      todo.forEach((r, i) => {
        const o = (r[colObra] || '').toString().trim().toUpperCase();
        if (rest.indexOf(o) >= 0 || (nombre === 'EQUIPOS-EXTERNOS' && !o)) { values.push(r); rows.push(i + 2); }
      });
      return _jsonOut({ success: true, values: values, rows: rows });
    }

    if (p.accion === 'comb_equipos') {
      // BÚSQUEDA: nunca se entrega el listado completo de la empresa. Hay que
      // escribir al menos 2 caracteres y se devuelven como máximo 15 equipos.
      const clave = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      const q = clave(p.q);
      // Índice mínimo (patente/código + nombre) en caché 10 min: así cada búsqueda
      // no vuelve a leer la planilla. Un equipo nuevo aparece como máximo en 10 min.
      let cand = null;
      try { const hit = CacheService.getScriptCache().get('comb_idx_v1'); if (hit) cand = JSON.parse(hit); } catch (e) { cand = null; }
      if (!cand) {
        const leer = (hoja) => { const sh = ss.getSheetByName(hoja); return (sh && sh.getLastRow() > 1) ? sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getDisplayValues() : []; };
        const txt = (v) => (v == null ? '' : String(v)).trim();
        cand = [];
        leer('MAQUINARIA').forEach(r => {
          if (!txt(r[1]) || txt(r[1]).toUpperCase() === 'EQUIPO' || !txt(r[4])) return;
          cand.push({ grupo: 'Flota', ident: txt(r[4]), desc: [r[1], r[2], r[3]].map(txt).filter(Boolean).join(' '), uso: 'km' });
        });
        leer('GENERADORES').forEach(r => {
          if (!txt(r[0]) || isNaN(parseInt(r[0]))) return;
          cand.push({ grupo: 'Generadores', ident: txt(r[2]) || ('GEN-' + txt(r[0])), desc: [r[1], r[3], r[4]].map(txt).filter(Boolean).join(' '), uso: 'horas' });
        });
        try { CacheService.getScriptCache().put('comb_idx_v1', JSON.stringify(cand), 600); } catch (e) { /* >100 KB: sin caché */ }
      }
      if (q.length < 2) return _jsonOut({ success: true, equipos: [] });   // (calienta la caché y no devuelve nada)
      const out = [];
      cand.forEach(c => {
        const ci = clave(c.ident), cd = clave(c.desc);
        const pts = ci === q ? 0 : ci.indexOf(q) === 0 ? 1 : ci.indexOf(q) > 0 ? 2 : cd.indexOf(q) >= 0 ? 3 : 9;
        if (pts < 9) { c.pts = pts; out.push(c); }
      });
      out.sort((a, b) => a.pts - b.pts || a.ident.localeCompare(b.ident));
      return _jsonOut({ success: true, equipos: out.slice(0, 15) });
    }
    return _jsonOut({ success: false, error: 'Acción desconocida' });
  } catch (err) {
    return _jsonOut({ success: false, error: 'Error al leer: ' + err.toString() });
  }
}

// Handler genérico de "sheet_write" / "sheet_append" — reemplaza escribir
// directo a la API de Sheets con el token del usuario.
function manejarEscrituraGenerica(p) {
  try {
    const email = _emailVerificadoDesdeToken(p.accessToken);
    if (!email) {
      return _jsonOut({ success: false, error: 'Sesión de Google inválida o expirada. Vuelve a intentar.' });
    }

    const m = (p.range || '').match(/^'([^']+)'!(.+)$/);
    if (!m) return _jsonOut({ success: false, error: 'Rango inválido: ' + p.range });
    const sheetName = m[1];
    const celda = m[2];

    if (!_tienePermisoParaHoja(email, sheetName)) {
      return _jsonOut({ success: false, error: 'Tu cuenta (' + email + ') no tiene permiso para modificar "' + sheetName + '".' });
    }

    let sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(sheetName);
    // Hojas que se crean solas la primera vez que alguien registra algo
    // (así no hace falta que quien registra tenga permiso de editar la planilla).
    if (!sh && HOJAS_AUTOCREAR[sheetName]) {
      sh = SpreadsheetApp.openById(SHEET_ID).insertSheet(sheetName);
      sh.getRange(1, 1, 1, HOJAS_AUTOCREAR[sheetName].length).setValues([HOJAS_AUTOCREAR[sheetName]]);
    }
    if (!sh) return _jsonOut({ success: false, error: 'No se encontró la hoja "' + sheetName + '".' });

    let values;
    try { values = JSON.parse(p.values); } catch (e) { return _jsonOut({ success: false, error: 'Valores inválidos' }); }
    if (!Array.isArray(values) || !values.length) {
      return _jsonOut({ success: false, error: 'Sin valores para guardar' });
    }

    // Bodeguero: solo puede escribir en SUS obras (se valida aquí, no en la app)
    if (sheetName === 'COMB-OBRA' || sheetName === 'EQUIPOS-EXTERNOS') {
      const rest = _restriccionObra(email);
      if (rest !== null) {
        if (!rest.length) return _jsonOut({ success: false, error: 'Tu usuario no tiene una obra asignada. Pide al administrador que la anote en USUARIOS, columna C.' });
        const iObra = sheetName === 'COMB-OBRA' ? 2 : 5;
        for (let i = 0; i < values.length; i++) {
          let o = (values[i][iObra] || '').toString().trim().toUpperCase();
          if (!o && sheetName === 'EQUIPOS-EXTERNOS') { o = rest[0]; values[i][iObra] = o; }
          if (rest.indexOf(o) < 0) return _jsonOut({ success: false, error: 'No tienes permiso para registrar en la obra "' + o + '".' });
        }
        if (p.accion === 'sheet_write') {
          // Editar un equipo externo: la fila existente tiene que ser de su obra (o no tener obra)
          const fila = parseInt((celda.match(/\d+/) || ['0'])[0], 10);
          if (fila < 2 || fila > sh.getLastRow()) return _jsonOut({ success: false, error: 'Fila inválida' });
          const actual = (sh.getRange(fila, iObra + 1).getDisplayValue() || '').toString().trim().toUpperCase();
          if (actual && rest.indexOf(actual) < 0) return _jsonOut({ success: false, error: 'Ese registro es de otra obra.' });
        }
      }
    }

    if (p.accion === 'sheet_write') {
      sh.getRange(celda).setValues(values);
      return _jsonOut({ success: true });
    }

    if (p.accion === 'sheet_append') {
      // Protección contra duplicados: el cliente manda un reqId generado
      // UNA sola vez por cada intento de guardar (se reenvía igual si
      // reintenta por una falla pasajera de red, nunca cambia entre
      // reintentos de la MISMA acción). Si ese reqId ya se procesó antes
      // — quedó guardado en caché durante 10 minutos — se devuelve el
      // mismo resultado de esa vez en lugar de agregar la fila de nuevo.
      // Esto es lo que hacía que, cuando un reintento automático pasaba
      // justo después de que el guardado ya se había hecho pero la
      // respuesta se perdió en el camino (el 404 intermitente de Google),
      // la fila terminara duplicada o hasta triplicada — sobre todo se
      // notaba en Combustible, que se guarda seguido y rápido.
      const cache = CacheService.getScriptCache();
      const reqId = (p.reqId || '').toString().trim();
      if (reqId) {
        const yaHecho = cache.get('APPEND_' + reqId);
        if (yaHecho) return _jsonOut(JSON.parse(yaHecho));
      }

      // Mismo comportamiento que "append" de la API de Sheets: agrega
      // DESPUÉS de la última fila con contenido real — el rango puntual
      // que mandó el cliente (ej. "A:P") solo sirve acá para saber la
      // hoja, no la posición exacta.
      const filaLibre = sh.getLastRow() + 1;
      sh.getRange(filaLibre, 1, values.length, values[0].length).setValues(values);
      // Se devuelve la fila real donde quedó escrito (algún lugar del
      // cliente la necesita para, por ejemplo, subir después una foto al
      // container recién creado sin adivinar en qué fila cayó).
      const resultado = { success: true, row: filaLibre };
      if (reqId) cache.put('APPEND_' + reqId, JSON.stringify(resultado), 600); // 10 min
      return _jsonOut(resultado);
    }

    return _jsonOut({ success: false, error: 'Acción de escritura desconocida: ' + p.accion });
  } catch (err) {
    return _jsonOut({ success: false, error: String(err) });
  }
}

// Devuelve la hoja AND-HISTORIAL, creándola (con encabezados) la primera vez
// que se necesita — así no hay que crearla a mano en la planilla.
function _hojaHistorialAnd() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(SHEET_AND_HIST);
  if (!sh) {
    sh = ss.insertSheet(SHEET_AND_HIST);
    sh.appendRow(['Fecha', 'Fila', 'Tipo', 'Cantidad anterior', 'Cantidad nueva', 'Diferencia', 'Usuario', 'Campo']);
  } else if (!sh.getRange(1, 8).getValue()) {
    // Hojas creadas antes de agregar "Bajas": completa el encabezado que falta.
    sh.getRange(1, 8).setValue('Campo');
  }
  return sh;
}

// Registra un cambio en AND-HISTORIAL (una fila por cambio). "campo" indica
// si el cambio fue en la columna Cantidad (piezas buenas) o Bajas (piezas
// dadas de baja) — así ambos tipos de cambio quedan en la misma hoja pero
// se pueden distinguir. No registra nada si el valor no cambió realmente.
// Si falla el registro del historial, NO debe hacer fallar el guardado en
// sí — solo queda un warning en el log.
function _registrarHistorialAnd(row, tipo, anterior, nueva, email, campo) {
  if (anterior === nueva) return;
  try {
    const sh = _hojaHistorialAnd();
    const ss = SpreadsheetApp.openById(SHEET_ID);
    const fecha = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'dd/MM/yyyy HH:mm');
    const diff = nueva - anterior;
    sh.appendRow([fecha, row, tipo || '', anterior, nueva, (diff > 0 ? '+' : '') + diff, email, campo || 'Cantidad']);
  } catch (err) {
    console.log('No se pudo registrar historial de Andamios:', err);
  }
}

// Devuelve la hoja AND-UBICACIONES, creándola (con encabezados) la primera
// vez que se necesita. Una fila por cada combinación pieza+ubicación.
function _hojaUbicacionesAnd() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName(SHEET_AND_UBIC);
  if (!sh) {
    sh = ss.insertSheet(SHEET_AND_UBIC);
    sh.appendRow(['Fila', 'Tipo', 'Ubicación', 'Cantidad']);
  }
  return sh;
}

// Recalcula el total de una pieza (suma de todas sus ubicaciones) y lo
// deja escrito en la columna C de ANDAMIOS — así el resto de la app puede
// seguir leyendo un solo número sin tener que sumar nada del lado del
// cliente. Devuelve el total nuevo.
function _recalcularTotalAnd(shAndamios, row) {
  const shUbic = _hojaUbicacionesAnd();
  const datos = shUbic.getDataRange().getValues();
  let total = 0;
  for (let i = 1; i < datos.length; i++) {
    if (parseInt(datos[i][0], 10) === row) total += parseInt(datos[i][3], 10) || 0;
  }
  shAndamios.getRange(row, 3).setValue(total); // C = cantidad (total)
  return total;
}

// Fija la cantidad ABSOLUTA de una pieza en una ubicación puntual (crea la
// fila en AND-UBICACIONES si no existía) y recalcula el total. Es la base
// tanto de "and_set_cantidad" (ubicación fija "Bodega", para no romper el
// botón +/- que ya existía) como de la edición manual por ubicación.
function _fijarCantidadUbicacionAnd(shAndamios, row, ubicacion, nueva, tipoNombre, email) {
  const shUbic = _hojaUbicacionesAnd();
  const datos = shUbic.getDataRange().getValues();
  let filaSheet = -1;
  let anterior = 0;
  for (let i = 1; i < datos.length; i++) {
    if (parseInt(datos[i][0], 10) === row && (datos[i][2] || '').toString().trim().toLowerCase() === ubicacion.trim().toLowerCase()) {
      filaSheet = i + 1; // +1 porque getDataRange es 0-index y las filas de Sheets son 1-index
      anterior = parseInt(datos[i][3], 10) || 0;
      break;
    }
  }
  if (filaSheet === -1) {
    shUbic.appendRow([row, tipoNombre || '', ubicacion, nueva]);
  } else {
    shUbic.getRange(filaSheet, 4).setValue(nueva);
  }
  const total = _recalcularTotalAnd(shAndamios, row);
  if (anterior !== nueva) {
    _registrarHistorialAnd(row, tipoNombre, anterior, nueva, email, `Cantidad (${ubicacion})`);
  }
  return total;
}

// Traslada una cantidad de una ubicación a otra para una pieza — resta del
// origen y suma en el destino de forma atómica (las dos cosas se hacen o
// ninguna). Valida que el origen tenga stock suficiente antes de tocar nada.
function _trasladarUbicacionAnd(shAndamios, row, origen, destino, cantidad, tipoNombre, email) {
  const shUbic = _hojaUbicacionesAnd();
  const datos = shUbic.getDataRange().getValues();
  let filaOrigen = -1, cantidadOrigen = 0;
  let filaDestino = -1, cantidadDestino = 0;
  for (let i = 1; i < datos.length; i++) {
    if (parseInt(datos[i][0], 10) !== row) continue;
    const ubic = (datos[i][2] || '').toString().trim().toLowerCase();
    if (ubic === origen.trim().toLowerCase()) { filaOrigen = i + 1; cantidadOrigen = parseInt(datos[i][3], 10) || 0; }
    if (ubic === destino.trim().toLowerCase()) { filaDestino = i + 1; cantidadDestino = parseInt(datos[i][3], 10) || 0; }
  }
  if (cantidadOrigen < cantidad) {
    throw new Error(`No hay suficiente stock en "${origen}" (hay ${cantidadOrigen}, se pidió mover ${cantidad}).`);
  }

  if (filaOrigen !== -1) shUbic.getRange(filaOrigen, 4).setValue(cantidadOrigen - cantidad);
  if (filaDestino !== -1) {
    shUbic.getRange(filaDestino, 4).setValue(cantidadDestino + cantidad);
  } else {
    shUbic.appendRow([row, tipoNombre || '', destino, cantidad]);
  }

  _recalcularTotalAnd(shAndamios, row); // el total no cambia, pero se recalcula por las dudas
  _registrarHistorialAnd(row, tipoNombre, cantidadOrigen, cantidadOrigen - cantidad, email, `Traslado (${origen} → ${destino})`);
}

// ============================================================
// DRIVE SERVER-SIDE GENÉRICO — PARA TODA LA APP (fotos/carpetas)
// ------------------------------------------------------------
// Mismo problema que las escrituras a Sheets, pero para archivos: antes
// cada módulo subía/buscaba/movía fotos en Drive con el token de Google
// de quien estuviera usando la app, lo que exige que esa persona tenga
// acceso directo a la carpeta de Drive. Ahora pasa por acá — se usa
// DriveApp (el servicio nativo de Apps Script), que actúa con los
// permisos de quien implementó el script, después de validar el rol de
// quien llama contra la hoja USUARIOS (mismo criterio que las hojas).
// ============================================================

// Link de miniatura/vista pública — se arma a mano en vez de depender del
// campo "thumbnailLink" de la API de Drive (que DriveApp no expone
// directo); funciona igual de bien porque el archivo ya queda compartido
// "cualquiera con el link puede ver" al subirlo (ver drive_upload).
function _thumbUrl(fileId) { return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1000'; }
function _viewUrl(fileId)  { return 'https://drive.google.com/uc?export=view&id=' + fileId; }

function _archivoAObjeto(file) {
  return {
    id: file.getId(),
    name: file.getName(),
    thumbnailLink: _thumbUrl(file.getId()),
    webContentLink: _viewUrl(file.getId()),
    webViewLink: file.getUrl(),
    createdTime: file.getDateCreated().toISOString(),
  };
}

// Acciones de SOLO LECTURA — no modifican nada en Drive, solo permiten
// mostrar fotos/archivos ya existentes (ej. abrir la ficha de un equipo).
// Cualquier persona autenticada puede hacerlas, sin importar su rol de
// módulo — igual que "viewer" puede ver todo en modo solo lectura del
// lado de las hojas. Solo las acciones que CREAN/BORRAN/MUEVEN algo piden
// el permiso de módulo correspondiente.
const ACCIONES_DRIVE_SOLO_LECTURA = ['drive_search', 'drive_get_parents'];

function manejarDriveGenerico(p) {
  try {
    const email = _emailVerificadoDesdeToken(p.accessToken);
    if (!email) {
      return _jsonOut({ success: false, error: 'Sesión de Google inválida o expirada. Vuelve a intentar.' });
    }
    const esSoloLectura = ACCIONES_DRIVE_SOLO_LECTURA.includes(p.accion);
    if (!esSoloLectura && !_tienePermisoParaModulo(email, p.modulo)) {
      return _jsonOut({ success: false, error: 'Tu cuenta (' + email + ') no tiene permiso para modificar archivos de "' + (p.modulo || '') + '".' + _diagnosticoRoles(email) });
    }

    switch (p.accion) {

      case 'drive_find_or_create_folder': {
        const parent = DriveApp.getFolderById(p.parentId);
        const existentes = parent.getFoldersByName(p.name);
        if (existentes.hasNext()) return _jsonOut({ success: true, id: existentes.next().getId() });
        const nueva = parent.createFolder(p.name);
        return _jsonOut({ success: true, id: nueva.getId() });
      }

      case 'drive_upload': {
        const folder = DriveApp.getFolderById(p.folderId);
        if (String(p.replaceExisting) === 'true') {
          const existentes = folder.getFilesByName(p.fileName);
          while (existentes.hasNext()) existentes.next().setTrashed(true);
        }
        const bytes = Utilities.base64Decode(p.fileData);
        const blob = Utilities.newBlob(bytes, p.mimeType || 'application/octet-stream', p.fileName);
        const file = folder.createFile(blob);
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
        return _jsonOut({ success: true, file: _archivoAObjeto(file) });
      }

      // Acepta la MISMA sintaxis de búsqueda que ya usaba el cliente
      // directo con la API de Drive (el parámetro "q") — DriveApp.searchFiles
      // entiende el mismo lenguaje, así que no hace falta traducir nada de
      // las búsquedas que ya estaban armadas en cada módulo.
      case 'drive_search': {
        if (!p.q) return _jsonOut({ success: false, error: 'Búsqueda de Drive sin criterio (q vacío)' });
        let it;
        try {
          it = DriveApp.searchFiles(p.q);
        } catch (qErr) {
          // Si la búsqueda en sí está mal armada, el error de Google normalmente
          // no dice CUÁL — acá se agrega la consulta exacta al mensaje para que
          // sea diagnosticable de una sin tener que adivinar qué la rompió.
          return _jsonOut({ success: false, error: 'Búsqueda de Drive inválida (' + qErr.message + ') — consulta: ' + p.q });
        }
        const archivos = [];
        while (it.hasNext() && archivos.length < 1000) archivos.push(_archivoAObjeto(it.next()));
        if (p.orderBy === 'createdTime desc') {
          archivos.sort((a, b) => new Date(b.createdTime) - new Date(a.createdTime));
        }
        const pageSize = parseInt(p.pageSize, 10) || archivos.length;
        return _jsonOut({ success: true, files: archivos.slice(0, pageSize) });
      }

      case 'drive_trash': {
        DriveApp.getFileById(p.fileId).setTrashed(true);
        return _jsonOut({ success: true });
      }

      case 'drive_move': {
        const file = DriveApp.getFileById(p.fileId);
        if (p.addParentId)    DriveApp.getFolderById(p.addParentId).addFile(file);
        if (p.removeParentId) DriveApp.getFolderById(p.removeParentId).removeFile(file);
        return _jsonOut({ success: true });
      }

      case 'drive_rename': {
        DriveApp.getFileById(p.fileId).setName(p.newName);
        return _jsonOut({ success: true });
      }

      // Crear un Google Doc NATIVO a partir de HTML (para la Ficha Técnica) —
      // DriveApp no soporta la conversión automática HTML→Doc, así que este
      // caso puntual usa la API REST de Drive directo, pero con el token
      // DEL SCRIPT (ScriptApp.getOAuthToken()), nunca con el de quien llama.
      case 'drive_create_google_doc': {
        const boundary = 'lst_ficha_' + new Date().getTime();
        const metadata = JSON.stringify({
          name: p.name,
          mimeType: 'application/vnd.google-apps.document',
          parents: p.parentId ? [p.parentId] : undefined,
        });
        const body = [
          '--' + boundary, 'Content-Type: application/json; charset=UTF-8', '', metadata,
          '--' + boundary, 'Content-Type: text/html; charset=UTF-8', '', p.html,
          '--' + boundary + '--',
        ].join('\r\n');
        const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
          method: 'post',
          contentType: 'multipart/related; boundary=' + boundary,
          headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
          payload: body,
          muteHttpExceptions: true,
        });
        const status = res.getResponseCode();
        if (status < 200 || status >= 300) {
          return _jsonOut({ success: false, error: 'Drive API error ' + status + ': ' + res.getContentText().slice(0, 300) });
        }
        return _jsonOut({ success: true, file: JSON.parse(res.getContentText()) });
      }

      case 'drive_docx_to_doc': {
        // Recibe un .docx en base64 y lo convierte a Google Doc. Con fileId
        // reemplaza el contenido de ESE Doc (el link no cambia); si no se
        // puede, crea un Doc nuevo en parentId.
        const docxBytes = Utilities.base64Decode(p.docxB64);
        const GDOC = 'application/vnd.google-apps.document';
        const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        const subir = (url, method, meta) => {
          const b = 'lst_docx_' + new Date().getTime();
          const pre = Utilities.newBlob('--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + b + '\r\nContent-Type: ' + DOCX + '\r\n\r\n').getBytes();
          const post = Utilities.newBlob('\r\n--' + b + '--').getBytes();
          return UrlFetchApp.fetch(url, {
            method: method,
            contentType: 'multipart/related; boundary=' + b,
            headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
            payload: pre.concat(docxBytes).concat(post),
            muteHttpExceptions: true,
          });
        };
        if (p.fileId) {
          const r1 = subir('https://www.googleapis.com/upload/drive/v3/files/' + encodeURIComponent(p.fileId) + '?uploadType=multipart&fields=id,mimeType,name', 'patch', { mimeType: GDOC, name: p.name });
          if (r1.getResponseCode() >= 200 && r1.getResponseCode() < 300) {
            const f1 = JSON.parse(r1.getContentText());
            if (f1.mimeType === GDOC) return _jsonOut({ success: true, replaced: true, file: f1 });
          }
        }
        const meta = { name: p.name, mimeType: GDOC };
        if (p.parentId) meta.parents = [p.parentId];
        const r2 = subir('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,mimeType,name', 'post', meta);
        if (r2.getResponseCode() < 200 || r2.getResponseCode() >= 300) {
          return _jsonOut({ success: false, error: 'Drive API error ' + r2.getResponseCode() + ': ' + r2.getContentText().slice(0, 300) });
        }
        return _jsonOut({ success: true, replaced: false, file: JSON.parse(r2.getContentText()) });
      }

      case 'drive_get_parents': {
        const file = DriveApp.getFileById(p.fileId);
        const parents = [];
        const it = file.getParents();
        while (it.hasNext()) parents.push(it.next().getId());
        return _jsonOut({ success: true, parents });
      }

      default:
        return _jsonOut({ success: false, error: 'Acción de Drive desconocida: ' + p.accion });
    }
  } catch (err) {
    return _jsonOut({ success: false, error: String(err) });
  }
}

function manejarAccionAndamios(p) {
  try {
    const email = _emailVerificadoDesdeToken(p.accessToken);
    if (!email) {
      return _jsonOut({ success: false, error: 'Sesión de Google inválida o expirada. Vuelve a intentar.' });
    }

    const rol = _rolDe(email);
    if (rol !== 'admin' && rol !== 'andamios') {
      return _jsonOut({ success: false, error: 'Tu cuenta (' + email + ') no tiene permiso para modificar Andamios.' });
    }

    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_ANDAMIOS);
    if (!sh) return _jsonOut({ success: false, error: 'No se encontró la hoja ANDAMIOS.' });

    switch (p.accion) {

      // Cambiar solo la cantidad (botones +/- y tap-to-edit) — a partir de
      // ahora esto ajusta específicamente lo que hay en "Bodega" (el resto
      // de las ubicaciones se manejan con and_set_ubicacion/and_mover_ubicacion).
      // El total (columna C) queda siempre como la suma de todas las
      // ubicaciones, recalculado automáticamente.
      case 'and_set_cantidad': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        const tipo = sh.getRange(row, 1).getValue();
        const nueva = parseInt(p.cantidad, 10) || 0;
        const total = _fijarCantidadUbicacionAnd(sh, row, 'COLIMA', nueva, tipo, email);
        return _jsonOut({ success: true, total });
      }

      // Fijar la cantidad absoluta de una pieza en una ubicación puntual
      // (para corregir un conteo, o cargar el stock inicial de una obra)
      case 'and_set_ubicacion': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        const ubicacion = (p.ubicacion || '').trim();
        if (!ubicacion) return _jsonOut({ success: false, error: 'Falta la ubicación' });
        const tipo = sh.getRange(row, 1).getValue();
        const nueva = parseInt(p.cantidad, 10) || 0;
        const total = _fijarCantidadUbicacionAnd(sh, row, ubicacion, nueva, tipo, email);
        return _jsonOut({ success: true, total });
      }

      // Trasladar cantidad de una ubicación a otra (resta del origen, suma
      // en el destino) — usado desde Movimientos.
      case 'and_mover_ubicacion': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        const origen = (p.origen || '').trim();
        const destino = (p.destino || '').trim();
        const cantidad = parseInt(p.cantidad, 10) || 0;
        if (!origen || !destino) return _jsonOut({ success: false, error: 'Falta origen o destino' });
        if (cantidad <= 0) return _jsonOut({ success: false, error: 'La cantidad a mover debe ser mayor a 0' });
        const tipo = sh.getRange(row, 1).getValue();
        try {
          _trasladarUbicacionAnd(sh, row, origen, destino, cantidad, tipo, email);
          return _jsonOut({ success: true });
        } catch (errMov) {
          return _jsonOut({ success: false, error: errMov.message });
        }
      }

      // Trasladar VARIAS piezas de una vez desde una ubicación a otra
      // (botón "Trasladar varias piezas desde acá" del resumen por
      // ubicación) — antes esto no existía del lado del servidor a pesar
      // de que el cliente ya lo llamaba, por eso daba "Acción desconocida".
      // Hace, en una sola llamada, lo que antes hubiera sido: una tanda de
      // and_mover_ubicacion en paralelo (uno por tipo de pieza) MÁS otra
      // tanda de escrituras a MOVIMIENTOS para dejar cada traslado en el
      // historial. Todos los ítems de esta llamada comparten el mismo
      // "MOV-{timestamp}" al inicio del id — es la misma convención que ya
      // usa el cliente (_movBatchKey) para agruparlos como un solo
      // traslado en el historial, en vez de mostrar una tarjeta repetida
      // por cada tipo de pieza.
      case 'and_mover_varias': {
        const origen = (p.origen || '').trim();
        const destino = (p.destino || '').trim();
        if (!origen || !destino) return _jsonOut({ success: false, error: 'Falta origen o destino' });
        if (origen.toLowerCase() === destino.toLowerCase()) {
          return _jsonOut({ success: false, error: 'El origen y el destino no pueden ser el mismo' });
        }

        let items;
        try {
          items = JSON.parse(p.items || '[]');
        } catch (eParse) {
          return _jsonOut({ success: false, error: 'No se pudo leer la lista de piezas a trasladar' });
        }
        if (!items || !items.length) return _jsonOut({ success: false, error: 'No se indicó ninguna pieza a trasladar' });

        const shMov = SpreadsheetApp.openById(SHEET_ID).getSheetByName('MOVIMIENTOS');
        const timestamp = Date.now();
        let ok = 0;
        const errores = [];

        items.forEach((item, i) => {
          const row = parseInt(item.row, 10);
          const cantidad = parseInt(item.cantidad, 10) || 0;
          const tipo = item.tipo || '';
          if (!row || row < 2 || cantidad <= 0) {
            errores.push({ tipo: tipo, error: 'Fila o cantidad inválida' });
            return;
          }
          try {
            _trasladarUbicacionAnd(sh, row, origen, destino, cantidad, tipo, email);
            if (shMov) {
              const id = 'MOV-' + timestamp + '-' + i;
              shMov.appendRow([
                id, p.fecha || '', 'Andamios', '', cantidad + ' x ' + tipo,
                origen, destino, p.autoriza || '', p.traslada || '', p.obs || '',
                email, p.guia || '', 'recibido',
              ]);
            }
            ok++;
          } catch (errItem) {
            errores.push({ tipo: tipo, error: errItem.message });
          }
        });

        return _jsonOut({ success: true, ok: ok, errores: errores });
      }

      // Agregar un tipo de pieza nuevo (sin foto todavía; la foto se agrega después con and_set_foto)
      case 'and_nuevo': {
        const cantidadInicial = parseInt(p.cantidad, 10) || 0;
        sh.appendRow([
          p.tipo || '',
          '', // foto se completa después si corresponde
          cantidadInicial,
          p.obs || '',
          p.sistema || 'Europeo',
          0, // F = bajas, siempre arranca en 0 para una pieza nueva
        ]);
        const filaNueva = sh.getLastRow();
        // Toda la cantidad inicial arranca en Bodega — de ahí se traslada
        // como cualquier otro movimiento. Si no se registra acá, el total
        // se recalcularía a 0 la primera vez que se toque alguna ubicación.
        if (cantidadInicial > 0) {
          _hojaUbicacionesAnd().appendRow([filaNueva, p.tipo || '', 'COLIMA', cantidadInicial]);
        }
        return _jsonOut({ success: true, row: filaNueva });
      }

      // Completar el nombre del archivo de foto en una fila ya creada
      case 'and_set_foto': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        sh.getRange(row, 2).setValue(p.foto || ''); // B = foto
        return _jsonOut({ success: true });
      }

      // Cambiar solo las bajas (botones +/- y tap-to-edit, en la vista "Dados de baja")
      case 'and_set_baja': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        const anterior = parseInt(sh.getRange(row, 6).getValue(), 10) || 0;
        const nueva = parseInt(p.bajas, 10) || 0;
        const tipo = sh.getRange(row, 1).getValue();
        sh.getRange(row, 6).setValue(nueva); // F = bajas
        _registrarHistorialAnd(row, tipo, anterior, nueva, email, 'Baja');
        return _jsonOut({ success: true });
      }

      // Editar un tipo existente (nombre, obs, sistema, foto). La cantidad
      // YA NO se toca desde acá — el total es exclusivamente la suma de
      // AND-UBICACIONES (ver _recalcularTotalAnd), y se edita ubicación por
      // ubicación ("Ver ubicaciones") o moviendo stock entre obras. Antes
      // esto llamaba a _forzarTotalPiezaAnd, que ponía en 0 el stock de
      // cualquier ubicación que no fuera "COLIMA" y pisaba el total con lo
      // que hubiera en el campo Cantidad del panel de editar — si ese campo
      // mostraba solo el stock de COLIMA (no el total) y alguien guardaba
      // sin darse cuenta, el stock de las demás obras se borraba y el total
      // quedaba mal. Ese era el origen exacto de que "el total" y "el total
      // en ubicaciones" mostraran números distintos.
      case 'and_editar': {
        const row = parseInt(p.row, 10);
        if (!row || row < 2) return _jsonOut({ success: false, error: 'Fila inválida' });
        sh.getRange(row, 1).setValue(p.tipo || '');
        sh.getRange(row, 4).setValue(p.obs || '');
        sh.getRange(row, 5).setValue(p.sistema || 'Europeo');
        if (p.foto) sh.getRange(row, 2).setValue(p.foto);
        const total = _recalcularTotalAnd(sh, row);
        return _jsonOut({ success: true, total });
      }

      // Migración de una sola vez: para cada pieza que todavía no tenga
      // ninguna fila en AND-UBICACIONES, carga su cantidad actual (columna
      // C) como stock inicial en "Bodega". Es seguro correrla más de una
      // vez — se saltea las piezas que ya tengan alguna ubicación cargada.
      case 'and_migrar_ubicaciones': {
        const shUbic = _hojaUbicacionesAnd();
        const datosAnd = sh.getDataRange().getValues();
        const datosUbic = shUbic.getDataRange().getValues();
        const filasConUbicacion = new Set();
        for (let i = 1; i < datosUbic.length; i++) {
          filasConUbicacion.add(parseInt(datosUbic[i][0], 10));
        }
        let migradas = 0;
        for (let i = 1; i < datosAnd.length; i++) {
          const row = i + 1;
          const tipo = datosAnd[i][0];
          const cantidad = parseInt(datosAnd[i][2], 10) || 0;
          if (!tipo || filasConUbicacion.has(row)) continue;
          if (cantidad > 0) {
            shUbic.appendRow([row, tipo, 'COLIMA', cantidad]);
            migradas++;
          }
        }
        return _jsonOut({ success: true, migradas });
      }

      // Renombra una ubicación a otro nombre en TODAS las piezas (ej: la
      // migración anterior cargó todo como "Bodega" y hay que pasarlo a
      // "COLIMA") — si la pieza ya tenía algo cargado con el nombre nuevo,
      // suma las cantidades en vez de duplicar la fila.
      case 'and_renombrar_ubicacion': {
        const desde = (p.desde || '').trim().toLowerCase();
        const hacia = (p.hacia || '').trim();
        if (!desde || !hacia) return _jsonOut({ success: false, error: 'Falta el nombre de origen o destino' });

        const shUbic = _hojaUbicacionesAnd();
        const datos = shUbic.getDataRange().getValues();
        const filasABorrar = [];
        let renombradas = 0;

        for (let i = 1; i < datos.length; i++) {
          const ubic = (datos[i][2] || '').toString().trim().toLowerCase();
          if (ubic !== desde) continue;
          const row = parseInt(datos[i][0], 10);
          const tipo = datos[i][1];
          const cantidad = parseInt(datos[i][3], 10) || 0;

          // ¿Ya existe una fila con el nombre nuevo para esta misma pieza?
          let filaDestino = -1, cantidadDestino = 0;
          for (let j = 1; j < datos.length; j++) {
            if (parseInt(datos[j][0], 10) === row && (datos[j][2] || '').toString().trim().toLowerCase() === hacia.toLowerCase()) {
              filaDestino = j + 1;
              cantidadDestino = parseInt(datos[j][3], 10) || 0;
              break;
            }
          }
          if (filaDestino !== -1) {
            shUbic.getRange(filaDestino, 4).setValue(cantidadDestino + cantidad);
            filasABorrar.push(i + 1);
          } else {
            shUbic.getRange(i + 1, 3).setValue(hacia);
          }
          renombradas++;
        }
        // Borrar de abajo hacia arriba para no correr los índices de las que faltan
        filasABorrar.sort((a, b) => b - a).forEach(f => shUbic.deleteRow(f));

        return _jsonOut({ success: true, renombradas });
      }

      // Limpia filas DUPLICADAS en AND-UBICACIONES (misma pieza + misma
      // ubicación repetida varias veces) — se quedan con el ÚLTIMO valor
      // cargado para cada combinación (el más reciente, más abajo en la
      // hoja) y borran las filas viejas. Con p.dryRun='true' NO escribe
      // nada — solo devuelve el reporte de qué encontraría, para poder
      // revisarlo antes de aplicar el cambio de verdad.
      case 'and_limpiar_duplicados_ubicaciones': {
        const dryRun = String(p.dryRun) === 'true';
        const shUbic = _hojaUbicacionesAnd();
        const datos = shUbic.getDataRange().getValues();

        // Agrupa por "fila|ubicación" (normalizado) manteniendo el orden de aparición
        const grupos = {}; // clave -> [{ fila, tipo, ubicacion, cantidad, filaSheet }]
        for (let i = 1; i < datos.length; i++) {
          const fila = parseInt(datos[i][0], 10);
          if (!fila) continue;
          const tipo = datos[i][1] || '';
          const ubicacion = (datos[i][2] || '').toString().trim();
          const cantidad = parseInt(datos[i][3], 10) || 0;
          const clave = fila + '|' + ubicacion.toLowerCase();
          if (!grupos[clave]) grupos[clave] = [];
          grupos[clave].push({ fila, tipo, ubicacion, cantidad, filaSheet: i + 1 });
        }

        const reporte = [];
        const filasABorrar = [];
        const filasAActualizar = []; // por si el valor a conservar no es el que ya está en esa fila (no debería pasar, pero por las dudas)
        const filasAndamiosARecalcular = new Set();

        Object.values(grupos).forEach(grupo => {
          if (grupo.length < 2) return; // sin duplicados, no hay nada que hacer
          const conservar = grupo[grupo.length - 1]; // el último (más reciente) de la hoja
          const descartar = grupo.slice(0, -1);
          reporte.push({
            fila: conservar.fila,
            tipo: conservar.tipo,
            ubicacion: conservar.ubicacion,
            valores_encontrados: grupo.map(g => g.cantidad),
            valor_que_queda: conservar.cantidad,
          });
          descartar.forEach(d => filasABorrar.push(d.filaSheet));
          filasAndamiosARecalcular.add(conservar.fila);
        });

        if (!dryRun && filasABorrar.length) {
          // Borrar de abajo hacia arriba para no correr los índices de las que faltan
          filasABorrar.sort((a, b) => b - a).forEach(f => shUbic.deleteRow(f));
          const shAndamios = SpreadsheetApp.openById(SHEET_ID).getSheetByName(SHEET_ANDAMIOS);
          filasAndamiosARecalcular.forEach(fila => _recalcularTotalAnd(shAndamios, fila));
        }

        return _jsonOut({
          success: true,
          dryRun,
          piezas_con_duplicados: reporte.length,
          filas_borradas: filasABorrar.length,
          reporte,
        });
      }

      default:
        return _jsonOut({ success: false, error: 'Acción desconocida: ' + p.accion });
    }
  } catch (err) {
    return _jsonOut({ success: false, error: String(err) });
  }
}

// ── Sincronización automática de ubicación por GPS (geocercas) ─────────
// Mismo principio que el ajuste de kilometraje: la empresa de GPS ya
// escribe sola en la hoja DATOS (columna F = horómetro). Acá se le pide
// que ADEMÁS escriba, cuando un vehículo entra a una geocerca, el NOMBRE
// de esa geocerca en la columna M (GEOCERCA_ACTUAL) de esa misma hoja,
// usando el mismo nombre exacto que la obra tiene en MAQUINARIA (ej.
// "COLIMA"). Esta función se ejecuta sola cada cierto tiempo (trigger) y,
// a diferencia del kilometraje, NO necesita que un admin la confirme:
// si la geocerca cambió, se actualiza la ubicación directo — no hay
// "desfase" que ajustar como pasa con el odómetro.
//
// Columnas esperadas en DATOS (0-index, igual que en abrirAjusteGPS() del
// cliente): E=4 PATENTE · M=12 GEOCERCA_ACTUAL · N=13 FECHA_ENTRADA_GEOCERCA
//
// CONFIGURACIÓN NECESARIA (una sola vez, manual):
// 1) Pedirle a la empresa de GPS que, en cada evento de ENTRADA a una
//    geocerca, escriba el nombre de la geocerca en la columna M de la fila
//    de ese vehículo en DATOS (misma cuenta/API que ya usan para la
//    columna F). Los nombres de las geocercas deben coincidir tal cual con
//    los nombres de ubicación usados en Flota (ANDAMIOS/MAQUINARIA), sin
//    tildes de más ni mayúsculas distintas — o la sincronización no va a
//    reconocer que es la misma obra.
// 1.b) Además, pedirle que en cada evento de SALIDA de una geocerca BORRE
//    (deje vacía) esa misma columna M — así, cuando el vehículo está en
//    tránsito (fuera de cualquier geocerca), la app va a mostrar
//    "En tránsito" en vez de quedarse pegada en la última obra donde
//    estuvo. La función más abajo solo empieza a interpretar "vacío" como
//    "en tránsito" para un vehículo DESPUÉS de haber visto al menos un
//    dato real de ese mismo vehículo — así nunca confunde "todavía no
//    configurado" con "salió de la obra", ni siquiera en la primera
//    corrida antes de que el proveedor arranque a reportar. Si el
//    proveedor no puede configurar el evento de salida y la columna se
//    queda con el último valor sin vaciarse, la sincronización igual
//    funciona bien para saber en qué obra está — solo que no va a poder
//    distinguir "en tránsito" de "todavía en la última obra".
// 2) Ejecutar UNA vez la función instalarTriggerUbicacionGPS() de más
//    abajo desde el editor de Apps Script (▶ Ejecutar), para que quede
//    corriendo sola cada 15 minutos. Después de eso no hay que tocar nada
//    más — el trigger queda guardado en el proyecto.
function sincronizarUbicacionDesdeGPS() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  const shDatos = ss.getSheetByName('DATOS');
  const shMaquinaria = ss.getSheetByName('MAQUINARIA');
  if (!shDatos || !shMaquinaria) return;

  const datos = shDatos.getDataRange().getValues();
  const maquinaria = shMaquinaria.getDataRange().getValues();

  // Índice patente -> fila de MAQUINARIA (columna E, index 4), para no
  // recorrer toda la hoja por cada vehículo del GPS.
  const filaPorPatente = {};
  for (let i = 1; i < maquinaria.length; i++) {
    const patente = (maquinaria[i][4] || '').toString().trim().toUpperCase();
    if (patente) filaPorPatente[patente] = i + 1; // fila real en la hoja (1-index)
  }

  // Recuerda, de una corrida a la otra, para qué patentes YA se vio
  // alguna vez una geocerca real (no vacía) reportada por el GPS. Solo
  // para esas es seguro interpretar una columna M vacía como "salió de
  // la geocerca, está en tránsito" — para una patente de la que TODAVÍA
  // no se ha visto NUNCA un dato real, una columna vacía simplemente
  // significa "el proveedor no reportó nada todavía" y no se toca su
  // ubicación. Así, aunque el proveedor borre la columna M al salir
  // (como se le pidió), el primer tramo antes de que arranque a reportar
  // no se confunde con "está en tránsito".
  const props = PropertiesService.getScriptProperties();
  const vistasRaw = props.getProperty('GPS_PATENTES_CON_DATO_REAL');
  const vistas = vistasRaw ? JSON.parse(vistasRaw) : {};
  let huboPatenteNueva = false;

  let actualizados = 0;
  for (let i = 1; i < datos.length; i++) {
    const patente = (datos[i][4] || '').toString().trim().toUpperCase();
    const geocerca = (datos[i][12] || '').toString().trim(); // columna M
    if (!patente) continue;

    const filaMaq = filaPorPatente[patente];
    if (!filaMaq) continue; // el GPS reporta una patente que no está en Flota

    if (geocerca) {
      if (!vistas[patente]) { vistas[patente] = true; huboPatenteNueva = true; }
    } else if (!vistas[patente]) {
      continue; // nunca se vio un dato real de este vehículo — no tocar todavía
    }

    const nuevaUbicacion = geocerca || 'En tránsito';
    const ubicacionActual = (maquinaria[filaMaq - 1][10] || '').toString().trim(); // columna K
    if (ubicacionActual.toLowerCase() === nuevaUbicacion.toLowerCase()) continue; // ya está al día

    shMaquinaria.getRange(filaMaq, 11).setValue(nuevaUbicacion); // columna K = 11 en base 1
    actualizados++;
  }

  if (huboPatenteNueva) {
    props.setProperty('GPS_PATENTES_CON_DATO_REAL', JSON.stringify(vistas));
  }

  if (actualizados > 0) {
    console.log('[GPS] Ubicaciones actualizadas automáticamente: ' + actualizados);
  }
}

// Ejecutar UNA sola vez a mano desde el editor de Apps Script para dejar
// la sincronización corriendo sola cada 15 minutos. Si se vuelve a correr
// por error, primero borra cualquier trigger anterior de esta misma
// función para no dejar dos corriendo en paralelo.
function instalarTriggerUbicacionGPS() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'sincronizarUbicacionDesdeGPS') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sincronizarUbicacionDesdeGPS')
    .timeBased()
    .everyMinutes(15)
    .create();
}


// ══════════════════════════════════════════════════════════════
// UTILIDAD DE UNA SOLA VEZ: junta TODAS las fichas técnicas (Google Docs)
// en un solo .zip de Word (.docx), ordenado por módulo, y lo deja en la
// raíz de tu Drive en varios zips "Fichas-LST-parte-N-de-M.zip".
// Uso: en el editor de Apps Script elegir "exportarFichasZip" → Ejecutar.
// Al terminar, el Registro de ejecución muestra el enlace del zip.
// ══════════════════════════════════════════════════════════════
function exportarFichasZip() {
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const it = DriveApp.searchFiles(
    "mimeType = 'application/vnd.google-apps.document' and trashed = false and " +
    "(title contains 'Ficha técnica v2 -' or title contains 'Ficha Técnica —')"
  );
  const porTitulo = {};
  while (it.hasNext()) {
    const f = it.next();
    const t = f.getName();
    // Solo las fichas reales (no los EJEMPLO ni otras)
    if (t.indexOf('Ficha técnica v2 - ') !== 0 && t.indexOf('Ficha Técnica — ') !== 0) continue;
    const prev = porTitulo[t];
    if (!prev || f.getLastUpdated() > prev.getLastUpdated()) porTitulo[t] = f;   // duplicados: queda la más nueva
  }
  const archivos = Object.keys(porTitulo).sort().map(t => porTitulo[t]);
  Logger.log('Fichas encontradas: ' + archivos.length);

  const limpiar = s => s.replace(/[\\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  const token = ScriptApp.getOAuthToken();
  const blobs = [];
  const fallidas = [];
  const LOTE = 15;
  for (let i = 0; i < archivos.length; i += LOTE) {
    const lote = archivos.slice(i, i + LOTE);
    const reqs = lote.map(f => ({
      url: 'https://www.googleapis.com/drive/v3/files/' + f.getId() + '/export?mimeType=' + encodeURIComponent(DOCX),
      headers: { Authorization: 'Bearer ' + token },
      muteHttpExceptions: true
    }));
    const resps = UrlFetchApp.fetchAll(reqs);
    resps.forEach((r, k) => {
      const nombre = lote[k].getName();
      if (r.getResponseCode() !== 200) { fallidas.push(nombre); return; }
      let carpeta = 'Flota (vehículos)';
      const m = nombre.match(/^Ficha técnica v2 - (.+?) - /);
      if (m) carpeta = m[1];
      blobs.push(r.getBlob().setName(limpiar(carpeta) + '/' + limpiar(nombre) + '.docx').setContentType(DOCX));
    });
  }
  // Se parte en varios zips de ~7 MB (el conector de Drive solo baja archivos de hasta 10 MB)
  const MAX = 7 * 1024 * 1024;
  const grupos = [[]]; let acum = 0;
  blobs.forEach(b => {
    const n = b.getBytes().length;
    if (acum + n > MAX && grupos[grupos.length - 1].length) { grupos.push([]); acum = 0; }
    grupos[grupos.length - 1].push(b); acum += n;
  });
  grupos.forEach((g, i) => {
    const nombre = 'Fichas-LST-parte-' + (i + 1) + '-de-' + grupos.length + '.zip';
    const out = DriveApp.createFile(Utilities.zip(g, nombre));
    Logger.log(nombre + ' → ' + g.length + ' fichas → ' + out.getUrl());
  });
  Logger.log('Listo: ' + blobs.length + ' fichas en ' + grupos.length + ' zips. Fallidas: ' + fallidas.length + (fallidas.length ? ' → ' + fallidas.join(' | ') : ''));
}


// ═════════════════════════════════════════════════
// DOCUMENTOS POR OBRA (solo admin) — acción 'docs_obra'
// Arma un zip con las carpetas de los modelos de equipo que están en una
// obra (ficha técnica, manual, PTS y registro de difusión).
// Requiere el zip maestro "Manuales-y-PTS-LST.zip" en tu Drive (cualquier
// carpeta). Para actualizar los documentos: subir el zip nuevo con el mismo
// nombre (se usa el más reciente). Cada carpeta del zip empieza con un
// número de 3 dígitos ("004 Perforador hidráulico PERF"); la app manda esos
// números en "carpetas".
// ═════════════════════════════════════════════════
const DOCS_ZIP_MAESTRO = 'Manuales-y-PTS-LST.zip';

// Admin, o quien tenga el token "documentos" (o "documentos-viewer") en la celda de rol de USUARIOS
function _puedeVerDocsObra(email) {
  const tokens = String(_rolDe(email) || '').split(',').map(t => t.trim());
  return tokens.indexOf('admin') >= 0 || tokens.indexOf('documentos') >= 0 || tokens.indexOf('documentos-viewer') >= 0;
}

function manejarDocsObra(p) {
  try {
    const email = _emailVerificadoDesdeToken(p.accessToken);
    if (!email) return _jsonOut({ success: false, error: 'Sesión de Google inválida o expirada. Vuelve a intentar.' });
    if (!_puedeVerDocsObra(email)) return _jsonOut({ success: false, error: 'No tienes permiso para ver los documentos por obra. Pídele al administrador que te lo active.' });

    const obra = String(p.obra || '').trim();
    const carpetas = (typeof p.carpetas === 'string' ? JSON.parse(p.carpetas) : (p.carpetas || [])).map(String);
    const items = typeof p.items === 'string' ? JSON.parse(p.items) : (p.items || []);
    if (!obra || !carpetas.length) return _jsonOut({ success: false, error: 'Falta la obra o no hay equipos con documentos.' });

    // zip maestro más reciente
    let maestro = null;
    const it = DriveApp.getFilesByName(DOCS_ZIP_MAESTRO);
    while (it.hasNext()) {
      const f = it.next();
      if (f.isTrashed()) continue;
      if (!maestro || f.getLastUpdated() > maestro.getLastUpdated()) maestro = f;
    }
    if (!maestro) return _jsonOut({ success: false, error: 'No encuentro "' + DOCS_ZIP_MAESTRO + '" en el Drive del administrador del script. Súbelo y vuelve a intentar.' });

    const quiero = {};
    carpetas.forEach(n => { quiero[n] = true; });
    const encontradas = {};
    const salida = [];
    const limpio = obra.replace(/[\\\/:*?"<>|]/g, '-');
    Utilities.unzip(maestro.getBlob()).forEach(b => {
      const nombre = b.getName();
      if (/\/$/.test(nombre)) return;
      const m = nombre.match(/(?:^|\/)(\d{3}) [^\/]+\/([^\/]+)$/);
      if (!m || !quiero[m[1]]) return;
      const carpeta = nombre.split('/').slice(-2, -1)[0];
      encontradas[m[1]] = true;
      b.setName(limpio + '/' + carpeta + '/' + m[2]);
      salida.push(b);
    });
    const faltantes = carpetas.filter(n => !encontradas[n]);
    if (!salida.length) return _jsonOut({ success: false, error: 'Ninguna de las carpetas pedidas está en el zip maestro.' });

    // listado de equipos de la obra
    const esc = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + ['Módulo,Código,Equipo,Marca,Modelo,Carpeta de documentos'].concat(
      items.map(i => [i.modulo, i.codigo, i.equipo, i.marca, i.modelo, i.carpeta].map(esc).join(','))
    ).join('\r\n');
    salida.push(Utilities.newBlob(csv, 'text/csv', limpio + '/Equipos en ' + limpio + '.csv'));

    const nombreZip = 'Documentos-' + limpio.replace(/\s+/g, '-') + '.zip';
    const zip = Utilities.zip(salida, nombreZip);
    const padre = maestro.getParents().hasNext() ? maestro.getParents().next() : DriveApp.getRootFolder();
    const dest = padre.getFoldersByName('Documentos por obra');
    const carpetaOut = dest.hasNext() ? dest.next() : padre.createFolder('Documentos por obra');
    const viejos = carpetaOut.getFilesByName(nombreZip);
    while (viejos.hasNext()) viejos.next().setTrashed(true);
    const file = carpetaOut.createFile(zip);
    try { file.addViewer(email); } catch (e) {}

    // Carpeta viva en Drive con los documentos de la obra: se sincroniza (agrega lo que
    // falta, rehace lo que quedó más viejo que el zip maestro, quita modelos que ya no están)
    let carpetaObraUrl = '';
    const archivosPorCarpeta = {};
    try {
      let carpetaObra;
      const ex = carpetaOut.getFoldersByName(limpio);
      carpetaObra = ex.hasNext() ? ex.next() : carpetaOut.createFolder(limpio);
      try { carpetaObra.addViewer(email); } catch (e) {}
      const tMaestro = maestro.getLastUpdated().getTime();
      const tipoDe = n => /^FOR-DIF/i.test(n) ? 'Registro de difusión' : /^MAN-/i.test(n) ? 'Manual' : /^PTS-/i.test(n) ? 'PTS' : /^Ficha/i.test(n) ? 'Ficha técnica' : 'Documento';
      // subcarpetas existentes
      const subs = {};
      const itS = carpetaObra.getFolders();
      while (itS.hasNext()) { const f = itS.next(); subs[f.getName()] = f; }
      const nombresQuiero = {};
      salida.forEach(b => {
        const partes = b.getName().split('/');
        if (partes.length < 3) return;
        const sub = partes[partes.length - 2], archivo = partes[partes.length - 1];
        nombresQuiero[sub] = true;
        if (!subs[sub]) subs[sub] = carpetaObra.createFolder(sub);
        let f = null;
        const itF = subs[sub].getFilesByName(archivo);
        while (itF.hasNext()) {
          const c = itF.next();
          if (!f && !c.isTrashed() && c.getLastUpdated().getTime() >= tMaestro) f = c; else c.setTrashed(true);
        }
        if (!f) f = subs[sub].createFile(b.copyBlob().setName(archivo));
        const num = sub.substring(0, 3);
        (archivosPorCarpeta[num] = archivosPorCarpeta[num] || []).push({ nombre: archivo, tipo: tipoDe(archivo), url: f.getUrl() });
      });
      Object.keys(subs).forEach(n => { if (!nombresQuiero[n]) subs[n].setTrashed(true); });
      carpetaObraUrl = carpetaObra.getUrl();
    } catch (e) {}
    return _jsonOut({
      success: true, nombre: nombreZip, id: file.getId(), carpetaUrl: carpetaObraUrl, archivosPorCarpeta: archivosPorCarpeta,
      url: file.getUrl(), downloadUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId(),
      modelos: Object.keys(encontradas).length, archivos: salida.length - 1, faltantes: faltantes,
    });
  } catch (err) {
    return _jsonOut({ success: false, error: 'No se pudo armar el zip: ' + err.toString() });
  }
}
