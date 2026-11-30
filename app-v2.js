// ============================================
// CONSTRUCTORA LST — Flota & Equipos
// ============================================

const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzfmF5VyA0qLCvagViCb9l3N_d89UgHObTqnFyCSKEkA4IQ6xL6kMRtCrb9eaX7vJQ7Sw/exec';

let allEquipos    = [];
let currentEquipo = null;
let currentFilter = 'todos';
let driveFolders    = {};   // cache patente → folderId
let driveSubfolders = {};   // cache patente/subfolder → folderId
const today = new Date();

// ── Soporte offline básico ──────────────────────────────────────
// Guarda en localStorage una "foto" de los últimos datos cargados con
// éxito, para poder MOSTRARLOS (solo lectura) cuando no hay internet.
// No reemplaza la app online: solo evita la pantalla en blanco sin señal.
const OFFLINE_CACHE_KEY = 'lst_offline_cache';
const OFFLINE_CACHE_TS_KEY = 'lst_offline_cache_ts';

function guardarCacheOffline() {
  try {
    const snapshot = {
      allEquipos,
      allEventos: (typeof allEventos !== 'undefined') ? allEventos : [],
      allGeneradores: (typeof allGeneradores !== 'undefined') ? allGeneradores : [],
      allMaqMenor: (typeof allMaqMenor !== 'undefined') ? allMaqMenor : [],
      allHerramientas: (typeof allHerramientas !== 'undefined') ? allHerramientas : [],
      allContainers: (typeof allContainers !== 'undefined') ? allContainers : [],
      allMovimientos: (typeof allMovimientos !== 'undefined') ? allMovimientos : [],
    };
    localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(snapshot));
    localStorage.setItem(OFFLINE_CACHE_TS_KEY, Date.now().toString());
  } catch(e) {
    console.warn('[OFFLINE] No se pudo guardar el cache local:', e.message);
  }
}

// Recupera el snapshot guardado y lo vuelca en las variables globales.
// Devuelve true si había algo que cargar.
function cargarCacheOffline() {
  try {
    const raw = localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return false;
    const snap = JSON.parse(raw);
    allEquipos = snap.allEquipos || [];
    if (typeof allEventos !== 'undefined') allEventos = snap.allEventos || [];
    if (typeof allGeneradores !== 'undefined') allGeneradores = snap.allGeneradores || [];
    if (typeof allMaqMenor !== 'undefined') allMaqMenor = snap.allMaqMenor || [];
    if (typeof allHerramientas !== 'undefined') allHerramientas = snap.allHerramientas || [];
    if (typeof allContainers !== 'undefined') allContainers = snap.allContainers || [];
    if (typeof allMovimientos !== 'undefined') allMovimientos = snap.allMovimientos || [];
    return true;
  } catch(e) {
    console.warn('[OFFLINE] No se pudo leer el cache local:', e.message);
    return false;
  }
}

// Muestra/oculta el banner de "sin conexión" con la fecha del último dato guardado
function actualizarBannerOffline(mostrar) {
  const banner = document.getElementById('offline-banner');
  if (!banner) return;
  document.body.classList.toggle('is-offline', mostrar);
  banner.classList.toggle('hidden', !mostrar);
  if (mostrar) {
    const ts = parseInt(localStorage.getItem(OFFLINE_CACHE_TS_KEY) || '0');
    const fechaEl = document.getElementById('offline-banner-fecha');
    if (fechaEl) {
      fechaEl.textContent = ts ? 'el ' + new Date(ts).toLocaleString('es-CL', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' }) : '';
    }
  }
}

// Renderiza todo a partir de lo que haya en memoria (online o desde cache)
function _renderTodoDesdeMemoria() {
  if (typeof renderDashboard === 'function') renderDashboard();
  if (typeof renderEquipos === 'function') renderEquipos();
  if (typeof renderAlertas === 'function') renderAlertas();
  if (typeof renderEventos === 'function') renderEventos();
  if (typeof renderInvLista === 'function') renderInvLista();
  if (typeof renderContainers === 'function') renderContainers();
}

// Carga directamente desde el cache local sin tocar la red — para cuando
// arrancamos sin conexión o el login/los datos en vivo fallan.
function iniciarModoOffline() {
  const habiaCache = cargarCacheOffline();
  document.getElementById('splash').classList.add('hidden');
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('main').classList.add('hidden');
  document.getElementById('modulos-home').classList.remove('hidden');
  actualizarChipUsuario();
  actualizarBannerOffline(true);
  chequearAlertaKilometraje();
  if (habiaCache) {
    _renderTodoDesdeMemoria();
  } else {
    toast('Sin conexión y sin datos guardados todavía', 'error');
  }
}

window.addEventListener('online', () => {
  actualizarBannerOffline(false);
  // Al recuperar señal, refrescamos datos en background
  if (typeof loadData === 'function' && accessToken) loadData(true);
});
window.addEventListener('offline', () => actualizarBannerOffline(true));

// ── Roles de usuario ──────────────────────────────────────────
// userRole: valor singular ('admin' | 'viewer' | el primer módulo asignado)
//   — se mantiene por compatibilidad con chequeos puntuales que solo
//   necesitan saber "¿es admin?" o similar.
// userRoles: lista completa de módulos asignados (puede tener más de uno,
//   ej. ['flota','containers']) — es la fuente real para saber a qué
//   módulos puede entrar la persona. Vacía si es 'admin' o 'viewer'.
let userRole  = null;
let userRoles = [];
let userEmail = null;

const ROLE_KEY  = 'lst_user_role';
const ROLES_KEY = 'lst_user_roles';
const EMAIL_KEY = 'lst_user_email';

// ── Aviso de kilometraje/horómetro (solo admin) ─────────────────
// Nota discreta dentro del módulo Flota (dashboard móvil y vista Equipos de
// escritorio) que recuerda actualizar el kilometraje/horómetro de los
// equipos que no tienen GPS. No depende de datos por vehículo (no hay campo
// "tiene GPS" en la hoja): es simplemente un recordatorio periódico que se
// guarda por navegador. Se muestra si pasaron KM_ALERT_DIAS desde la última
// vez que el admin apretó "Hecho" (o si nunca se mostró), y desaparece al
// apretar ese botón hasta que vuelvan a pasar esos días.
const KM_ALERT_KEY  = 'lst_km_alert_last_ts';
const KM_ALERT_DIAS = 10;
const KM_ALERT_IDS  = ['km-alert-note', 'dt-km-alert-note'];

function chequearAlertaKilometraje() {
  const last = parseInt(localStorage.getItem(KM_ALERT_KEY) || '0');
  const diasPasados = (Date.now() - last) / (1000 * 60 * 60 * 24);
  const mostrar = userRole === 'admin' && (!last || diasPasados >= KM_ALERT_DIAS);
  KM_ALERT_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', !mostrar);
  });
}

function descartarAlertaKilometraje() {
  try { localStorage.setItem(KM_ALERT_KEY, Date.now().toString()); } catch(e) {}
  KM_ALERT_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
}

// ── OAuth / Google Identity Services ─────────────────────────
let tokenClient  = null;
let accessToken  = null;
let tokenExpiry  = 0;
let isRenewing   = false;  // evita múltiples renovaciones simultáneas
let _ultimaActividad = Date.now();
['pointerdown','keydown','touchstart','wheel'].forEach(ev =>
  window.addEventListener(ev, () => { _ultimaActividad = Date.now(); }, { passive: true, capture: true }));

const TOKEN_KEY  = 'lst_access_token';
const EXPIRY_KEY = 'lst_token_expiry';

// Guarda token en localStorage con tiempo de expiración
function saveToken(token, expiresIn) {
  accessToken = token;
  tokenExpiry = Date.now() + (expiresIn - 60) * 1000; // 60s de margen
  try {
    localStorage.setItem(TOKEN_KEY,  token);
    localStorage.setItem(EXPIRY_KEY, tokenExpiry.toString());
    // También en sessionStorage como respaldo
    sessionStorage.setItem(TOKEN_KEY,  token);
    sessionStorage.setItem(EXPIRY_KEY, tokenExpiry.toString());
  } catch(e) {}
}

// Carga token guardado si aún es válido (localStorage o sessionStorage)
function loadSavedToken() {
  try {
    // Intentar localStorage primero
    let token  = localStorage.getItem(TOKEN_KEY);
    let expiry = parseInt(localStorage.getItem(EXPIRY_KEY) || '0');
    // Fallback a sessionStorage
    if (!token || expiry <= Date.now()) {
      token  = sessionStorage.getItem(TOKEN_KEY);
      expiry = parseInt(sessionStorage.getItem(EXPIRY_KEY) || '0');
    }
    if (token && expiry > Date.now()) {
      accessToken = token;
      tokenExpiry = expiry;
      return true;
    }
  } catch(e) {}
  return false;
}

function clearToken() {
  accessToken = null;
  tokenExpiry = 0;
  try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(EXPIRY_KEY); } catch(e) {}
}

function isTokenValid() {
  return accessToken && tokenExpiry > Date.now();
}

let _loginForzarConsent = false;
function initOAuth() {
  if (typeof google === 'undefined') {
    setTimeout(initOAuth, 300);
    return;
  }
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: CONFIG.CLIENT_ID,
    scope: CONFIG.SCOPES + ' https://www.googleapis.com/auth/userinfo.email',
    // Evita que las renovaciones "silenciosas" (prompt:'') abran una
    // ventanita real que se abre y se cierra sola de golpe — con esto,
    // en navegadores compatibles (Chrome/Edge/Android) Google usa un
    // mecanismo del propio navegador (FedCM) en vez de un popup visible.
    // En Safari/iOS no aplica (Apple no soporta FedCM todavía), por eso
    // ahí puede seguir viéndose el flash puntualmente.
    use_fedcm_for_prompt: true,
    // Si la ventana de Google se bloquea, se cierra o no llega a abrir, Google solo avisa por aquí
    // (el callback normal nunca se dispara) — sin esto la pantalla quedaba pegada en "Conectando..."
    error_callback: (err) => {
      const t = (err && err.type) || '';
      _loginUsarRedirect = true;    // el popup falló: el próximo toque entra por redirección (sin ventana emergente)
      _loginForzarConsent = true;   // el intento silencioso no alcanzó: el próximo toque abre la pantalla completa de Google (elegir cuenta / permitir)
      const hint = document.getElementById('login-hint');
      if (hint && !isTokenValid()) hint.textContent = t === 'popup_failed_to_open'
        ? 'El navegador bloqueó la ventana de Google — permite ventanas emergentes e intenta de nuevo'
        : 'No se completó — toca el botón otra vez, ahora entrará de otra forma' + (t ? ' (' + t + ')' : '');
      const sp = document.getElementById('login-spinner'); if (sp) sp.classList.add('hidden');
      const bt = document.getElementById('login-btn'); if (bt) { bt.disabled = false; bt.classList.remove('hidden'); }
    },
    callback: async (response) => {
      if (response.error) {
        document.getElementById('login-hint').textContent = 'Error: ' + response.error;
        clearToken();
        return;
      }
      saveToken(response.access_token, response.expires_in || 3600);
      await _loginPostToken();
    },
  });
  _initOAuthResto();
}

// Todo lo que pasa justo después de obtener un token (sirve tanto para el
// popup de Google como para el inicio de sesión por redirección)
async function _loginPostToken() {
      try { 
        localStorage.setItem('lst_had_login', '1');
        localStorage.setItem('lst_has_drive_scope', '1');
      } catch(e) {}

      // Obtener email via tokeninfo — no requiere scope extra, siempre funciona
      userEmail = '';
      try {
        const tiRes = await fetch(`https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${accessToken}`);
        const ti = await tiRes.json();
        userEmail = (ti.email || '').toLowerCase().trim();
        console.log('[AUTH] tokeninfo response:', ti);
      } catch(e) {
        console.warn('[AUTH] tokeninfo falló:', e.message);
      }

      // Respaldo: userinfo
      if (!userEmail) {
        try {
          const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { 'Authorization': 'Bearer ' + accessToken }
          });
          const info = await infoRes.json();
          userEmail = (info.email || '').toLowerCase().trim();
        } catch(e) {
          console.warn('[AUTH] userinfo falló:', e.message);
        }
      }

      console.log('[AUTH] Email detectado:', userEmail || '(vacío)');
      try { localStorage.setItem(EMAIL_KEY, userEmail); } catch(e) {}

      // Verificar rol en hoja USUARIOS
      await checkUserRole();

      document.getElementById('login-screen').classList.add('hidden');
      document.getElementById('splash').classList.remove('hidden');
      loadData();
}

// ── Inicio de sesión por REDIRECCIÓN (sin ventana emergente) ──
// Alternativa al popup de Google: la página completa va a Google y vuelve con
// el token en la URL. Funciona en celulares/navegadores donde el popup se
// cierra solo (popup_closed). Requiere que la URL de la app esté en
// "URIs de redireccionamiento autorizados" del cliente OAuth.
let _loginUsarRedirect = false;
// Siempre la dirección "de carpeta" (…/flota-equipos/), que es la que está autorizada en Google Cloud.
// La app instalada (PWA) abre ./index.html, y sin esta normalización Google recibía …/index.html
// y respondía redirect_uri_mismatch.
function _redirectUri() {
  let p = location.pathname.replace(/index\.html$/, '');
  if (!p.endsWith('/')) p += '/';
  return location.origin + p;
}
function signInRedirect() {
  try {
    const st = Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('lst_oauth_state', st);
    const eq = sessionStorage.getItem('lst_eq_pend');
    if (eq) localStorage.setItem('lst_oauth_eq', eq);
    const q = new URLSearchParams({
      client_id: CONFIG.CLIENT_ID,
      redirect_uri: _redirectUri(),
      response_type: 'token',
      scope: CONFIG.SCOPES + ' https://www.googleapis.com/auth/userinfo.email',
      include_granted_scopes: 'true',
      prompt: 'select_account consent',
      state: st
    });
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + q.toString();
  } catch (e) {
    const h = document.getElementById('login-hint'); if (h) h.textContent = 'No se pudo abrir Google: ' + e.message;
  }
}
// Al volver de Google: #access_token=...&state=... → true si se procesó
function _procesarRetornoOAuth() {
  const h = location.hash || '';
  if (!/access_token=|error=/.test(h)) return false;
  const p = new URLSearchParams(h.replace(/^#/, ''));
  const st = p.get('state');
  let esperado = null; try { esperado = localStorage.getItem('lst_oauth_state'); } catch (e) {}
  if (!st || !esperado || st !== esperado) return false;
  try { localStorage.removeItem('lst_oauth_state'); } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const eq = localStorage.getItem('lst_oauth_eq');
    if (eq) { sessionStorage.setItem('lst_eq_pend', eq); localStorage.removeItem('lst_oauth_eq'); }
  } catch (e) {}
  const tok = p.get('access_token');
  if (!tok) {
    mostrarLogin('Google no autorizó el acceso (' + (p.get('error') || 'error') + ') — toca el botón para reintentar', false);
    return true;
  }
  saveToken(tok, parseInt(p.get('expires_in'), 10) || 3600);
  try { localStorage.setItem('lst_login_redirect', '1'); } catch (e) {}
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('splash').classList.remove('hidden');
  _loginPostToken();
  return true;
}

function _initOAuthResto() {

  // Renueva silenciosamente el token 10 min antes de que expire.
  // OJO: aunque se pide "silencioso" (prompt:''), Google Identity Services
  // de todas formas abre y cierra solo una ventanita real para renovarlo
  // (use_fedcm_for_prompt de arriba debería evitarlo, pero depende de que
  // el navegador tenga FedCM habilitado — en Chrome de escritorio/Android
  // viene desactivado por defecto para mucha gente, así que el flash se
  // sigue viendo igual). Como no se puede evitar el flash en sí, se evita
  // al menos que se vea: si la persona tiene la pestaña/app abierta y a la
  // vista, se pospone la renovación hasta que la pestaña quede en segundo
  // plano (cambia de app, bloquea el celular, minimiza, etc.) — ahí el
  // flash pasa sin que nadie lo vea. Solo si quedan menos de 60s para que
  // el token expire de verdad se fuerza la renovación aunque siga a la
  // vista, para no romper la sesión por priorizar no molestar.
  function _intentarRenovacionSilenciosa() {
    if (isRenewing) return;
    if (!accessToken) return;
    const faltan = tokenExpiry - Date.now();
    if (faltan > 15 * 60 * 1000) return; // todavía falta demasiado, ni vale la pena mirar
    // A la vista y no urgente: solo renovar si la persona lleva un rato sin
    // tocar nada (o la ventana perdió el foco, ej. está en otra ventana del PC).
    // Así la ventanita no le salta en medio de lo que está haciendo.
    const quieta = (Date.now() - _ultimaActividad) > 20 * 1000;
    if (document.visibilityState === 'visible' && document.hasFocus() && !quieta && faltan > 60 * 1000) return;

    isRenewing = true;
    const prevCb = tokenClient.callback;
    let resuelto = false;

    // Watchdog: si el callback silencioso nunca se dispara (problema conocido
    // en Safari/iOS), sin esto 'isRenewing' quedaría en true para siempre y
    // esta renovación jamás se volvería a intentar — el token expira y la
    // sesión queda rota en silencio hasta que la persona recargue la página.
    const watchdog = setTimeout(() => {
      if (resuelto) return;
      resuelto = true;
      tokenClient.callback = prevCb;
      isRenewing = false;
    }, 8000);

    tokenClient.callback = (response) => {
      if (resuelto) return;
      resuelto = true;
      clearTimeout(watchdog);
      tokenClient.callback = prevCb;
      isRenewing = false;
      if (response.error) { return; }
      saveToken(response.access_token, response.expires_in || 3600);
    };
    const hint = localStorage.getItem(EMAIL_KEY) || '';
    tokenClient.requestAccessToken({ prompt: '', login_hint: hint });
  }

  setInterval(_intentarRenovacionSilenciosa, 15 * 1000);
  // Pierde el foco (cambia a otra ventana/app en el PC): buen momento para renovar
  window.addEventListener('blur', () => setTimeout(_intentarRenovacionSilenciosa, 500));
  // Vuelve el PC de suspensión / se vuelve a la pestaña: si el token venció, renovar ya
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && accessToken && tokenExpiry - Date.now() < 60 * 1000) _intentarRenovacionSilenciosa();
  });
  // En cuanto la pestaña/app pasa a segundo plano, se aprovecha ESE
  // instante para renovar de una — es la mejor oportunidad de que el
  // flash de la ventanita pase completamente inadvertido, en vez de
  // esperar hasta el próximo chequeo cada 30s.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) _intentarRenovacionSilenciosa();
  });
}

function signIn() {
  document.getElementById('login-hint').textContent = 'Conectando...';
  let _pref = false; try { _pref = localStorage.getItem('lst_login_redirect') === '1'; } catch (e) {}
  if (_loginUsarRedirect || _pref) { signInRedirect(); return; }
  if (!tokenClient) { initOAuth(); setTimeout(signIn, 600); return; }
  const hadLogin    = localStorage.getItem('lst_had_login');
  const hasAllScopes = localStorage.getItem('lst_has_drive_scope');
  const savedEmail  = localStorage.getItem(EMAIL_KEY) || '';
  // Primera vez: consent para obtener todos los permisos
  // Veces siguientes: silencioso con login_hint para evitar popup de cuenta
  const esSilencioso = hadLogin && hasAllScopes && !_loginForzarConsent;
  _loginForzarConsent = false;
  const opts = esSilencioso
    ? { prompt: '', login_hint: savedEmail }
    : { prompt: 'consent', include_granted_scopes: 'true' };

  if (esSilencioso) {
    // Watchdog: si el intento silencioso nunca dispara callback (problema
    // conocido en Safari/iOS), el botón quedaría pegado en "Conectando..."
    // para siempre. Si pasan 6s sin respuesta, se reintenta pidiendo consent
    // visible en vez de quedar colgado.
    let resuelto = false;
    const prevCb = tokenClient.callback;
    const watchdog = setTimeout(() => {
      if (resuelto) return;
      resuelto = true;
      tokenClient.callback = prevCb;
      document.getElementById('login-hint').textContent = 'Conectando...';
      tokenClient.requestAccessToken({ prompt: 'consent', include_granted_scopes: 'true' });
    }, 6000);
    tokenClient.callback = (response) => {
      if (resuelto) return;
      resuelto = true;
      clearTimeout(watchdog);
      tokenClient.callback = prevCb;
      if (prevCb) prevCb(response);
    };
  }

  // Red de seguridad: si en 40 s no hubo sesión ni error (mala señal, ventana que no abrió), se libera el botón
  setTimeout(() => {
    const h = document.getElementById('login-hint');
    if (!isTokenValid() && h && h.textContent.startsWith('Conectando')) h.textContent = 'No hubo respuesta de Google — revisa tu señal y toca el botón otra vez';
  }, 40000);
  tokenClient.requestAccessToken(opts);
}

// Asegura que haya token válido antes de llamar a la API
function ensureToken(forzar) {
  return new Promise((resolve, reject) => {
    // forzar=true se usa cuando Google ya rechazó una petición real con
    // 401 aunque el token parecía válido localmente (pudo vencer justo
    // en el medio, o revocarse por otro motivo) — en ese caso no alcanza
    // con confiar en isTokenValid(), hay que renovar sí o sí.
    if (!forzar && isTokenValid()) { resolve(); return; }
    if (!tokenClient) { reject(new Error('OAuth no iniciado')); return; }
    // Intenta renovar silenciosamente (sin popup), hasta 2 reintentos
    let intentos = 0;
    function intentarRenovar() {
      intentos++;
      const prevCallback = tokenClient.callback;
      let resuelto = false;

      // Watchdog: en Safari/iOS el callback silencioso puede no dispararse
      // NUNCA (ni éxito ni error) — problema conocido de Google Identity
      // Services ahí. Sin este timeout, esta Promise quedaría pendiente para
      // siempre y CUALQUIER acción de la app (guardar, cargar, mover, etc.)
      // se vería "pegada" indefinidamente en ese dispositivo.
      const watchdog = setTimeout(() => {
        if (resuelto) return;
        resuelto = true;
        tokenClient.callback = prevCallback;
        if (intentos < 2) {
          setTimeout(intentarRenovar, 1500);
        } else {
          reject(new Error('timeout_renovacion_silenciosa'));
        }
      }, 6000);

      tokenClient.callback = (response) => {
        if (resuelto) return;
        resuelto = true;
        clearTimeout(watchdog);
        tokenClient.callback = prevCallback;
        if (response.error) {
          if (intentos < 2 && response.error !== 'access_denied') {
            // Reintento con pequeño delay
            setTimeout(intentarRenovar, 1500);
          } else {
            reject(new Error(response.error));
          }
          return;
        }
        saveToken(response.access_token, response.expires_in || 3600);
        resolve();
      };
      tokenClient.requestAccessToken({ prompt: '' });
    }
    intentarRenovar();
  });
}

// ── Control de roles ──────────────────────────────────────────
// Busca el email en la hoja USUARIOS (col A=email, col B=rol).
// Roles soportados: 'admin' (todo) · 'mover' (solo Movimientos) ·
// 'andamios' (solo Andamios) · 'flota' (solo Flota) · 'chofer' (solo
// Bitácora & Combustible) · 'inventario' (solo Generadores/Maq. Menor/
// Herramientas) · 'containers' (solo Containers) · 'arriendos' (solo
// Arriendos) — cada uno de estos 7 roles de módulo SOLO ve y puede
// entrar a su propio módulo en la pantalla de inicio, el resto queda
// oculto, y puede EDITAR dentro de ese módulo. Agregando "-viewer" a
// cualquiera de estos 7 (ej. 'flota-viewer') se obtiene la misma
// restricción de "solo ese módulo en el home", pero sin permiso de
// edición — ve solo su módulo, todo en solo lectura, igual que el rol
// 'viewer' pero acotado a uno solo en vez de a los 6. 'viewer' a secas
// (cualquier otro valor o ausencia de match) sigue viendo TODO en solo
// lectura, sin restricción de módulo.
const ROLES_DE_MODULO = ['mover', 'andamios', 'flota', 'chofer', 'inventario', 'containers', 'arriendos', 'bodeguero', 'documentos'];
// Versión "solo lectura" de cada rol de módulo: mismo acceso a UN solo
// módulo en la pantalla de inicio, pero sin desbloquear edición ahí adentro
// — a diferencia de 'flota', 'andamios', etc. (que si dan permiso de
// escritura), este token nunca aparece en MODO_CLASE más abajo, así que
// applyViewerMode() no le agrega ninguna clase "-mode" que reactive
// botones: la persona queda en puro viewer-mode, solo que restringido a
// ver nada más que ese módulo en el home. Ej: 'flota-viewer' en la celda
// de rol de USUARIOS = ve solo la tarjeta Flota, todo en solo lectura.
const ROLES_DE_MODULO_VIEWER = ROLES_DE_MODULO.map(r => r + '-viewer');

// Alias de nombres de rol: el token interno de un par de módulos no
// coincide con cómo se llaman en la propia app, así que es un error fácil
// de cometer al cargar la hoja USUARIOS (ej. escribir "bitacora-viewer"
// pensando en el módulo "Bitácora y Combustible", cuando el token real es
// "chofer"). Si el rol escrito no coincide con nada y termina cayendo al
// 'viewer' general (ve TODO en vez de solo ese módulo), es casi siempre
// por esto — así que se acepta el nombre visible como alias del token real,
// tanto la versión con permiso de escritura como la "-viewer".
const ALIAS_ROL = {
  'bitacora': 'chofer', 'bitácora': 'chofer', 'combustible': 'chofer',
  'movimientos': 'mover', 'movimiento': 'mover',
};
function _normalizarTokenRol(token) {
  const esViewer = token.endsWith('-viewer');
  const base = esViewer ? token.slice(0, -'-viewer'.length) : token;
  const baseReal = ALIAS_ROL[base] || base;
  return esViewer ? baseReal + '-viewer' : baseReal;
}

function _asignarRolDesdeTokens(celdaTokens) {
  // La celda puede traer varios roles separados por coma (ej: "flota,containers")
  // para dar acceso a más de un módulo a la misma persona.
  const tokens = celdaTokens.map(t => _normalizarTokenRol(t.trim())).filter(Boolean);
  if (tokens.includes('admin')) {
    userRole  = 'admin';
    userRoles = ['admin'];
    return;
  }
  const validos = tokens.filter(t => ROLES_DE_MODULO.includes(t) || ROLES_DE_MODULO_VIEWER.includes(t));
  if (validos.length) {
    userRoles = validos;
    // userRole (singular) se mantiene por compatibilidad con chequeos
    // puntuales que solo miran un valor — guarda el primero de la lista.
    userRole = validos[0];
  } else {
    userRole  = 'viewer';
    userRoles = [];
  }
}

// Personas cuyo único rol es 'bodeguero' (o su versión de solo lectura): no
// necesitan acceso a la planilla — todo lo suyo pasa por el Apps Script.
function _esSoloBodeguero() {
  return userRole !== 'admin' && userRoles.length > 0 && userRoles.every(r => r === 'bodeguero' || r === 'bodeguero-viewer');
}

async function checkUserRole() {
  try {
    const sheet = CONFIG.SHEET_USUARIOS || 'USUARIOS';
    const url = `${SHEETS_BASE}/${CONFIG.SHEET_ID}/values/${encodeURIComponent(`'${sheet}'!A2:B100`)}`;
    const res = await fetch(url, { headers: { 'Authorization': 'Bearer ' + accessToken } });
    if (!res.ok) throw new Error('Sheet USUARIOS no disponible');
    const data = await res.json();
    const rows = data.values || [];
    const match = rows.find(r => (r[0]||'').toLowerCase().trim() === userEmail);
    const celda = match ? (match[1]||'').toLowerCase().trim() : '';
    _asignarRolDesdeTokens(celda.split(','));
  } catch(e) {
    // Sin acceso directo a la planilla (caso del bodeguero): el rol se pide
    // al Apps Script, que lo lee de USUARIOS con los permisos del dueño.
    try {
      const d = await _appsScriptCall('mi_rol', {});
      _asignarRolDesdeTokens(d.tokens || []);
    } catch (e2) {
      // Si tampoco responde el script, cualquier email desconocido es viewer
      console.warn('[ROLE] No se pudo leer USUARIOS, asignando viewer:', e.message, '/', e2.message);
      userRole  = 'viewer';
      userRoles = [];
    }
  }
  try {
    localStorage.setItem(ROLE_KEY, userRole);
    localStorage.setItem(ROLES_KEY, JSON.stringify(userRoles));
    localStorage.setItem(EMAIL_KEY, userEmail || '');
  } catch(e) {}
  applyViewerMode();
  actualizarChipUsuario();
  console.log('[ROLE] Email:', userEmail, '→ Roles:', userRoles.length ? userRoles.join(', ') : userRole);
}

// Aplica las clases de modo en el body según el rol:
// - admin    → sin clases (acceso total)
// - mover    → 'viewer-mode' (todo en solo lectura) + 'mover-mode' (puede usar
//              los controles del módulo Movimientos, marcados con .mov-action-btn)
// - andamios → 'viewer-mode' (todo en solo lectura) + 'andamios-mode' (puede
//              usar los controles del módulo Andamios, marcados con .and-action-btn)
// - flota    → 'viewer-mode' (todo en solo lectura) + 'flota-mode' (puede
//              modificar todo dentro del módulo Flota — ficha, editar equipo,
//              registrar eventos/mantenciones)
// - viewer   → solo 'viewer-mode' (solo lectura en toda la app)
// - {modulo}-viewer → 'viewer-mode' nada más (a propósito no tiene entrada
//              acá): ve solo la tarjeta de ese módulo en el home (por
//              MODO_TARJETA_CLASE más abajo), pero sin ninguna clase
//              "-mode" que reactive los botones de edición — a diferencia
//              de 'flota', 'andamios', etc., queda en solo lectura ahí
//              también, igual que el resto de la app.
const MODO_CLASE = {
  mover: 'mover-mode', andamios: 'andamios-mode', flota: 'flota-mode',
  chofer: 'chofer-mode', inventario: 'inventario-mode', containers: 'containers-mode',
  arriendos: 'arriendos-mode', bodeguero: 'bodeguero-mode',
};
// Clase distintiva de cada tarjeta de módulo en la pantalla de inicio, para
// saber cuáles mostrar según los roles de la persona. Los roles "-viewer"
// muestran la MISMA tarjeta que su versión con permiso de escritura — la
// diferencia entre poder editar o no la da MODO_CLASE de arriba, no esto.
const MODO_TARJETA_CLASE = {
  mover: 'modulo-card--mov', andamios: 'modulo-card--and', flota: 'modulo-card--flota',
  chofer: 'modulo-card--bit', inventario: 'modulo-card--inv', containers: 'modulo-card--cont',
  arriendos: 'modulo-card--arr', bodeguero: 'modulo-card--comb', documentos: 'modulo-card--doc',
  'mover-viewer': 'modulo-card--mov', 'andamios-viewer': 'modulo-card--and', 'flota-viewer': 'modulo-card--flota',
  'chofer-viewer': 'modulo-card--bit', 'inventario-viewer': 'modulo-card--inv', 'containers-viewer': 'modulo-card--cont',
  'arriendos-viewer': 'modulo-card--arr', 'bodeguero-viewer': 'modulo-card--comb', 'documentos-viewer': 'modulo-card--doc',
};

function applyViewerMode() {
  document.body.classList.remove('viewer-mode', 'mover-mode', 'andamios-mode', 'flota-mode', 'chofer-mode', 'inventario-mode', 'containers-mode', 'arriendos-mode', 'bodeguero-mode');

  if (userRole !== 'admin') {
    document.body.classList.add('viewer-mode');
    // Se agregan TODAS las clases de modo que correspondan — si la persona
    // tiene más de un módulo asignado (ej. userRoles = ['flota','containers']),
    // cada clase reactiva la edición solo dentro de SU módulo; al no haber
    // ninguna regla de "ocultar los demás" mezclada ahí, combinan bien
    // sin pisarse entre sí.
    userRoles.forEach(r => {
      const clase = MODO_CLASE[r];
      if (clase) document.body.classList.add(clase);
    });
  }

  // Qué tarjetas de módulo se ven en la pantalla de inicio: admin y viewer
  // ven las 6; el resto ve solo la(s) de los módulos que tenga asignados.
  aplicarRestriccionModulosHome();

  // Controles reservados para admin (ej: herramientas de reparación de datos)
  // — ocultos por defecto en el HTML, se muestran solo si el rol es admin.
  document.querySelectorAll('.admin-only-btn').forEach(el => {
    el.style.display = (userRole === 'admin') ? '' : 'none';
  });
}

// Muestra/oculta las tarjetas de módulo y el botón "Generar resumen" según
// los roles de la persona. Vive en JS (no en CSS con selectores fijos por
// rol) justamente para poder combinar cualquier cantidad de módulos sin
// que las reglas de "ocultar los demás" de cada rol se pisen entre sí.
// Oculta el título de un grupo cuando ninguna de sus tarjetas se ve para esa persona
function _ocultarGruposVaciosHome() {
  document.querySelectorAll('.modulos-grupo').forEach(g => {
    const hay = Array.from(g.querySelectorAll('.modulo-card')).some(c => c.style.display !== 'none');
    g.style.display = hay ? '' : 'none';
  });
}

function aplicarRestriccionModulosHome() {
  const cards = document.querySelectorAll('.modulo-card');
  const resumenWrap = document.querySelector('.modulos-resumen-wrap');
  const listas = document.querySelectorAll('.modulos-lista');

  const irrestricto = (userRole === 'admin' || userRole === 'viewer' || !userRoles.length);

  cards.forEach(c => { c.style.display = ''; });
  if (resumenWrap) resumenWrap.style.display = '';
  listas.forEach(l => l.classList.remove('modulos-lista--restringido'));

  // La tarjeta Documentos por obra es solo para admin o quien tenga el token "documentos"
  const verDocs = (userRole === 'admin' || userRoles.includes('documentos') || userRoles.includes('documentos-viewer'));
  const cardDoc = document.querySelector('.modulo-card--doc');
  if (cardDoc && !verDocs) cardDoc.style.display = 'none';

  if (irrestricto) { _ocultarGruposVaciosHome(); _actualizarScrollHintModulos(); return; }

  const clasesPermitidas = userRoles.map(r => MODO_TARJETA_CLASE[r]).filter(Boolean);
  cards.forEach(c => {
    const permitida = clasesPermitidas.some(cls => c.classList.contains(cls));
    c.style.display = permitida ? '' : 'none';
  });
  if (resumenWrap) resumenWrap.style.display = 'none';
  // Con menos de las 6 tarjetas visibles, se centran (en vez de quedar
  // pegadas a la izquierda) y quedan todas del mismo ancho fijo (ver
  // .modulos-lista--restringido en style.css) — así ninguna se ve más
  // angosta o más ancha que las demás según lo largo de su texto.
  listas.forEach(l => l.classList.add('modulos-lista--restringido'));
  _ocultarGruposVaciosHome();
  _actualizarScrollHintModulos();
}

// ── Aviso "Más módulos" en la pantalla de inicio (solo móvil) ──
// Se muestra cuando queda alguna tarjeta sin asomar todavía en el
// scroll, y se oculta apenas empieza a verse la ÚLTIMA tarjeta (no hace
// falta llegar hasta el fondo del todo) — así avisa que hay más sin
// quedar pegado ahí más tiempo del necesario.
function _actualizarScrollHintModulos() {
  const home = document.getElementById('modulos-home');
  const hint = document.getElementById('modulos-scroll-hint');
  if (!home || !hint) return;

  const cards = Array.from(document.querySelectorAll('#modulos-home .modulo-card'))
    .filter(c => c.offsetParent !== null); // solo las visibles (respeta restricción por rol)
  const ultima = cards[cards.length - 1];

  let faltaPorVer = home.scrollHeight - home.scrollTop - home.clientHeight > 24;
  if (ultima) {
    const r = ultima.getBoundingClientRect();
    const limiteInferior = home.getBoundingClientRect().bottom;
    // Apenas asoma el borde de arriba de la última tarjeta, se considera "ya se ve"
    if (r.top < limiteInferior) faltaPorVer = false;
  }
  hint.classList.toggle('mostrar', faltaPorVer);
}

function authHeader() {
  return { 'Authorization': 'Bearer ' + accessToken };
}

// ── Chip de usuario (email + cerrar sesión) ─────────────────────
// Se muestra en la pantalla de inicio (modulos-home), que es la única
// pantalla común a mobile y desktop.
function actualizarChipUsuario() {
  const el = document.getElementById('user-chip-email');
  if (!el) return;
  const email = userEmail || localStorage.getItem(EMAIL_KEY) || '';
  if (!email) { el.innerHTML = ''; return; }
  const inicial = email.charAt(0).toUpperCase();
  el.innerHTML = `<span class="mfu-avatar">${inicial}</span><span class="mfu-email">${email}</span>`;
}

function cerrarSesion() {
  if (!confirm('¿Cerrar sesión? Vas a tener que iniciar sesión con Google de nuevo para volver a usar la app.')) return;

  try {
    if (accessToken && typeof google !== 'undefined' && google.accounts && google.accounts.oauth2) {
      google.accounts.oauth2.revoke(accessToken, () => {});
    }
  } catch(e) {}

  clearToken();
  try {
    localStorage.removeItem('lst_had_login');
    localStorage.removeItem('lst_has_drive_scope');
    localStorage.removeItem(EMAIL_KEY);
    localStorage.removeItem(ROLE_KEY);
    localStorage.removeItem(ROLES_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
  } catch(e) {}

  userEmail = null;
  userRole  = null;
  userRoles = [];
  tokenClient = null; // fuerza a initOAuth() a crear un tokenClient nuevo en el próximo login

  const modulosHome = document.getElementById('modulos-home');
  const mainEl      = document.getElementById('main');
  if (modulosHome) modulosHome.classList.add('hidden');
  if (mainEl)      mainEl.classList.add('hidden');

  mostrarLogin('Inicia sesión para acceder a los datos', false);
}

// ── Utilidades ────────────────────────────────────────────────
function parseEstado(raw) {
  if (!raw) return 'sin-dato';
  const r = raw.toLowerCase().trim();
  if (r.includes('reparaci')) return 'rep';
  if (r.includes('deteni') || r.includes('vender') || r.includes('parada')) return 'det';
  // obs antes de op para que "operativo (con observaciones)" quede como obs
  if (r.includes('observaci') || r.includes('falla') || r.includes('presenta')) return 'obs';
  if (r.includes('operativ')) return 'op';
  return 'otro';
}
const ESTADO_LABEL = { op:'Operativo', obs:'Con observaciones', det:'Detenido', rep:'En reparación', 'sin-dato':'Sin dato', otro:'Otro' };
const ESTADO_COLOR = { op:'green', obs:'amber', det:'red', rep:'blue', otro:'gray' };

// ── Chevron SVG para reemplazar el › unicode en tarjetas ──
const CHEVRON = `<span class="card-chevron"><svg viewBox="0 0 24 24" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>`;

// ── Empty state con ícono contextual ──
// ══ EFECTOS COMPARTIDOS (números animados, esqueleto de carga, botón con confirmación) ══

// Anima un número de un valor a otro contando — usado en todos los contadores
// de la app (Flota, Inventario, Containers, Andamios, Arriendos). Si el
// elemento no existe o el valor no cambió, no hace nada (evita animar de
// nuevo un número que ya está mostrando lo mismo).
function animarContador(el, valorFinal, duracionMs = 700) {
  if (!el) return;
  valorFinal = parseInt(valorFinal, 10) || 0;
  const valorInicial = parseInt(el.textContent, 10) || 0;
  if (valorInicial === valorFinal) { el.textContent = valorFinal; return; }
  if (el._animContadorRAF) cancelAnimationFrame(el._animContadorRAF);
  const t0 = performance.now();
  function tick(t) {
    const p = Math.min(1, (t - t0) / duracionMs);
    const eased = 1 - Math.pow(1 - p, 3); // ease-out cúbico, mismo look en todos lados
    el.textContent = Math.round(valorInicial + (valorFinal - valorInicial) * eased);
    if (p < 1) { el._animContadorRAF = requestAnimationFrame(tick); }
    else { el._animContadorRAF = null; }
  }
  el._animContadorRAF = requestAnimationFrame(tick);
}

// Devuelve el HTML de N tarjetas "esqueleto" (con shimmer) para mostrar
// mientras se cargan los datos de un módulo, en vez de dejar la lista en
// blanco. Usar en el contenedor de la lista JUSTO ANTES de pedir los datos
// (fetchSheet), y se pisa solo cuando el render real corre después.
function skeletonCards(n = 3) {
  let html = '';
  for (let i = 0; i < n; i++) {
    html += `<div class="skel-card">
      <div class="skel-icon"></div>
      <div class="skel-lines">
        <div class="skel-bar" style="width:${60 + (i % 3) * 8}%"></div>
        <div class="skel-bar skel-bar--sm" style="width:${35 + (i % 2) * 10}%"></div>
      </div>
    </div>`;
  }
  return html;
}

// Pone un botón de "Guardar" en estado cargando → check ✓ → estado normal.
// Uso: en vez de `btn.disabled=true; btn.textContent='Guardando...'`, llamar
// `btnEstado(btn, 'cargando')` antes del await, y `btnEstado(btn, 'ok')` en
// vez del toast de éxito (el botón mismo hace de confirmación visual). Si
// hay un error, `btnEstado(btn, 'reset')` lo deja como estaba.
function btnEstado(btn, estado, textoNormal) {
  if (!btn) return;
  if (!btn._textoOriginal) btn._textoOriginal = textoNormal || btn.textContent;
  const spinner = `<svg viewBox="0 0 24 24" width="14" height="14" style="animation:btn-spin .7s linear infinite;vertical-align:-2px;margin-right:5px"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="14 40" stroke-linecap="round"/></svg>`;
  const check   = `<svg viewBox="0 0 24 24" width="14" height="14" style="vertical-align:-2px;margin-right:5px"><path d="M4 12l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="24" stroke-dashoffset="24" style="animation:btn-check .35s ease forwards"/></svg>`;

  if (estado === 'cargando') {
    btn.disabled = true;
    btn.innerHTML = spinner + 'Guardando...';
  } else if (estado === 'ok') {
    btn.innerHTML = check + 'Listo';
    btn.classList.add('btn-estado-ok');
    setTimeout(() => {
      btn.disabled = false;
      btn.innerHTML = btn._textoOriginal;
      btn.classList.remove('btn-estado-ok');
    }, 1100);
  } else { // 'reset' — algo falló, volver como estaba sin esperar
    // Si ya se está mostrando el check de éxito, lo dejamos terminar solo
    // (así funciona con un simple "reset" llamado desde `finally`, sin que
    // cada función tenga que distinguir a mano el camino de éxito del de error)
    if (btn.classList.contains('btn-estado-ok')) return;
    btn.disabled = false;
    btn.innerHTML = btn._textoOriginal;
  }
}

function emptyState(titulo, subtitulo, iconPath) {
  const path = iconPath || `<path d="M3 7h18M3 12h18M3 17h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`;
  return `<div class="empty">
    <div class="empty-icon"><svg viewBox="0 0 24 24" fill="none">${path}</svg></div>
    <div class="empty-title">${titulo}</div>
    ${subtitulo ? `<div class="empty-sub">${subtitulo}</div>` : ''}
  </div>`;
}

// Logos de marcas (recortados y con fondo transparente) — se muestran como
// una insignia chica sobre el ícono del equipo en la ficha. Si la marca no
// está en esta lista, simplemente no se muestra ninguna insignia (no hace
// falta tener el logo de todas las marcas para que esto funcione).
const LOGOS_MARCA = {
  'CHEVROLET':     'logos-marcas/chevrolet.png',
  'DONGFENG':      'logos-marcas/dongfeng.png',
  'HYUNDAI':       'logos-marcas/hyundai.png',
  'INTERNATIONAL': 'logos-marcas/international.png',
  'NISSAN':        'logos-marcas/nissan.png',
  'ZOOMLION':      'logos-marcas/zoomlion.png',
  'KOMATSU':       'logos-marcas/komatsu.png',
  'JCB':           'logos-marcas/jcb.png',
  'NEW HOLLAND':   'logos-marcas/new_holland.png',
  'CAT':           'logos-marcas/cat.png',
  'CATERPILLAR':   'logos-marcas/cat.png',
  'CASE':          'logos-marcas/case.png',
  'BOMAG':         'logos-marcas/bomag.png',
  'EUROPARD':      'logos-marcas/europard.png',
  'FIORI':         'logos-marcas/fiori.png',
  'MANITOU':       'logos-marcas/manitou.png',
  'DIECI':         'logos-marcas/dieci.png',
};
function logoMarca(marca) {
  return LOGOS_MARCA[(marca || '').toUpperCase().trim()] || null;
}

function iconoEquipo(tipo) {
  const t = (tipo || '').toLowerCase();
  // Iconos de línea simples (mismo lenguaje visual que el menú principal):
  // trazo blanco, sin relleno, para usar dentro de una placa con degradado.
  const svgs = {
    camioneta: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M16,6H10.5V10H1V15H3A3,3 0 0,0 6,18A3,3 0 0,0 9,15H15A3,3 0 0,0 18,18A3,3 0 0,0 21,15H23V12C23,10.89 22.11,10 21,10H19L16,6M12,7.5H15.5L17.46,10H12V7.5M6,13.5A1.5,1.5 0 0,1 7.5,15A1.5,1.5 0 0,1 6,16.5A1.5,1.5 0 0,1 4.5,15A1.5,1.5 0 0,1 6,13.5M18,13.5A1.5,1.5 0 0,1 19.5,15A1.5,1.5 0 0,1 18,16.5A1.5,1.5 0 0,1 16.5,15A1.5,1.5 0 0,1 18,13.5Z" fill="white"/></svg>`,
    camion: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M18,18.5A1.5,1.5 0 0,1 16.5,17A1.5,1.5 0 0,1 18,15.5A1.5,1.5 0 0,1 19.5,17A1.5,1.5 0 0,1 18,18.5M19.5,9.5L21.46,12H17V9.5M6,18.5A1.5,1.5 0 0,1 4.5,17A1.5,1.5 0 0,1 6,15.5A1.5,1.5 0 0,1 7.5,17A1.5,1.5 0 0,1 6,18.5M20,8H17V4H3C1.89,4 1,4.89 1,6V17H3A3,3 0 0,0 6,20A3,3 0 0,0 9,17H15A3,3 0 0,0 18,20A3,3 0 0,0 21,17H23V12L20,8Z" fill="white"/></svg>`,
    furgon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3,7C1.89,7 1,7.89 1,9V17H3A3,3 0 0,0 6,20A3,3 0 0,0 9,17H15A3,3 0 0,0 18,20A3,3 0 0,0 21,17H23V13C23,11.89 22.11,11 21,11L18,7H3M15,8.5H17.5L19.46,11H15V8.5M6,15.5A1.5,1.5 0 0,1 7.5,17A1.5,1.5 0 0,1 6,18.5A1.5,1.5 0 0,1 4.5,17A1.5,1.5 0 0,1 6,15.5M18,15.5A1.5,1.5 0 0,1 19.5,17A1.5,1.5 0 0,1 18,18.5A1.5,1.5 0 0,1 16.5,17A1.5,1.5 0 0,1 18,15.5Z" fill="white"/></svg>`,
    retroexcavadora: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><path d="M2 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M11 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M13 19l-9 0"/><path d="M4 15l9 0"/><path d="M8 12v-5h2a3 3 0 0 1 3 3v5"/><path d="M5 15v-2a1 1 0 0 1 1 -1h7"/><path d="M21.12 9.88l-3.12 -4.88l-5 5"/><path d="M21.12 9.88a3 3 0 0 1 -2.12 5.12a3 3 0 0 1 -2.12 -.88l4.24 -4.24"/></svg>`,
    excavadora: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M18.5 18.5C19.04 18.5 19.5 18.96 19.5 19.5S19.04 20.5 18.5 20.5H6.5C5.96 20.5 5.5 20.04 5.5 19.5S5.96 18.5 6.5 18.5H18.5M18.5 17H6.5C5.13 17 4 18.13 4 19.5S5.13 22 6.5 22H18.5C19.88 22 21 20.88 21 19.5S19.88 17 18.5 17M21 11H18V7H13L10 11V16H22L21 11M11.54 11L13.5 8.5H16V11H11.54M9.76 3.41L4.76 2L2 11.83C1.66 13.11 2.41 14.44 3.7 14.8L4.86 15.12L8.15 12.29L4.27 11.21L6.15 4.46L8.94 5.24C9.5 5.53 10.71 6.34 11.47 7.37L12.5 6H12.94C11.68 4.41 9.85 3.46 9.76 3.41Z" fill="white"/></svg>`,
    minicargador: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><circle cx="7" cy="17" r="2.3"/><circle cx="13" cy="17" r="2.3"/><path d="M4.5 14.5v-4.5h9v4.5"/><path d="M13.5 10.5l5 1v5.5l-3 1.2"/><path d="M18.5 15h2.5l1 -3.3"/></svg>`,
    manipulador: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><circle cx="6" cy="17.5" r="2.2"/><circle cx="11.3" cy="17.5" r="2.2"/><path d="M3.3 15v-4.5h9v4.5"/><path d="M9.3 11 20.5 3.3"/><path d="M20.5 3.3v2.7"/><path d="M18 4.6l2.5 1.4"/></svg>`,
    grua: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M20,6V5A1,1 0 0,0 19,4H9V3H6V4H5V6H6V15H5V13H3V15H2V17H3V21H5V17H10V21H12V19.92L12,17H13V15H12V13H10V15H9V6H17V10.62C16.53,10.79 16.19,11.23 16.19,11.76C16.19,12.2 16.43,12.6 16.8,12.82V14H17.42C17.76,14 18.03,14.28 18.03,14.62C18.03,14.96 17.76,15.24 17.42,15.24C17.2,15.24 17,15.12 16.89,14.93C16.71,14.64 16.34,14.54 16.05,14.71C15.75,14.87 15.65,15.25 15.82,15.55C16.15,16.11 16.76,16.47 17.42,16.47C18.43,16.47 19.26,15.64 19.26,14.62C19.26,13.84 18.76,13.14 18.03,12.88V12.82C18.41,12.6 18.65,12.2 18.65,11.76C18.65,11.3 18.38,10.91 18,10.7V6H20M8,13.66L7,14.66V13.24L8,12.24V13.66M8,10.71L7,11.71V10.29L8,9.29V10.71M7,8.71V7.29L8,6.29V7.71L7,8.71Z" fill="white"/></svg>`,
    rodillo: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="M6 14v-5a1 1 0 0 1 1 -1h10a1 1 0 0 1 1 1v5"/></svg>`,
    mixer: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><circle cx="5.3" cy="18" r="1.9"/><circle cx="18.5" cy="18" r="2.1"/><circle cx="22.5" cy="18" r="2.1"/><path d="M3 16v-4.7h6v4.7"/><path d="M9 12.7h2.7"/><path d="M9.7 15.8 21.5 12l3 1.3v4.7"/><path d="M8.7 16h16.3"/><path d="M11 11.7l9 3.6"/></svg>`,
    tractor: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M5,4V11.26C3.2,11.9 2,13.6 2,15.5C2,18 4,20 6.5,20C8.79,20 10.71,18.28 10.97,16H15.17C15.06,16.32 15,16.66 15,17A3,3 0 0,0 18,20A3,3 0 0,0 21,17C21,16.66 20.94,16.32 20.82,16H22V13C22,11.89 21.11,11 20,11H15.04L13.65,4H5M7,6H12L13,11V14H10.74C10.16,12.38 8.71,11.23 7,11.03V6M6.5,13.25A2.25,2.25 0 0,1 8.75,15.5A2.25,2.25 0 0,1 6.5,17.75A2.25,2.25 0 0,1 4.25,15.5A2.25,2.25 0 0,1 6.5,13.25M18,15.5A1.5,1.5 0 0,1 19.5,17A1.5,1.5 0 0,1 18,18.5A1.5,1.5 0 0,1 16.5,17A1.5,1.5 0 0,1 18,15.5Z" fill="white"/></svg>`,
    generador: `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="equipo-svg"><rect x="2" y="7" width="18" height="10" rx="1.5"/><path d="M5 10.5h6M5 12.7h6M5 14.9h6"/><rect x="14" y="9.5" width="4" height="5" rx="0.5"/><path d="M2 19h18M5 7V5M17 7V5"/></svg>`,
    default: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><rect x="4" y="4" width="16" height="13" rx="2" stroke="white" stroke-width="1.7"/><path d="M9 21h6M12 17v4" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>`,
  };
  if (t.includes('camioneta'))   return svgs.camioneta;
  if (t.includes('camion') || t.includes('camión')) return svgs.camion;
  if (t.includes('furgon') || t.includes('furgón')) return svgs.furgon;
  if (t.includes('retroexcavadora')) return svgs.retroexcavadora;
  if (t.includes('excavadora'))  return svgs.excavadora;
  if (t.includes('minicargador')) return svgs.minicargador;
  if (t.includes('manipulador')) return svgs.manipulador;
  if (t.includes('grua') || t.includes('grúa')) return svgs.grua;
  if (t.includes('rodillo'))     return svgs.rodillo;
  if (t.includes('mixer'))       return svgs.mixer;
  if (t.includes('tractor'))     return svgs.tractor;
  if (t.includes('generador'))   return svgs.generador;
  return svgs.default;
}

// Convierte serial Excel (ej: 46185) o string dd/mm/yyyy → string "dd/mm/yyyy"
// Si ya es un string de fecha válido, lo devuelve tal cual.
function parsearFecha(valor) {
  if (!valor && valor !== 0) return '';
  const s = valor.toString().trim();
  if (!s || s === '-' || s.toLowerCase() === 'falta' || s.toLowerCase() === 'sin dato') return s;
  // ¿Es un número puro? → Serial de Excel
  if (/^\d{4,6}$/.test(s)) {
    const serial = parseInt(s, 10);
    // Excel epoch: 1 = 1 ene 1900, con el bug del año bisiesto 1900 (por eso -1)
    const msDesde1900 = (serial - 1) * 86400000;
    const fecha = new Date(Date.UTC(1900, 0, 1) + msDesde1900);
    // Corrección del bug de Excel (considera 1900 bisiesto)
    if (serial >= 60) fecha.setUTCDate(fecha.getUTCDate() - 1);
    const d = String(fecha.getUTCDate()).padStart(2, '0');
    const m = String(fecha.getUTCMonth() + 1).padStart(2, '0');
    const y = fecha.getUTCFullYear();
    return `${d}/${m}/${y}`;
  }
  // Ya es dd/mm/yyyy u otro formato texto → devolver tal cual
  return s;
}

function diasRestantes(fechaStr) {
  if (!fechaStr) return null;
  const s = parsearFecha(fechaStr.toString().trim());
  if (!s || s === '-' || s.toLowerCase() === 'falta' || s.toLowerCase() === 'sin dato') return null;
  const parts = s.split('/');
  if (parts.length === 3) {
    const d = new Date(+parts[2], +parts[1] - 1, +parts[0]);
    if (isNaN(d)) return null;
    return Math.round((d - today) / 86400000);
  }
  return null;
}

function docBadge(dias) {
  if (dias === null) return '<span class="badge gray">Sin dato</span>';
  if (dias < 0)  return `<span class="badge red badge-pulso">Vencido ${Math.abs(dias)}d</span>`;
  if (dias < 30) return `<span class="badge amber">Vence en ${dias}d</span>`;
  if (dias < 60) return `<span class="badge blue">Vence en ${dias}d</span>`;
  return `<span class="badge green">Vigente ${dias}d</span>`;
}

// Convierte un número guardado en el Sheet (que puede venir con distintos
// formatos: "300", "1.200" con punto de miles, "1.200,5" formato chileno,
// o "100.5" con punto DECIMAL) a un number de JS, sin asumir a ciegas que
// todo punto es separador de miles.
//
// Antes, todo el código sacaba los puntos siempre ("100.5" → "1005"), lo
// que multiplicaba por 10 o 100 cualquier horómetro con decimales — muy
// común en equipos que se miden en horas — y disparaba alertas de
// mantención atrasada sin motivo real.
function _parseNumeroSheet(v) {
  let s = (v || '').toString().trim();
  if (!s) return NaN;
  if (s.includes(',')) {
    // Formato chileno con miles y decimales: "1.234,56" → sacar puntos
    // (miles), coma a punto (decimal)
    s = s.replace(/\./g, '').replace(',', '.');
  } else {
    // Sin coma: si hay un único punto y le siguen 1 o 2 dígitos, es punto
    // DECIMAL (ej: "100.5") y se deja intacto. Si tiene 3 dígitos después
    // (ej: "1.200") o hay más de un punto, es separador de miles y se saca.
    const partes = s.split('.');
    if (partes.length > 1) {
      const ultimaParte = partes[partes.length - 1];
      const pareceDecimal = partes.length === 2 && ultimaParte.length <= 2;
      if (!pareceDecimal) s = s.replace(/\./g, '');
    }
  }
  return parseFloat(s);
}

// Número escrito por una persona (acepta coma o punto: "10,5" / "10.5") →
// número real para guardar en la hoja ('' si está vacío o no es número).
// Se guarda como NÚMERO (no como texto) para que no dependa del idioma de
// la planilla.
function _numeroParaHoja(v) {
  const n = _parseNumeroSheet(v);
  return isNaN(n) ? '' : n;
}
// Para mostrar un número en un campo de texto con coma decimal (10,5).
function _numeroParaInput(v) {
  const n = _parseNumeroSheet(v);
  return isNaN(n) ? '' : String(n).replace('.', ',');
}

function formatNum(v) {
  const n = _parseNumeroSheet(v);
  if (isNaN(n)) return v || '—';
  return n.toLocaleString('es-CL');
}

function field(label, value) {
  return `<div class="field-row"><span class="fl">${label}</span><span class="fv">${value || '—'}</span></div>`;
}

function toast(msg, type = 'ok') {
  const t = document.getElementById('toast');
  if (type === 'loading') {
    t.innerHTML = `<span class="toast-spinner"></span>${msg}`;
  } else {
    t.textContent = msg;
  }
  t.className = `toast ${type}`;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  // Los toasts de "en progreso" no se auto-ocultan a los 6s — quedan hasta
  // que el propio código llame a toast() de nuevo (éxito o error), porque
  // algunas acciones (migrar fichas, generar documentos) tardan más que eso.
  if (type !== 'loading') {
    // Los mensajes de error (y los largos) se quedan más tiempo para poder leerlos completos; tocar el aviso lo cierra
    const ms = type === 'error' ? Math.min(20000, 8000 + String(msg).length * 60) : 6000;
    t._timer = setTimeout(() => t.classList.add('hidden'), ms);
    t.onclick = () => t.classList.add('hidden');
  }
}

function splash(pct, hint) {
  const fill = document.getElementById('splash-progress');
  // Al primer progreso real (>0%), apagar el pulso de espera
  if (pct > 0) fill.classList.remove('splash-waiting');
  fill.style.width = pct + '%';
  if (hint) document.getElementById('splash-hint').textContent = hint;
}

function hideSplash() {
  const el = document.getElementById('splash');
  el.style.opacity = '0';
  el.style.transition = 'opacity 0.4s';
  setTimeout(() => {
    el.classList.add('hidden');
    el.style.opacity = '';
    // Mostrar pantalla de módulos en vez de ir directo al main, con una
    // pequeña animación de aparición en vez de saltar de golpe
    const home = document.getElementById('modulos-home');
    home.classList.remove('hidden');
    home.classList.add('app-enter');
    setTimeout(() => home.classList.remove('app-enter'), 500);
    // Limpiar cualquier tema de color de módulo que haya quedado aplicado —
    // la home siempre debe verse con su propio degradado, nunca heredar el
    // color de Inventario/Containers/Movimientos/Andamios.
    document.body.classList.remove('tema-inv', 'tema-cont', 'tema-mov', 'tema-and');
    chequearAlertaKilometraje();
  }, 400);
}

// La actualización de datos es manual a propósito — con el botón "↻
// Actualizar datos" que ya tiene cada módulo (arriba de cada lista, mobile
// y desktop). Antes había además una revisión automática de fondo cada 90s
// + al volver a la app, pero se sacó: competía por recursos con lo que la
// persona estuviera haciendo en ese momento (ej. subir un documento) y
// hacía sentir todo más lento.

// ── Debounce genérico para buscadores ──────────────────────────
// Evita que cada buscador re-dibuje toda la lista en CADA tecla; espera un
// pequeño instante de pausa antes de ejecutar. 'key' identifica cada buscador
// para que no se pisen los timers entre módulos distintos.
const _debTimers = {};
function _deb(key, fn, wait = 180) {
  clearTimeout(_debTimers[key]);
  _debTimers[key] = setTimeout(fn, wait);
}

// ── Google Sheets API ─────────────────────────────────────────
// Traduce errores crudos de la API de Google Sheets/Drive (JSON feo, en inglés)
// a un mensaje claro y accionable en español. Se usa en fetchSheet/writeSheet/
// appendSheet para que cualquier error de permisos, cuota, etc. se vea legible
// en los toasts en vez de un bloque de JSON en rojo.
function _friendlyGoogleApiError(status, rawBody) {
  let googleMsg = '';
  try { googleMsg = ((JSON.parse(rawBody) || {}).error || {}).message || ''; } catch (e) {}
  if (status === 403) {
    return 'Sin permiso para editar la planilla. Pide que te compartan el Google Sheet como "Editor" (el rol dentro de la app no basta, Google también tiene que darte acceso).';
  }
  if (status === 401) {
    return 'Tu sesión de Google expiró. Cierra y vuelve a abrir la app para iniciar sesión de nuevo.';
  }
  if (status === 404) {
    return 'No se encontró la hoja o el archivo en Google (¿se movió, se renombró o se borró?).';
  }
  if (status === 429) {
    return 'Demasiadas solicitudes a la vez a Google Sheets. Espera un momento y vuelve a intentar.';
  }
  return `Error ${status} de Google${googleMsg ? ': ' + googleMsg : ''}`;
}

// ── Indicador de carga global ─────────────────────────────────
// Se prende solo cada vez que hay una petición en curso a Sheets, Drive o
// Docs (sin importar qué función la dispare) y se apaga cuando ya no queda
// ninguna pendiente — así cualquier acción que tarde un poco muestra que la
// app sigue trabajando, sin tener que agregar esto a mano en cada función.
let _busyCount = 0;
function _busyShow() {
  _busyCount++;
  const bar = document.getElementById('global-loading-bar');
  if (bar) bar.classList.add('active');
}
function _busyHide() {
  _busyCount = Math.max(0, _busyCount - 1);
  if (_busyCount === 0) {
    const bar = document.getElementById('global-loading-bar');
    if (bar) bar.classList.remove('active');
  }
}
// Envuelve cualquier promesa: prende el indicador mientras esté pendiente,
// lo apaga al terminar (haya salido bien o mal).
async function _conIndicadorCarga(promesa) {
  _busyShow();
  try {
    return await promesa;
  } finally {
    _busyHide();
  }
}

// Reintenta automáticamente cuando Google responde 429 ("demasiadas
// solicitudes"), esperando cada vez un poco más antes de reintentar
// (0.8s, luego 1.8s, luego 3.5s). La mayoría de estos errores son
// pasajeros — varias peticiones que salieron casi juntas — así que con
// un par de reintentos casi siempre se resuelve solo, sin que la persona
// tenga que volver a apretar Guardar a mano.
async function _fetchConReintento(url, options, intentos = 3) {
  const esperas = [800, 1800, 3500];
  let ultimoRes;
  for (let i = 0; i < intentos; i++) {
    const res = await fetch(url, options);
    if (res.status !== 429) return res;
    ultimoRes = res;
    if (i < intentos - 1) await new Promise(r => setTimeout(r, esperas[i] || 3500));
  }
  return ultimoRes;
}

// Llama a una acción del Apps Script — usado por writeSheet()/appendSheet()
// (todos los módulos) y por _andEscrituraRemota() (Andamios). Antes cada
// módulo escribía DIRECTO a la API de Sheets con el token de Google de
// quien estuviera usando la app — lo cual exige que esa persona tenga
// permiso de Editor sobre la planilla completa, aunque en la app solo
// vea/edite un módulo. Pasando todo por acá, el Apps Script escribe con
// SUS PROPIOS permisos (los del dueño que lo implementó) y valida el rol
// de quien llama contra la hoja USUARIOS — así nadie necesita que le
// compartan el Sheet como Editor para poder guardar nada.
//
// Se manda por POST (no GET) para no toparse con el límite de largo de
// URL en escrituras grandes (ej. guardar varios movimientos a la vez), y
// con Content-Type text/plain a propósito — con "application/json" el
// navegador dispara un preflight CORS (OPTIONS) que Apps Script no
// contesta bien, y la llamada fallaría siempre.
async function _appsScriptCall(accion, params) {
  await ensureToken();
  return _conIndicadorCarga((async () => {
    // Reintenta automáticamente ante fallas PASAJERAS de la comunicación
    // con el Apps Script (Google a veces redirige la respuesta a una URL
    // interna suya — script.googleusercontent.com/macros/echo — y esa
    // redirección falla de forma intermitente con 404, sin que tenga que
    // ver con la conexión de quien usa la app ni con el dato que se
    // manda). Reintenta: sin conexión, HTTP no-ok, respuesta que no se
    // pudo leer como JSON, o una respuesta que no tiene ni "success" ni
    // "error" (síntoma de que en el medio se perdió el POST real y cayó
    // en el doGet() de "estoy vivo" en vez de procesar la acción pedida).
    // Un error de NEGOCIO de verdad (ej. "sin permiso", "dato inválido")
    // SIEMPRE viene con success:false + un error explicado — eso no se
    // reintenta, porque va a fallar exactamente igual las veces que sea.
    const intentos = 3;
    const esperas = [700, 1600, 3000];
    let ultimoError;
    for (let i = 0; i < intentos; i++) {
      let res;
      try {
        res = await fetch(APPS_SCRIPT_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ accion, accessToken, ...params }),
        });
      } catch (e) {
        ultimoError = new Error('No se pudo contactar el servidor. Revisa tu conexión.');
        if (i < intentos - 1) { await new Promise(r => setTimeout(r, esperas[i])); continue; }
        throw ultimoError;
      }
      if (!res.ok) {
        ultimoError = new Error(`Error del servidor (${res.status})`);
        if (i < intentos - 1) { await new Promise(r => setTimeout(r, esperas[i])); continue; }
        throw ultimoError;
      }
      let data;
      try {
        data = await res.json();
      } catch (e) {
        ultimoError = new Error('Respuesta inválida del servidor.');
        if (i < intentos - 1) { await new Promise(r => setTimeout(r, esperas[i])); continue; }
        throw ultimoError;
      }
      if (data.success === undefined && data.error === undefined) {
        // No es la forma de respuesta que espera la app — probablemente el
        // POST se perdió en el camino (ver comentario arriba).
        ultimoError = new Error('El servidor no procesó la acción pedida.');
        if (i < intentos - 1) { await new Promise(r => setTimeout(r, esperas[i])); continue; }
        throw ultimoError;
      }
      if (!data.success) {
        // "Sesión de Google inválida o expirada" es el único error de
        // negocio que SÍ vale la pena reintentar: puede pasar aunque
        // ensureToken() haya dicho que el token era válido (venció justo
        // en el medio, por ejemplo) — se fuerza una renovación y se
        // reintenta una vez con el token nuevo antes de rendirse.
        const esSesionInvalida = /sesión de google inválida/i.test(data.error || '');
        if (esSesionInvalida && i < intentos - 1) {
          try {
            await ensureToken(true);
            continue; // reintenta con el accessToken ya actualizado
          } catch (e) { /* si la renovación forzada falla, se cae al error original abajo */ }
        }
        throw new Error(data.error || 'No se pudo guardar');
      }
      return data;
    }
    throw ultimoError;
  })());
}

async function fetchSheet(range) {
  await ensureToken();
  const url = `${SHEETS_BASE}/${CONFIG.SHEET_ID}/values/${encodeURIComponent(range)}`;
  return _conIndicadorCarga((async () => {
    let res = await _fetchConReintento(url, { headers: authHeader() });
    if (res.status === 401) {
      // El token parecía válido localmente (isTokenValid()) pero Google
      // lo rechazó igual — se fuerza una renovación YA (sin esperar al
      // chequeo cada 30s) y se reintenta una sola vez con el token nuevo
      // antes de darse por vencido y mostrar "sesión expirada". Esto es
      // lo que antes hacía que la sesión se sintiera "expirada" de la
      // nada aunque la persona hubiera iniciado sesión hacía poco.
      try {
        await ensureToken(true);
        res = await _fetchConReintento(url, { headers: authHeader() });
      } catch (e) { /* si la renovación forzada también falla, se sigue con la respuesta 401 original */ }
    }
    if (!res.ok) throw new Error(_friendlyGoogleApiError(res.status, await res.text()));
    return (await res.json()).values || [];
  })());
}

// Antes escribía DIRECTO a la API de Sheets con el token del usuario (por
// eso hacía falta compartirle la planilla como Editor a cada persona,
// para CUALQUIER módulo). Ahora pasa por el Apps Script — ver
// _appsScriptCall más arriba.
async function writeSheet(range, values) {
  return _appsScriptCall('sheet_write', { range, values: JSON.stringify(values) });
}

// Id único por cada llamada a appendSheet (no por cada intento — la MISMA
// petición se reenvía con el mismo reqId si _appsScriptCall reintenta por
// una falla pasajera). El servidor lo usa para reconocer "esto ya lo hice
// antes" y no agregar la fila dos veces — ver el comentario en
// manejarEscrituraGenerica() del Apps Script para el porqué.
function _nuevoReqId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}

async function appendSheet(range, values) {
  return _appsScriptCall('sheet_append', { range, values: JSON.stringify(values), reqId: _nuevoReqId() });
}

// ── Google Drive — a través del Apps Script ──────────────────
// Mismo mecanismo que _appsScriptCall (arriba) pero para operaciones de
// Drive (buscar/subir/mover/borrar archivos y carpetas): reemplaza usar
// el token de Google de quien esté usando la app por las llamadas
// directas a la API de Drive — así nadie necesita acceso directo a la
// carpeta de fotos para poder subir/ver una, solo su rol correspondiente
// en la hoja USUARIOS (mismo criterio que ya se usa para las hojas de
// cálculo). "modulo" identifica para qué módulo es la operación.
async function _driveCall(accion, modulo, params) {
  return _appsScriptCall(accion, { modulo, ...params });
}

// Busca (o crea si no existe) una carpeta. Antes hacía el multipart a
// mano contra la API de Drive — ahora pasa por el Apps Script.
// Escapa comillas simples para poder meter cualquier texto (nombre de
// equipo, N° de identificación, etc.) adentro de una búsqueda de Drive
// sin que una comilla suelta (ej. un apóstrofe en la descripción) rompa
// la sintaxis de la consulta — Drive entiende \' como comilla literal.
function _qEsc(s) {
  return (s == null ? '' : String(s)).replace(/'/g, "\\'");
}

// ── Comprimir imagen ANTES de subirla ─────────────────────────
// Una foto de celular pesa 7-12 MB normalmente — convertida a base64 para
// mandarla (que infla el tamaño otro 33% más) y pasando por el Apps
// Script, ESE es el motivo real por el que "elegir una foto" se sentía
// lento, no la app en sí. Achicar a un tamaño de pantalla razonable
// (1600px de lado más largo — de sobra para verla nítida en cualquier
// celular/tablet, no hace falta resolución de impresión) corta el peso
// real a una fracción chica, sin que se note la diferencia de calidad en
// la práctica. Se usa en TODOS los lugares de la app que suben fotos —
// un solo lugar para optimizar en vez de repetir la lógica en cada uno.
function _comprimirImagen(file, maxDim = 1600, calidad = 0.75) {
  return new Promise((resolve, reject) => {
    // Si no es una imagen (poco común hoy, pero por las dudas), se sube
    // tal cual — no hay nada que un canvas pueda comprimir ahí.
    if (!file.type || !file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => resolve({
        b64: reader.result.split(',')[1], mimeType: file.type || 'application/octet-stream',
        name: file.name, previewUrl: reader.result, size: file.size,
      });
      reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
      reader.readAsDataURL(file);
      return;
    }

    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) { height = Math.round(height * maxDim / width); width = maxDim; }
        else { width = Math.round(width * maxDim / height); height = maxDim; }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error('No se pudo comprimir la imagen')); return; }
        const reader = new FileReader();
        reader.onload = () => resolve({
          b64: reader.result.split(',')[1], mimeType: 'image/jpeg',
          name: file.name.replace(/\.[^.]+$/, '') + '.jpg',
          previewUrl: reader.result, size: blob.size,
        });
        reader.onerror = () => reject(new Error('No se pudo leer la imagen comprimida'));
        reader.readAsDataURL(blob);
      }, 'image/jpeg', calidad);
    };
    img.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('No se pudo abrir la imagen')); };
    img.src = objUrl;
  });
}

// Caché en memoria de carpetas ya encontradas/creadas — evita repetir la
// misma búsqueda una y otra vez (ej. la carpeta "HERRAMIENTAS" dentro de
// Inventario se pide de nuevo en CADA foto que se sube de esa categoría;
// sin caché, eso es una ida y vuelta al servidor de más por cada una,
// para encontrar siempre lo mismo). Dura mientras esté abierta la
// pestaña — no hace falta que sobreviva a un refresh, las carpetas no
// cambian de ID durante una sesión de uso normal.
const _cacheCarpetas = {};
async function findOrCreateFolder(modulo, name, parentId) {
  const key = `${modulo}|${parentId}|${name}`;
  if (_cacheCarpetas[key]) return _cacheCarpetas[key];
  const data = await _driveCall('drive_find_or_create_folder', modulo, { name, parentId });
  _cacheCarpetas[key] = data.id;
  return data.id;
}

// Sube un archivo (ya en base64) a una carpeta. Devuelve el mismo objeto
// {id,name,thumbnailLink,webContentLink,webViewLink,createdTime} que
// antes se leía de la respuesta directa de la API de Drive, para no
// tener que tocar cómo cada módulo usa esos datos después de subir.
async function driveUpload(modulo, folderId, fileName, mimeType, fileDataBase64, replaceExisting) {
  const data = await _driveCall('drive_upload', modulo, {
    folderId, fileName, mimeType, fileData: fileDataBase64,
    replaceExisting: replaceExisting ? 'true' : 'false',
  });
  return data.file;
}

// Busca archivos con la MISMA sintaxis de "q" que ya se usaba con la API
// de Drive directo (ej. "'ID' in parents and title contains 'algo'") —
// no hace falta traducir las búsquedas que ya estaban armadas.
async function driveSearch(modulo, q, opciones) {
  opciones = opciones || {};
  const data = await _driveCall('drive_search', modulo, {
    q, orderBy: opciones.orderBy || '', pageSize: opciones.pageSize || '',
  });
  return { files: data.files || [] };
}

async function driveTrash(modulo, fileId) {
  return _driveCall('drive_trash', modulo, { fileId });
}

async function driveMove(modulo, fileId, addParentId, removeParentId) {
  return _driveCall('drive_move', modulo, { fileId, addParentId: addParentId || '', removeParentId: removeParentId || '' });
}

async function driveRename(modulo, fileId, newName) {
  return _driveCall('drive_rename', modulo, { fileId, newName });
}

async function driveGetParents(modulo, fileId) {
  const data = await _driveCall('drive_get_parents', modulo, { fileId });
  return data.parents || [];
}

// Devuelve el ID de [PATENTE]/ — la crea si no existe
async function getFolderForPatente(patente) {
  if (driveFolders[patente]) return driveFolders[patente];
  const id = await findOrCreateFolder('flota', patente, CONFIG.DRIVE_ROOT_FOLDER);
  driveFolders[patente] = id;
  return id;
}

// Devuelve el ID de [PATENTE]/subfolder — la crea si no existe
// subfolder: 'Documentos' | 'Eventos'
async function getSubfolder(patente, subfolder) {
  const key = `${patente}/${subfolder}`;
  if (driveSubfolders[key]) return driveSubfolders[key];
  const parentId = await getFolderForPatente(patente);
  const id = await findOrCreateFolder('flota', subfolder, parentId);
  driveSubfolders[key] = id;
  return id;
}

// Sube un archivo a [PATENTE]/subfolder (default 'Eventos'). Antes armaba
// el multipart a mano y pegaba directo a la API de Drive con el token del
// usuario — ahora pasa por driveUpload() (Apps Script).
async function uploadFile(file, patente, prefixName, subfolder = 'Eventos') {
  console.log('[UPLOAD] uploadFile:', prefixName, patente, file?.name, file?.size, '→', subfolder);
  toast('Subiendo ' + prefixName + '...');

  let folderId;
  try {
    folderId = await getSubfolder(patente, subfolder);
  } catch(e) {
    console.warn('[UPLOAD] No se pudo crear subcarpeta, usando raíz:', e.message);
    folderId = CONFIG.DRIVE_ROOT_FOLDER;
  }

  toast('Comprimiendo foto...', 'loading');
  const comprimida = await _comprimirImagen(file);
  console.log('[UPLOAD] comprimida:', file.size, '→', comprimida.size, 'bytes');

  // La extensión tiene que coincidir con el formato real después de
  // comprimir (siempre queda en .jpg), no con la del archivo original
  // (podía ser .png, .heic, etc.) — si no, queda un archivo .png que en
  // realidad tiene bytes de JPEG adentro.
  const ext = comprimida.name.split('.').pop();
  const fileName = `${prefixName}_${patente}_${new Date().toLocaleDateString('es-CL').replace(/\//g,'-')}.${ext}`;

  console.log('[UPLOAD] subiendo:', fileName, 'a carpeta:', folderId);
  toast('Enviando a Drive...', 'loading');

  const result = await driveUpload('flota', folderId, fileName, comprimida.mimeType, comprimida.b64, false);
  console.log('[UPLOAD] éxito:', result);
  toast(prefixName + ' subido ✓');
  return { id: result.id, name: result.name };
}

// ── Tipos de eventos ──────────────────────────────────────────
const TIPOS_EVENTO = [
  { value: 'Mantención preventiva', icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 1 5.4-5.4L21 6l-3-3Z" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`, color: 'green'  },
  { value: 'Reparación',            icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M9 11 4 16l3 3 5-5" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M11 9l4-4 4 4-4 4Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/></svg>`, color: 'blue'   },
  { value: 'Falla',                 icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M12 3 3 19h18Z" stroke="white" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v3.5" stroke="white" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.3" r="0.9" fill="white"/></svg>`, color: 'amber'  },
  { value: 'Choque / Accidente',    icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M3 16h1M3 16V9a1 1 0 0 1 1-1h9v8M12 16h7" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 11h4l3 3v2" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 4l3 3-3 3M9 2l-1 4 4-1" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`, color: 'red'    },
  { value: 'Inspección',            icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="10" cy="10" r="6.5" stroke="white" stroke-width="1.7"/><path d="M15 15l6 6" stroke="white" stroke-width="1.7" stroke-linecap="round"/><path d="M7.5 10l1.8 1.8L13 8" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`, color: 'blue'   },
  { value: 'Cambio de documento',   icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><path d="M6 2h9l3 3v17H6Z" stroke="white" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h6M9 15h6M9 7h3" stroke="white" stroke-width="1.5" stroke-linecap="round"/></svg>`, color: 'gray'   },
  { value: 'Otro',                  icon: `<svg viewBox="0 0 24 24" fill="none" class="equipo-svg"><circle cx="12" cy="12" r="9" stroke="white" stroke-width="1.7"/><path d="M12 16v.01M12 13c0-2 2-2 2-4a2 2 0 1 0-4 0" stroke="white" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`, color: 'gray'   },
];

function tipoEventoMeta(tipo) {
  return TIPOS_EVENTO.find(t => t.value === tipo) || TIPOS_EVENTO[TIPOS_EVENTO.length - 1];
}

// allEventos: cargados desde hoja MANTENCIONES
// Columnas: A=FECHA_REGISTRO B=PATENTE C=EQUIPO D=HOROMETRO E=TIPO F=DESCRIPCION G=FECHA_EVENTO H=FOTO
let allEventos = [];

async function loadEventos() {
  try {
    const rows = await fetchSheet(`'${CONFIG.SHEET_MANTENCIONES}'!A2:H500`);
    allEventos = rows
      .filter(r => r[0] || r[1])
      .map((r, i) => ({
        rowIndex:      i + 2,
        fechaRegistro: parsearFecha(r[0] || ''),
        patente:       r[1] || '',
        equipo:        r[2] || '',
        horometro:     r[3] || '',
        tipo:          r[4] || 'Mantención preventiva',
        descripcion:   r[5] || '',
        fechaEvento:   parsearFecha(r[6] || r[0] || ''),
        foto:          r[7] || '',
      }))
      .sort((a, b) => {
        const parseDate = s => {
          if (!s) return 0;
          const p = s.split('/');
          if (p.length === 3) return new Date(+p[2], +p[1]-1, +p[0]).getTime();
          return new Date(s).getTime() || 0;
        };
        return parseDate(b.fechaEvento) - parseDate(a.fechaEvento);
      });
  } catch(e) {
    console.warn('No se pudieron cargar eventos:', e.message);
    allEventos = [];
  }
}

function renderEventos() {
  // Selector de equipos en el formulario
  const sel = document.getElementById('evento-equipo');
  if (sel) {
    sel.innerHTML = allEquipos.map(e =>
      `<option value="${e.patente}">${e.marca} ${e.modelo} (${e.patente})</option>`
    ).join('');
  }

  // Próximas mantenciones (desde MAQUINARIA)
  const conHoro = allEquipos
    .filter(e => e.horometro && e.proxMant)
    .map(e => {
      const actual = _parseNumeroSheet(e.horometro) || 0;
      const prox   = _parseNumeroSheet(e.proxMant) || 0;
      return { ...e, actual, prox, diff: prox - actual };
    })
    .filter(e => e.prox > 0)
    .sort((a,b) => a.diff - b.diff);

  document.getElementById('eventos-proximas').innerHTML = conHoro.slice(0,8).map(e => {
    const cls = e.diff < 0 ? 'red' : e.diff < 500 ? 'amber' : 'green';
    return `<div class="mant-card" onclick="openFicha('${e.patente}')">
      <div class="mant-icon mant-icon--flota">${iconoEquipo(e.equipo)}</div>
      <div class="mant-body">
        <div class="mant-title">${e.marca} ${e.modelo}</div>
        <div class="mant-meta">${e.equipo} · Actual: ${formatNum(e.actual)} · Próxima: ${formatNum(e.prox)} · Cada: ${e.mantCada||'—'}</div>
      </div>
      <span class="badge ${cls}">${e.diff >= 0 ? formatNum(e.diff)+' restante' : 'ATRASADA'}</span>
    </div>`;
  }).join('') || '<div class="empty">Sin datos de horómetro disponibles</div>';

  // Historial cronológico general
  renderHistorialEventos('eventos-historial', allEventos);
}

// Busca y abre la(s) foto(s) adjuntas a un evento — el nombre exacto de
// cada archivo queda guardado en la columna FOTO de MANTENCIONES al
// momento de subirlas (ver saveEvento). Si es una sola foto la abre
// directo; si son varias, abre la carpeta de Eventos del vehículo para
// verlas todas juntas (evita tener que buscar y abrir una por una).
async function abrirFotoEvento(ev, patente, fotoNombres) {
  if (ev && ev.stopPropagation) ev.stopPropagation(); // no disparar el onclick de la tarjeta (abrir la ficha)
  const nombres = (fotoNombres || '').split('|').map(n => n.trim()).filter(Boolean);
  if (!nombres.length) return;
  toast('Buscando foto...', 'loading');
  try {
    await ensureToken();
    const folderId = await getSubfolder(patente, 'Eventos');
    if (nombres.length === 1) {
      const q = `title = '${_qEsc(nombres[0])}' and '${folderId}' in parents and trashed=false`;
      const data = await driveSearch('flota', q, { pageSize: 1 });
      if (data.files && data.files.length > 0) {
        window.open(`https://drive.google.com/file/d/${data.files[0].id}/view`, '_blank');
        toast('Foto abierta ✓');
      } else {
        toast('No se encontró la foto (¿se movió o se borró en Drive?)', 'error');
      }
    } else {
      window.open(`https://drive.google.com/drive/folders/${folderId}`, '_blank');
      toast(`${nombres.length} fotos — se abrió la carpeta completa`);
    }
  } catch(e) {
    toast('Error: ' + e.message, 'error');
  }
}

function renderHistorialEventos(containerId, eventos, limit = 50) {
  const list = eventos.slice(0, limit);
  document.getElementById(containerId).innerHTML = list.map(ev => {
    const meta   = tipoEventoMeta(ev.tipo);
    const equipo = allEquipos.find(e => e.patente === ev.patente);
    const nombre = equipo ? `${equipo.marca} ${equipo.modelo}` : ev.equipo || ev.patente;
    return `<div class="evento-card" onclick="${equipo ? `openFicha('${ev.patente}')` : ''}">
      <div class="evento-tipo-icon ${meta.color}">${meta.icon}</div>
      <div class="mant-body">
        <div class="mant-title">${ev.tipo}</div>
        <div class="mant-meta">${ev.fechaEvento} · ${nombre} · ${ev.patente}${ev.horometro ? ' · '+formatNum(ev.horometro)+' h/km' : ''}</div>
        ${ev.descripcion ? `<div class="evento-desc">${ev.descripcion}</div>` : ''}
        ${ev.foto ? `<button class="evento-ver-foto-btn" onclick="abrirFotoEvento(event, '${ev.patente}', '${ev.foto.replace(/'/g, "\\'")}')"><svg viewBox="0 0 24 24" fill="none" width="13" height="13"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" stroke="currentColor" stroke-width="1.7"/></svg> Ver foto</button>` : ''}
      </div>
      <span class="badge ${meta.color}" style="white-space:nowrap">${ev.patente}</span>
    </div>`;
  }).join('') || emptyState('Sin eventos registrados','Aún no hay mantenciones ni reparaciones',`<path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`);
}

function renderHistorialEquipo(patente) {
  const eventos = allEventos.filter(ev => ev.patente === patente);
  if (eventos.length === 0) return emptyState('Sin eventos','Aún no hay mantenciones ni reparaciones',`<path d="M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`);
  return eventos.slice(0, 20).map(ev => {
    const meta = tipoEventoMeta(ev.tipo);
    return `<div class="evento-card-mini">
      <div class="evento-tipo-icon ${meta.color}">${meta.icon}</div>
      <div class="mant-body">
        <div class="mant-title">${ev.tipo}</div>
        <div class="mant-meta">${ev.fechaEvento}${ev.horometro ? ' · '+formatNum(ev.horometro)+' h/km' : ''}</div>
        ${ev.descripcion ? `<div class="evento-desc">${ev.descripcion}</div>` : ''}
        ${ev.foto ? `<button class="evento-ver-foto-btn" onclick="abrirFotoEvento(event, '${patente}', '${ev.foto.replace(/'/g, "\\'")}')"><svg viewBox="0 0 24 24" fill="none" width="13" height="13"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" stroke="currentColor" stroke-width="1.7"/></svg> Ver foto</button>` : ''}
      </div>
    </div>`;
  }).join('');
}

// ══ Ficha Técnica (Google Docs) — actualización automática ═══════════════
// Actualiza el Doc de "Ficha Técnica" de un vehículo con 3 cosas, y SOLO
// esas 3 (decisión explícita, no tocar lo demás del Doc):
//   1) Vigencia de SOAP / Permiso de circulación / Revisión técnica
//   2) La foto de referencia (la misma que se ve en la app)
//   3) Mantenciones nuevas en "Historial de eventos mayores"
// Requiere el scope de Docs API (agregado en config.js) — si un usuario ya
// había iniciado sesión antes de agregar ese scope, hay que pedirle que
// cierre sesión y vuelva a entrar para que Google le pida el permiso nuevo.
// ⚠️ No probado contra la API real (no hay forma de probarlo fuera de la
// app) — probar primero con UN vehículo antes de confiar en esto para todos.

async function docsApiFetch(method, path, body) {
  return _conIndicadorCarga((async () => {
    const res = await fetch(`https://docs.googleapis.com/v1/documents/${path}`, {
      method,
      headers: {
        'Authorization': 'Bearer ' + accessToken,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Docs API ${res.status}: ${errText.slice(0, 300)}`);
    }
    return res.json();
  })());
}

function _extraerDocId(url) {
  const m = (url || '').match(/\/document\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

// Recorre el documento entero (incluyendo el interior de las tablas) y arma
// una lista plana de fragmentos de texto con su rango [start,end) real —
// evita tener que caminar el árbol del documento de nuevo cada vez que hay
// que ubicar una etiqueta o un valor.
function _docFlatten(doc) {
  const frags = [];
  function walkContent(content) {
    (content || []).forEach(item => {
      if (item.paragraph) {
        (item.paragraph.elements || []).forEach(el => {
          if (el.textRun) frags.push({ start: el.startIndex, end: el.endIndex, text: el.textRun.content });
        });
      }
      if (item.table) {
        item.table.tableRows.forEach(row => row.tableCells.forEach(cell => walkContent(cell.content)));
      }
    });
  }
  walkContent(doc.body.content);
  return frags;
}

function _docCeldaTexto(cell) {
  // Cada párrafo de la celda se separa con un salto de línea explícito —
  // si no, dos párrafos distintos (ej. "ACEITE: X" y "COMBUSTIBLE: Y") se
  // pegaban sin ningún espacio entre medio.
  return (cell.content || [])
    .map(p => {
      const t = (p.paragraph?.elements || []).map(el => el.textRun?.content || '').join('');
      return t.endsWith('\n') ? t : t + '\n';
    })
    .join('');
}

// Ubica la primera tabla cuya fila de encabezado contiene `textoEncabezado`
function _docBuscarTabla(doc, textoEncabezado) {
  let found = null;
  function walk(content) {
    (content || []).forEach(item => {
      if (item.table && !found) {
        const textoPrimeraFila = (item.table.tableRows[0]?.tableCells || [])
          .map(_docCeldaTexto).join('');
        if (textoPrimeraFila.toUpperCase().includes(textoEncabezado)) found = item;
      }
      if (item.table) {
        item.table.tableRows.forEach(row => row.tableCells.forEach(cell => walk(cell.content)));
      }
    });
  }
  walk(doc.body.content);
  return found;
}

// Ubica la celda de tabla que ya tiene más fotos insertadas (la casilla de
// fotos junto al encabezado) — mucho más confiable que buscar por texto de
// patente, porque la patente también aparece en la fila "PATENTE" de la
// tabla de datos y esa se encontraba primero por error.
// Devuelve el rango [start,end) del texto visible dentro de una celda de
// tabla, sin incluir el salto de línea final obligatorio del último
// párrafo (Docs API no deja borrar ese carácter).
function _docCellRangoTexto(cell) {
  const frags = [];
  (cell.content || []).forEach(p => {
    (p.paragraph?.elements || []).forEach(el => {
      if (el.textRun) frags.push({ start: el.startIndex, end: el.endIndex, text: el.textRun.content });
    });
  });
  if (!frags.length) return null;
  const first = frags[0];
  const last = frags[frags.length - 1];
  const finAjustado = last.text.endsWith('\n') ? last.end - 1 : last.end;
  if (finAjustado <= first.start) return null; // celda ya vacía, nada que borrar
  return { startIndex: first.start, endIndex: finAjustado };
}

// Busca, dentro de una celda, el ÚLTIMO fragmento de texto no vacío (se usa
// para las cajas de "Fallas detectadas", donde la etiqueta y el valor
// comparten la misma celda — la etiqueta es el primer fragmento, el valor
// el último).
function _docUltimoFragmentoCelda(cell) {
  const frags = [];
  (cell.content || []).forEach(p => {
    (p.paragraph?.elements || []).forEach(el => {
      if (el.textRun && el.textRun.content.replace(/[\n\t]/g, '').trim()) {
        frags.push({ start: el.startIndex, end: el.endIndex, text: el.textRun.content });
      }
    });
  });
  if (!frags.length) return null;
  const last = frags[frags.length - 1];
  const finAjustado = last.text.endsWith('\n') ? last.end - 1 : last.end;
  if (finAjustado <= last.start) return null;
  return { startIndex: last.start, endIndex: finAjustado };
}

// Reemplaza el contenido de una celda (rango completo) por un texto nuevo.
// Devuelve los 2 requests (borrar + insertar) listos para meter en un
// batchUpdate — el llamador decide el orden si hay varios en el mismo lote.
function _reqReemplazarRango(rango, textoNuevo) {
  if (!rango) return [];
  return [
    { deleteContentRange: { range: rango } },
    { insertText: { location: { index: rango.startIndex }, text: textoNuevo } },
  ];
}

// Núcleo: actualiza el Doc de UN vehículo (sin toasts). Lo usan el botón de
// cada vehículo y el de "actualizar todas".
async function _actualizarFichaCore(e) {
  // Formato nuevo (.docx): se regenera todo el Doc con los datos actuales de la app
  await fichaVehiculoRegenerar(e);
}

async function actualizarFichaTecnica(patente) {
  const e = allEquipos.find(x => x.patente === patente);
  if (!e || !e.linkFicha) { toast('Este vehículo no tiene ficha técnica vinculada', 'error'); return; }
  if (!_extraerDocId(e.linkFicha)) { toast('No se pudo leer el link de la ficha técnica', 'error'); return; }

  toast('Actualizando ficha técnica...', 'loading');
  try {
    if (!allEventos.length) await loadEventos(); // por si no se visitó Mantenciones en esta sesión
    await _actualizarFichaCore(e);
    toast('✓ Ficha técnica actualizada');
  } catch (err) {
    console.error('[FICHA TECNICA]', err);
    if (err.message.includes('403')) {
      toast('Sin permiso para editar Docs — cierra sesión y vuelve a entrar para autorizarlo', 'error');
    } else {
      toast('No se pudo actualizar la ficha técnica: ' + err.message, 'error');
    }
  }
}

// Actualiza las fichas técnicas de TODOS los vehículos que tengan una vinculada,
// de a una (no en paralelo, para no saturar la API de Docs). Si una falla sigue
// con las demás y al final avisa cuáles fallaron. Solo admin.
let _fichasMasivaCorriendo = false;
async function actualizarTodasLasFichas() {
  if (_fichasMasivaCorriendo) return;
  if (userRole !== 'admin') { toast('Solo el administrador puede hacer esto', 'error'); return; }
  const lista = allEquipos.filter(e => e.linkFicha && _extraerDocId(e.linkFicha));
  if (!lista.length) { toast('No hay vehículos con ficha técnica vinculada', 'error'); return; }
  if (!confirm(`Se van a actualizar ${lista.length} fichas técnicas (documentación, ubicación, fallas, foto, link de carpeta e historial). Tarda unos minutos: no cierres la app mientras corre. ¿Seguir?`)) return;

  _fichasMasivaCorriendo = true;
  const btns = [...document.querySelectorAll('.btn-fichas-todas')];
  const textoOriginal = 'Actualizar todas las fichas técnicas';
  const setBtns = (txt, dis) => btns.forEach(b => { b.disabled = dis; b.textContent = txt; });
  const fallas = [];
  let hechas = 0;
  try {
    if (!allEventos.length) await loadEventos();
    for (const e of lista) {
      setBtns(`Actualizando ${hechas + 1} de ${lista.length}… (${e.patente})`, true);
      try {
        await _actualizarFichaCore(e);
        hechas++;
      } catch (err) {
        console.error('[FICHAS TODAS]', e.patente, err);
        fallas.push({ patente: e.patente, error: err.message });
        if (err.message.includes('403')) break; // sin permiso de Docs: no tiene sentido seguir
      }
      await new Promise(r => setTimeout(r, 1200));
    }
  } finally {
    _fichasMasivaCorriendo = false;
    setBtns(textoOriginal, false);
  }
  if (!fallas.length) {
    toast(`✓ ${hechas} fichas técnicas actualizadas`);
  } else if (fallas.some(f => /403/.test(f.error))) {
    toast('Sin permiso para editar Docs — cierra sesión y vuelve a entrar para autorizarlo', 'error');
  } else {
    toast(`${hechas} actualizadas. Fallaron ${fallas.length}: ${fallas.map(f => f.patente).join(', ')}`, 'error');
  }
}

// 1) Documentación: SOAP / Permiso / Revisión técnica — fecha + estado.
// Ubica la tabla de Documentación y reemplaza cada celda (col 2 = fecha,
// col 3 = estado) por posición dentro de la fila, buscando la fila por el
// texto de la etiqueta (col 1) — funciona tanto la primera vez (celda con
// el marcador {{FECHA_...}}) como en corridas siguientes (celda con la
// fecha real de la vez anterior), porque no depende de qué texto haya ahí.
async function _actualizarDocumentacionFicha(docId, e) {
  const doc = await docsApiFetch('GET', docId);
  const tabla = _docBuscarTabla(doc, 'FECHA DE VENCIMIENTO') || _docBuscarTabla(doc, 'DOCUMENTACIÓN');
  if (!tabla) return; // no se encontró la tabla, no se toca nada

  const campos = [
    { label: 'SEGURO OBLIGATORIO', fecha: e.soap },
    { label: 'PERMISO DE CIRCULACIÓN', fecha: e.permiso },
    { label: 'REVISIÓN TÉCNICA', fecha: e.revision },
  ];

  const requests = [];
  tabla.table.tableRows.forEach(row => {
    const celdas = row.tableCells;
    if (celdas.length < 3) return;
    const textoLabel = _docCeldaTexto(celdas[0]).toUpperCase();
    const campo = campos.find(c => textoLabel.includes(c.label));
    if (!campo) return;
    const dias = campo.fecha ? diasRestantes(campo.fecha) : null;
    const textoFecha  = campo.fecha ? parsearFecha(campo.fecha) : 'Sin dato';
    const textoEstado = dias === null ? 'Sin dato' : (dias < 0 ? 'VENCIDO' : 'VIGENTE');

    requests.push(..._reqReemplazarRango(_docCellRangoTexto(celdas[1]), textoFecha));
    requests.push(..._reqReemplazarRango(_docCellRangoTexto(celdas[2]), textoEstado));
  });

  if (!requests.length) return;
  // De mayor índice a menor: así cada delete/insert no corre el índice de
  // los requests que todavía faltan aplicar dentro del mismo batchUpdate.
  requests.sort((a, b) => {
    const ia = a.deleteContentRange ? a.deleteContentRange.range.startIndex : a.insertText.location.index;
    const ib = b.deleteContentRange ? b.deleteContentRange.range.startIndex : b.insertText.location.index;
    return ib - ia;
  });

  await docsApiFetch('POST', `${docId}:batchUpdate`, { requests });
}

// 2) Ubicación: fila "UBICACIÓN" de la tabla de Datos Generales.
async function _actualizarUbicacionFicha(docId, e) {
  const doc = await docsApiFetch('GET', docId);
  const tabla = _docBuscarTabla(doc, 'PATENTE') || _docBuscarTabla(doc, 'EQUIPO');
  if (!tabla) return;

  const fila = tabla.table.tableRows.find(row =>
    row.tableCells[0] && _docCeldaTexto(row.tableCells[0]).toUpperCase().includes('UBICACIÓN')
  );
  if (!fila || fila.tableCells.length < 2) return;

  const requests = _reqReemplazarRango(_docCellRangoTexto(fila.tableCells[1]), e.ubicacion || 'Sin dato');
  if (!requests.length) return;
  await docsApiFetch('POST', `${docId}:batchUpdate`, { requests });
}

// 3) Fallas detectadas: la etiqueta ("⚙ OPERATIVA" / "✎ ESTÉTICA") y el
// valor están en la MISMA celda (para que se vea como una sola cajita) —
// se reemplaza solo el último fragmento de texto de cada celda, que es el
// valor (el rótulo, al ser el primer fragmento, nunca se toca).
async function _actualizarFallasFicha(docId, e) {
  const doc = await docsApiFetch('GET', docId);
  const tabla = _docBuscarTabla(doc, 'OPERATIVA') || _docBuscarTabla(doc, 'ESTÉTICA');
  if (!tabla) return;

  const requests = [];
  tabla.table.tableRows.forEach(row => {
    row.tableCells.forEach(cell => {
      const texto = _docCeldaTexto(cell).toUpperCase();
      let valorNuevo = null;
      if (texto.includes('OPERATIVA')) valorNuevo = e.fallaOperativa || 'Sin fallas registradas';
      else if (texto.includes('ESTÉTICA') || texto.includes('ESTETICA')) valorNuevo = e.fallaEstetica || 'Sin fallas registradas';
      if (valorNuevo === null) return;
      requests.push(..._reqReemplazarRango(_docUltimoFragmentoCelda(cell), valorNuevo));
    });
  });

  if (!requests.length) return;
  requests.sort((a, b) => {
    const ia = a.deleteContentRange ? a.deleteContentRange.range.startIndex : a.insertText.location.index;
    const ib = b.deleteContentRange ? b.deleteContentRange.range.startIndex : b.insertText.location.index;
    return ib - ia;
  });
  await docsApiFetch('POST', `${docId}:batchUpdate`, { requests });
}

// 4) Foto de referencia: usa el propio título "FOTO DE REFERENCIA" como
// referencia (existe en la plantilla nueva y se crea sola la primera vez
// en los docs viejos) — no necesita ningún marcador de texto visible
// aparte. Busca si ya hay una imagen o el marcador {{FOTO_REFERENCIA}}
// justo después del título para reemplazarla; si no hay nada, inserta la
// foto ahí directamente.
async function _actualizarFotoFicha(docId, e) {
  let doc = await docsApiFetch('GET', docId);
  let frags = _docFlatten(doc);
  let idxTitulo = frags.findIndex(f => f.text.toUpperCase().includes('FOTO DE REFERENCIA'));

  if (idxTitulo === -1) {
    // Doc "viejo": la sección todavía no existe — se crea después de la
    // tabla de datos generales. Se resetea el formato del texto nuevo
    // (negrita/color de fondo) para que no herede el estilo de la celda
    // de la tabla justo antes, que se veía mal.
    const tablaDatos = _docBuscarTabla(doc, 'PATENTE') || _docBuscarTabla(doc, 'EQUIPO');
    if (!tablaDatos) return; // no se pudo ubicar dónde insertarla — se deja para revisar a mano
    const punto = tablaDatos.endIndex;
    const texto = '\nFOTO DE REFERENCIA\n';
    await docsApiFetch('POST', `${docId}:batchUpdate`, {
      requests: [
        { insertText: { location: { index: punto }, text: texto } },
        {
          updateTextStyle: {
            range: { startIndex: punto, endIndex: punto + texto.length },
            textStyle: { bold: true, backgroundColor: {}, foregroundColor: {} },
            fields: 'bold,backgroundColor,foregroundColor',
          },
        },
      ],
    });
    doc = await docsApiFetch('GET', docId);
    frags = _docFlatten(doc);
    idxTitulo = frags.findIndex(f => f.text.toUpperCase().includes('FOTO DE REFERENCIA'));
    if (idxTitulo === -1) return;
  }

  const finTitulo = frags[idxTitulo].end;

  // A partir de ahí: ¿ya hay una imagen puesta en una corrida anterior?
  // ¿o el marcador {{FOTO_REFERENCIA}} de la plantilla nueva sin usar?
  let imagenExistente = null;
  let placeholderExistente = null;
  (function buscar(content) {
    (content || []).forEach(item => {
      if (item.paragraph) {
        (item.paragraph.elements || []).forEach(el => {
          if (el.startIndex < finTitulo) return;
          if (el.inlineObjectElement && !imagenExistente) imagenExistente = el;
          if (el.textRun && el.textRun.content.includes('{{FOTO_REFERENCIA}}') && !placeholderExistente) {
            placeholderExistente = { startIndex: el.startIndex, endIndex: el.endIndex };
          }
        });
      }
      if (item.table) item.table.tableRows.forEach(row => row.tableCells.forEach(cell => buscar(cell.content)));
    });
  })(doc.body.content);

  const tamano = { width: { magnitude: 280, unit: 'PT' } };
  const requests = [];
  if (imagenExistente) {
    requests.push({ deleteContentRange: { range: { startIndex: imagenExistente.startIndex, endIndex: imagenExistente.endIndex } } });
    requests.push({ insertInlineImage: { location: { index: imagenExistente.startIndex }, uri: e.fotoRef, objectSize: tamano } });
  } else if (placeholderExistente) {
    requests.push({ deleteContentRange: { range: placeholderExistente } });
    requests.push({ insertInlineImage: { location: { index: placeholderExistente.startIndex }, uri: e.fotoRef, objectSize: tamano } });
  } else {
    requests.push({ insertText: { location: { index: finTitulo }, text: '\n' } });
    requests.push({ insertInlineImage: { location: { index: finTitulo + 1 }, uri: e.fotoRef, objectSize: tamano } });
  }

  await docsApiFetch('POST', `${docId}:batchUpdate`, { requests });
}

// 5) Link a la carpeta completa de fotos: reemplaza el texto del marcador
// {{LINK_CARPETA_FOTOS}} por una etiqueta fija ("Abrir carpeta de fotos")
// la primera vez, y SIEMPRE reaplica el link real (por si la carpeta
// cambiara) sobre ese texto — reutiliza la misma búsqueda que ya usa el
// botón "Abrir carpeta en Drive" que existe en la app.
async function _actualizarLinkCarpetaFicha(docId, e) {
  const ETIQUETA = 'Abrir carpeta de fotos';
  let folderUrl = null;
  try {
    const q = `mimeType='application/vnd.google-apps.folder' and title = '${_qEsc(e.patente)}' and '${CONFIG.DRIVE_ROOT_FOLDER}' in parents and trashed=false`;
    const data = await driveSearch('flota', q, { pageSize: 1 });
    if (data.files && data.files.length > 0) {
      folderUrl = `https://drive.google.com/drive/folders/${data.files[0].id}`;
    }
  } catch (err) {
    console.warn('[FICHA TECNICA] No se pudo resolver la carpeta de fotos:', err);
  }
  if (!folderUrl) return; // el vehículo todavía no tiene carpeta de fotos — no se toca nada

  let doc = await docsApiFetch('GET', docId);
  const tieneMarcador = _docFlatten(doc).some(f => f.text.includes('{{LINK_CARPETA_FOTOS}}'));
  if (tieneMarcador) {
    await docsApiFetch('POST', `${docId}:batchUpdate`, {
      requests: [{
        replaceAllText: {
          containsText: { text: '{{LINK_CARPETA_FOTOS}}', matchCase: true },
          replaceText: ETIQUETA,
        },
      }],
    });
    doc = await docsApiFetch('GET', docId);
  }

  const frag = _docFlatten(doc).find(f => f.text.includes(ETIQUETA));
  if (!frag) {
    // Doc "viejo": no tiene el marcador nuevo. Se agrega el link recién
    // ahora, justo después del encabezado "REGISTRO FOTOGRÁFICO" que ya
    // existe en los docs viejos — si tampoco existe esa sección, se deja
    // sin tocar (no se sabe dónde ponerlo).
    const encabezado = _docFlatten(doc).find(f => f.text.toUpperCase().includes('REGISTRO FOTOGRÁFICO'));
    if (!encabezado) return;
    const textoNuevo = `\n📁 ${ETIQUETA}`;
    await docsApiFetch('POST', `${docId}:batchUpdate`, {
      requests: [
        { insertText: { location: { index: encabezado.end }, text: textoNuevo } },
        {
          updateTextStyle: {
            range: { startIndex: encabezado.end, endIndex: encabezado.end + textoNuevo.length },
            textStyle: { bold: false, backgroundColor: {}, foregroundColor: {} },
            fields: 'bold,backgroundColor,foregroundColor',
          },
        },
      ],
    });
    doc = await docsApiFetch('GET', docId);
  }

  const fragFinal = _docFlatten(doc).find(f => f.text.includes(ETIQUETA));
  if (!fragFinal) return;

  await docsApiFetch('POST', `${docId}:batchUpdate`, {
    requests: [{
      updateTextStyle: {
        range: { startIndex: fragFinal.start, endIndex: fragFinal.start + ETIQUETA.length },
        textStyle: { link: { url: folderUrl } },
        fields: 'link',
      },
    }],
  });
}


// 6) Historial de eventos mayores: agrega solo las mantenciones que todavía
// no aparecen en el Doc (se identifican por fecha — si esa fecha ya
// aparece en algún lado del documento, se asume que esa fila ya existe).
// Cada fila nueva se inserta con su propio ida y vuelta a la API para no
// tener que calcular a mano cómo se corren los índices de TODO el
// documento con cada fila — más lento, pero mucho más seguro.
async function _actualizarHistorialFicha(docId, e) {
  const eventos = allEventos.filter(ev => ev.patente === e.patente);
  console.log(`[HISTORIAL] ${e.patente}: ${eventos.length} evento(s) en la app.`);
  if (!eventos.length) return;

  const doc = await docsApiFetch('GET', docId);
  const textoDoc = _docFlatten(doc).map(f => f.text).join('');
  const nuevos = eventos.filter(ev => ev.fechaEvento && !textoDoc.includes(ev.fechaEvento));
  console.log(`[HISTORIAL] ${nuevos.length} evento(s) todavía no están en el Doc.`);
  if (!nuevos.length) return;

  const tabla = _docTablaEntre(doc, 'HISTORIAL DE EVENTOS');
  if (!tabla) { console.warn('[HISTORIAL] No se encontró la tabla en el Doc.'); return; }
  console.log(`[HISTORIAL] Tabla encontrada con ${tabla.table.tableRows.length} fila(s).`);

  // Busca la fila placeholder "Sin eventos registrados todavía" en
  // CUALQUIER posición de la tabla (no solo justo debajo del encabezado —
  // de intentos anteriores pudo haber quedado más abajo) y la borra.
  const idxPlaceholder = tabla.table.tableRows.findIndex((row, i) =>
    i > 0 && row.tableCells.length < 5 && _docCeldaTexto(row.tableCells[0]).toUpperCase().includes('SIN EVENTOS')
  );
  if (idxPlaceholder !== -1) {
    console.log('[HISTORIAL] Borrando la fila "Sin eventos registrados todavía"...');
    await docsApiFetch('POST', `${docId}:batchUpdate`, {
      requests: [{
        deleteTableRow: {
          tableCellLocation: { tableStartLocation: { index: tabla.startIndex }, rowIndex: idxPlaceholder, columnIndex: 0 },
        },
      }],
    });
  }

  for (const ev of nuevos.slice(0, 10)) { // tope por corrida, por las dudas
    console.log(`[HISTORIAL] Insertando evento del ${ev.fechaEvento}...`);

    const docActual = await docsApiFetch('GET', docId);
    const tablaActual = _docTablaEntre(docActual, 'HISTORIAL DE EVENTOS');
    if (!tablaActual) { console.warn('[HISTORIAL] La tabla ya no está — se corta acá.'); break; }

    // SIEMPRE se inserta pegado al encabezado (fila 0), nunca a la última
    // fila — el encabezado tiene garantizado 5 columnas separadas bien
    // formadas; una fila de datos más abajo podría estar rota (fusionada)
    // por un intento anterior fallido, y clonar eso arrastraba el problema
    // a cada fila nueva. Como efecto secundario, los eventos quedan
    // ordenados del más nuevo al más viejo (el más reciente arriba).
    await docsApiFetch('POST', `${docId}:batchUpdate`, {
      requests: [{
        insertTableRow: {
          tableCellLocation: { tableStartLocation: { index: tablaActual.startIndex }, rowIndex: 0, columnIndex: 0 },
          insertBelow: true,
        },
      }],
    });

    const docConFila = await docsApiFetch('GET', docId);
    const tablaConFila = _docTablaEntre(docConFila, 'HISTORIAL DE EVENTOS');
    const filaNueva = tablaConFila?.table.tableRows[1]; // justo debajo del encabezado
    if (!filaNueva) { console.warn(`[HISTORIAL] No se encontró la fila recién creada para el evento del ${ev.fechaEvento} — se saltea.`); continue; }
    if (filaNueva.tableCells.length < 5) {
      console.warn(`[HISTORIAL] La fila nueva tiene ${filaNueva.tableCells.length} celda(s) en vez de 5 — se saltea el evento del ${ev.fechaEvento} para no romper el Doc.`);
      continue;
    }

    // La fila nueva hereda el fondo azul y letra blanca del encabezado (por
    // haberse insertado pegada a él) — se resetea a fondo blanco acá.
    try {
      await docsApiFetch('POST', `${docId}:batchUpdate`, {
        requests: [{
          updateTableCellStyle: {
            tableRange: {
              tableCellLocation: { tableStartLocation: { index: tablaConFila.startIndex }, rowIndex: 1, columnIndex: 0 },
              rowSpan: 1,
              columnSpan: 5,
            },
            tableCellStyle: { backgroundColor: { color: { rgbColor: { red: 1, green: 1, blue: 1 } } } },
            fields: 'backgroundColor',
          },
        }],
      });
    } catch (errFormato) {
      console.warn('[HISTORIAL] No se pudo resetear el color de fondo de la fila nueva:', errFormato.message);
    }

    const valores = [
      ev.fechaEvento || '-',
      ev.horometro ? formatNum(ev.horometro) : '-',
      ev.tipo || '-',
      ev.descripcion || '-',
      '-', // costo: no existe en la app hoy, queda para completar a mano
    ];

    // Una celda a la vez, con su propia lectura fresca del Doc justo antes
    // de escribir — más lento, pero elimina cualquier duda sobre si el
    // índice calculado sigue siendo válido después de la escritura anterior.
    let huboError = false;
    for (let i = 0; i < valores.length; i++) {
      const docCelda = await docsApiFetch('GET', docId);
      const tablaCelda = _docTablaEntre(docCelda, 'HISTORIAL DE EVENTOS');
      const filaCelda = tablaCelda?.table.tableRows[1];
      const celda = filaCelda?.tableCells[i];
      if (!celda) { console.warn(`[HISTORIAL] No se encontró la celda ${i} de la fila nueva — se saltea.`); continue; }
      const parrafo = celda.content && celda.content[0];
      const idx = parrafo ? parrafo.startIndex : celda.startIndex;
      try {
        await docsApiFetch('POST', `${docId}:batchUpdate`, {
          requests: [
            { insertText: { location: { index: idx }, text: valores[i] } },
            {
              updateTextStyle: {
                range: { startIndex: idx, endIndex: idx + valores[i].length },
                textStyle: { bold: false, foregroundColor: { color: { rgbColor: { red: 0.15, green: 0.19, blue: 0.26 } } } },
                fields: 'bold,foregroundColor',
              },
            },
          ],
        });
      } catch (errCelda) {
        console.warn(`[HISTORIAL] No se pudo escribir la celda ${i} del evento del ${ev.fechaEvento}:`, errCelda.message);
        huboError = true;
      }
    }

    console.log(huboError
      ? `[HISTORIAL] Evento del ${ev.fechaEvento} agregado con algún campo faltante — revisar a mano.`
      : `[HISTORIAL] ✓ Evento del ${ev.fechaEvento} agregado.`);
  }
}

// ══ Migración visual completa a la plantilla nueva ═══════════════════════
// Crea un Doc NUEVO (con el diseño aprobado por el usuario: banner azul,
// tablas con color, etc.) para un vehículo, copiando del Doc viejo solo los
// datos que no existen en la app (Código, N° de Serie, Marca/Modelo, Año,
// Encargado, y las filas de Especificaciones Técnicas — las que sean, no
// se asume una lista fija porque varían según el tipo de máquina). Después
// corre automáticamente actualizarFichaTecnica() sobre el Doc nuevo para
// completar todo lo demás (documentación, foto, fallas, link, historial).
//
// Se llama UN vehículo a la vez desde la consola del navegador:
//   migrarFichaTecnicaVisual('HGBL14')
// A propósito no tiene botón en la interfaz — es una operación de una sola
// vez por vehículo, no algo para tocar por accidente.
// ⚠️ No probado contra la API real.

// Busca la primera tabla que aparece DESPUÉS de un texto ancla y ANTES de
// otro texto límite (para ubicar la tabla de "Especificaciones técnicas" o
// "Historial de eventos mayores", que no tienen ningún texto propio en su
// primera fila que las identifique — el título está en un párrafo aparte,
// arriba de la tabla). Si no se pasa textoFin, busca hasta el final del doc.
function _docTablaEntre(doc, textoInicio, textoFin) {
  const frags = _docFlatten(doc);
  const idxInicio = frags.findIndex(f => f.text.toUpperCase().includes(textoInicio));
  if (idxInicio === -1) return null;
  const idxFin = textoFin ? frags.findIndex((f, i) => i > idxInicio && f.text.toUpperCase().includes(textoFin)) : -1;
  const desde = frags[idxInicio].end;
  const hasta = idxFin !== -1 ? frags[idxFin].start : Infinity;

  let found = null;
  function walk(content) {
    (content || []).forEach(item => {
      if (item.table && item.startIndex >= desde && item.startIndex < hasta && !found) found = item;
      if (item.table) item.table.tableRows.forEach(row => row.tableCells.forEach(cell => walk(cell.content)));
    });
  }
  walk(doc.body.content);
  return found;
}

// Convierte una tabla de 2 columnas en una lista [{label, value}, ...]
function _extraerFilasTabla(tabla) {
  if (!tabla) return [];
  return tabla.table.tableRows
    .map(row => ({
      label: row.tableCells[0] ? _docCeldaTexto(row.tableCells[0]).replace(/\n/g, '').trim() : '',
      value: row.tableCells[1] ? _docCeldaTexto(row.tableCells[1]).replace(/\n/g, '').trim() : '',
    }))
    .filter(r => r.label);
}

// Igual que _extraerFilasTabla, pero soporta filas con DOS pares
// etiqueta/valor (4 celdas: etiqueta1, valor1, etiqueta2, valor2) — la
// tabla de Especificaciones Técnicas del doc original viene así, no de
// 2 columnas simples.
function _extraerFilasTablaSpecs(tabla) {
  if (!tabla) return [];
  // La etiqueta siempre va en una sola línea; el valor puede tener varias
  // (ej. "ACEITE: ...", "COMBUSTIBLE: ...", "AIRE: ..." en líneas separadas
  // dentro de la misma celda) — esas líneas se conservan, no se pegan.
  const limpiarValor = (txt) => txt.split('\n').map(s => s.trim()).filter(Boolean).join('\n');
  const filas = [];
  tabla.table.tableRows.forEach(row => {
    const c = row.tableCells;
    if (c[0] && c[1]) {
      const label = _docCeldaTexto(c[0]).replace(/\n/g, ' ').trim();
      const value = limpiarValor(_docCeldaTexto(c[1]));
      if (label) filas.push({ label, value });
    }
    if (c[2] && c[3]) {
      const label = _docCeldaTexto(c[2]).replace(/\n/g, ' ').trim();
      const value = limpiarValor(_docCeldaTexto(c[3]));
      if (label) filas.push({ label, value });
    }
  });
  return filas;
}

// Convierte una tabla de 2 columnas en un objeto { ETIQUETA: valor }.
// Prueba varias anclas porque _docBuscarTabla solo mira el texto de la
// PRIMERA fila de la tabla — "EQUIPO" es la primera fila real de la tabla
// de datos generales, "PATENTE" es una fila más abajo.
function _extraerTablaComoObjeto(doc, ...anclas) {
  let tabla = null;
  for (const ancla of anclas) {
    tabla = _docBuscarTabla(doc, ancla);
    if (tabla) break;
  }
  if (!tabla) return {};
  const out = {};
  _extraerFilasTabla(tabla).forEach(r => { out[r.label.toUpperCase()] = r.value; });
  return out;
}

async function _obtenerCarpetaPadre(fileId) {
  try {
    const parents = await driveGetParents('flota', fileId);
    return parents[0] || null;
  } catch (e) { return null; }
}

// Sube contenido HTML a Drive dejando que Google lo convierta a Doc nativo
// (mismo mecanismo con el que se armó y aprobó la plantilla de ejemplo) —
// caso especial de subida (no es una foto), por eso tiene su propia
// acción de Apps Script en vez de reusar driveUpload().
async function _crearDocDesdeHtml(nombreArchivo, htmlContent, parentFolderId) {
  const data = await _driveCall('drive_create_google_doc', 'flota', {
    name: nombreArchivo, html: htmlContent, parentId: parentFolderId || '',
  });
  return data.file;
}

// Arma el HTML de la plantilla nueva con los datos fijos ya completados
// (los que no existen en la app) y marcadores {{ASÍ}} para lo que va a
// completar actualizarFichaTecnica() justo después de crear el Doc.
function _armarHtmlFichaTecnica(d) {
  const escapar = (s) => (s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const escaparMultilinea = (s) => escapar(s).replace(/\n+/g, '<br>');
  const filasSpecs = (d.specsRows && d.specsRows.length)
    ? d.specsRows.map(r => `<tr><td class="etiqueta">${escapar(r.label)}</td><td>${escaparMultilinea(r.value) || '&nbsp;'}</td></tr>`).join('')
    : `<tr><td class="etiqueta">&nbsp;</td><td>&nbsp;</td></tr>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  body { font-family: Calibri, Arial, sans-serif; color: #1f2d3a; font-size: 13px; line-height: 1.35; }
  p, div { margin: 0; padding: 0; }
  table { border-collapse: collapse; width: 100%; }
  table.cab td { border: 1px solid #1f3864; padding: 8px 10px; text-align: center; vertical-align: middle; }
  table.cab .emp { font-weight: bold; font-size: 13px; color: #1f3864; }
  table.cab .tit { background: #dde6f5; font-weight: bold; font-size: 13px; color: #1f3864; }
  table.cab .cod { font-size: 11px; text-align: left; }
  .t1 { text-align: center; font-size: 20px; font-weight: bold; margin-top: 16px; }
  .t2 { text-align: center; font-size: 14px; color: #44546a; margin-bottom: 8px; }
  .datos-tabla td { border: 1px solid #1f3864; padding: 5px 8px; font-size: 12.5px; }
  .datos-tabla .etiqueta { font-weight: bold; width: 30%; }
  .datos-tabla .valor { font-weight: normal; }
  .foto-caja { text-align: center; margin: 4px 0 6px 0; }
  .foto-caja .rotulo { font-size: 11px; color: #8697a8; font-style: italic; }
  .foto-marcador { color: #b8641a; font-style: italic; font-size: 13px; }
  .seccion { margin-top: 18px; margin-bottom: 6px; }
  .seccion .num { color: #2e75b6; font-weight: bold; font-size: 14px; }
  .seccion .txt { color: #2e75b6; font-weight: bold; font-size: 14px; }
  table.grilla th { background: #1f3864; color: #ffffff; font-size: 12px; text-align: center; padding: 6px 8px; border: 1px solid #1f3864; }
  table.grilla td { border: 1px solid #1f3864; padding: 5px 8px; font-size: 12.5px; }
  .marcador { color: #b8641a; font-style: italic; font-size: 12.5px; }
  .fallas-grid td { border: none; width: 50%; vertical-align: top; padding: 0; }
  .falla-caja { border: 1px solid #1f3864; padding: 8px 10px; font-size: 12.5px; }
  .falla-caja.operativa { margin-right: 6px; }
  .falla-caja.estetica { margin-left: 6px; }
  .falla-caja .rotulo { font-weight: bold; font-size: 11.5px; color: #1f3864; display: block; margin-bottom: 4px; }
  .link-caja { border: 1px solid #1f3864; padding: 8px 10px; font-size: 12.5px; }
  .link-caja a { color: #1f3864; font-weight: bold; text-decoration: underline; }
  .nota { font-size: 11px; color: #6b7c8f; margin-top: 5px; font-style: italic; }
  .firma { text-align: center; font-size: 11px; color: #44546a; margin-top: 18px; }
  </style></head><body>
  <table class="cab"><tr>
    <td class="emp" style="width:24%">CONSTRUCTORA LST</td>
    <td class="tit">HOJA DE VIDA DE MAQUINARIA — ${escapar(d.marcaModelo || d.equipo)}</td>
    <td class="cod" style="width:24%">Código: ${escapar(d.patente || d.codigo)}<br>Versión: 00<br>Fecha: ${new Date().toLocaleDateString('es-CL')}</td>
  </tr></table>
  <div class="t1">FICHA TÉCNICA DEL VEHÍCULO</div>
  <div class="t2">${escapar(d.equipo)} ${escapar(d.marcaModelo)}</div>
  <div class="foto-caja"><div class="rotulo">FOTO DE REFERENCIA</div><span class="foto-marcador">{{FOTO_REFERENCIA}}</span></div>
  <div class="seccion" style="margin-top:20px"><span class="num">00&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">IDENTIFICACIÓN — DATOS GENERALES</span></div>
  <table class="datos-tabla">
    <tr><td class="etiqueta">EQUIPO</td><td class="valor">${escapar(d.equipo)}</td></tr>
    <tr><td class="etiqueta">CÓDIGO</td><td class="valor">${escapar(d.codigo)}</td></tr>
    <tr><td class="etiqueta">MARCA / MODELO</td><td class="valor">${escapar(d.marcaModelo)}</td></tr>
    <tr><td class="etiqueta">N° DE SERIE</td><td class="valor">${escapar(d.nSerie)}</td></tr>
    <tr><td class="etiqueta">AÑO</td><td class="valor">${escapar(d.anio)}</td></tr>
    <tr><td class="etiqueta">PATENTE</td><td class="valor">${escapar(d.patente)}</td></tr>
    <tr><td class="etiqueta">UBICACIÓN</td><td class="valor"><span class="marcador">{{UBICACION}}</span></td></tr>
    <tr><td class="etiqueta">ENCARGADO</td><td class="valor">${escapar(d.encargado)}</td></tr>
  </table>
  <div style="height:16px">&nbsp;</div>
  <div class="seccion"><span class="num">01&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">ESPECIFICACIONES TÉCNICAS</span></div>
  <table class="datos-tabla">${filasSpecs}</table>
  <div class="seccion"><span class="num">02&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">DOCUMENTACIÓN</span></div>
  <table class="grilla">
    <tr><th>DOCUMENTO</th><th>FECHA DE VENCIMIENTO</th><th>ESTADO</th></tr>
    <tr><td>Revisión Técnica</td><td><span class="marcador">{{FECHA_REVISION}}</span></td><td><span class="marcador">{{ESTADO_REVISION}}</span></td></tr>
    <tr><td>Permiso de Circulación</td><td><span class="marcador">{{FECHA_PERMISO}}</span></td><td><span class="marcador">{{ESTADO_PERMISO}}</span></td></tr>
    <tr><td>Seguro Obligatorio</td><td><span class="marcador">{{FECHA_SOAP}}</span></td><td><span class="marcador">{{ESTADO_SOAP}}</span></td></tr>
  </table>
  <div class="seccion"><span class="num">03&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">FALLAS DETECTADAS</span></div>
  <table class="fallas-grid"><tr>
    <td><div class="falla-caja operativa"><span class="rotulo">⚙ OPERATIVA&nbsp;&nbsp;</span><span class="marcador">{{FALLA_OPERATIVA}}</span></div></td>
    <td><div class="falla-caja estetica"><span class="rotulo">✎ ESTÉTICA&nbsp;&nbsp;</span><span class="marcador">{{FALLA_ESTETICA}}</span></div></td>
  </tr></table>
  <div class="seccion"><span class="num">04&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">REGISTRO FOTOGRÁFICO</span></div>
  <div class="link-caja">📁 Carpeta completa de fotos: <a href="#">{{LINK_CARPETA_FOTOS}}</a></div>
  <div class="seccion"><span class="num">05&nbsp;&nbsp;·&nbsp;&nbsp;</span><span class="txt">HISTORIAL DE EVENTOS MAYORES</span></div>
  <table class="grilla">
    <tr><th>FECHA</th><th>HORÓMETRO/ODÓMETRO</th><th>TIPO DE EVENTO</th><th>DESCRIPCIÓN</th><th>COSTO</th></tr>
    <tr><td colspan="5" style="text-align:center;color:#93a5b6">Sin eventos registrados todavía</td></tr>
  </table>
  </body></html>`;
}

async function migrarFichaTecnicaVisual(patente) {
  const e = allEquipos.find(x => x.patente === patente);
  if (!e || !e.linkFicha) { console.error('Vehículo sin ficha vinculada'); return; }
  const oldDocId = _extraerDocId(e.linkFicha);
  if (!oldDocId) { console.error('Link de ficha inválido'); return; }

  console.log(`[MIGRAR] ${patente}: leyendo doc viejo...`);
  const oldDoc = await docsApiFetch('GET', oldDocId);

  const datosGenerales = _extraerTablaComoObjeto(oldDoc, 'EQUIPO', 'PATENTE');
  const tablaSpecs = _docTablaEntre(oldDoc, 'ESPECIFICACIONES TÉCNICAS', 'DOCUMENTACIÓN');
  const specsRows = _extraerFilasTablaSpecs(tablaSpecs);
  console.log('[MIGRAR] Datos generales encontrados:', datosGenerales);
  console.log('[MIGRAR] Filas de especificaciones técnicas encontradas:', specsRows);

  const html = _armarHtmlFichaTecnica({
    equipo: datosGenerales['EQUIPO'] || '',
    codigo: datosGenerales['CÓDIGO'] || '',
    marcaModelo: datosGenerales['MARCA / MODELO'] || datosGenerales['MARCA/MODELO'] || '',
    nSerie: datosGenerales['N° DE SERIE'] || datosGenerales['N°DE SERIE'] || '',
    anio: datosGenerales['AÑO'] || '',
    patente: e.patente,
    encargado: datosGenerales['ENCARGADO'] || '',
    specsRows,
  });

  console.log('[MIGRAR] Creando doc nuevo...');
  const parentId = await _obtenerCarpetaPadre(oldDocId);
  const nuevoArchivo = await _crearDocDesdeHtml(`Ficha Técnica — ${patente}`, html, parentId);
  const nuevoDocUrl = `https://docs.google.com/document/d/${nuevoArchivo.id}/edit`;
  console.log('[MIGRAR] Doc nuevo creado:', nuevoDocUrl);

  // Actualizar linkFicha en la hoja MAQUINARIA (columna T)
  const rowsMaq = await fetchSheet(`'${CONFIG.SHEET_MAQUINARIA}'!E2:E200`); // col E = patente
  const rowIdx = (rowsMaq || []).findIndex(r => (r[0] || '').trim().toUpperCase() === patente.toUpperCase());
  if (rowIdx === -1) {
    console.error('[MIGRAR] No se encontró la fila del vehículo en MAQUINARIA — actualizá linkFicha a mano:', nuevoDocUrl);
  } else {
    const filaReal = rowIdx + 2;
    await writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!T${filaReal}`, [[nuevoDocUrl]]);
    e.linkFicha = nuevoDocUrl;
    console.log('[MIGRAR] linkFicha actualizado en la hoja, fila', filaReal);
  }

  console.log('[MIGRAR] Completando datos dinámicos con actualizarFichaTecnica()...');
  await actualizarFichaTecnica(patente);
  console.log(`[MIGRAR] ✓ ${patente} migrado. Revisa el doc nuevo: ${nuevoDocUrl}`);
}

// Migra TODOS los vehículos que tengan ficha técnica vinculada, uno por
// uno (nunca en paralelo, para no saturar la API de Docs). Si uno falla,
// sigue con el resto — no corta la corrida por un vehículo con problemas.
// Al final deja un resumen en la consola con cuáles salieron bien y
// cuáles no (para revisar esos a mano o reintentar).
//   migrarTodasLasFichasTecnicas()
async function migrarTodasLasFichasTecnicas() {
  if (!allEventos.length) {
    console.log('[MIGRAR TODAS] Cargando mantenciones (allEventos estaba vacío)...');
    await loadEventos();
    console.log(`[MIGRAR TODAS] ${allEventos.length} evento(s) de mantención cargados.`);
  }

  const pendientes = allEquipos.filter(e => e.linkFicha);
  console.log(`[MIGRAR TODAS] ${pendientes.length} vehículo(s) con ficha vinculada. Arrancando...`);

  const ok = [];
  const conError = [];

  for (const e of pendientes) {
    console.log(`\n[MIGRAR TODAS] ────── ${e.patente} ──────`);
    try {
      await migrarFichaTecnicaVisual(e.patente);
      ok.push(e.patente);
    } catch (err) {
      console.error(`[MIGRAR TODAS] ✗ ${e.patente} falló:`, err);
      conError.push({ patente: e.patente, error: err.message });
    }
    // Pausa breve entre vehículos para no pegarle a la API muy seguido
    await new Promise(r => setTimeout(r, 1500));
  }

  console.log('\n\n[MIGRAR TODAS] ══════ RESUMEN ══════');
  console.log(`✓ OK (${ok.length}):`, ok);
  console.log(`✗ Con error (${conError.length}):`, conError);
  if (conError.length) {
    console.log('Revisa esos a mano, o reintenta uno por uno con migrarFichaTecnicaVisual(\'PATENTE\')');
  }
}

// ── Panel evento ───────────────────────────────────────────────
// ── Mantención especial de 1000 horas (solo retroexcavadoras) ──────────
// Checklist fijo, tomado de la placa de mantención del fabricante — son
// siempre los mismos ítems, no cambian por vehículo.
const CHECKLIST_MANT_1000H = [
  'Sustituir el filtro hidráulico',
  'Sustituir el aceite en la instalación hidráulica y limpiar el depósito',
  'Sustituir el aceite de transmisión',
  'Sustituir el filtro de aceite de transmisión',
  'Limpiar la lanzadera del filtro de aceite de transmisión',
  'Limpiar la lanzadera de la válvula de descarga de la transmisión',
  'Sustituir el aceite del cubo de rueda (2WD) / eje delantero (4WD)',
  'Sustituir el aceite del eje trasero (colector)',
  'Controlar el ajuste de las válvulas del motor',
  'Controlar las condiciones generales de la máquina',
  'Controlar el nivel del fluido de batería',
];
const INTERVALO_MANT_1000H = 1000;

function _esRetroexcavadora(equipo) {
  return (equipo || '').toLowerCase().includes('retroexcavadora');
}

// allEventos ya viene ordenado por fecha descendente (ver loadEventos), así
// que el primer evento de este tipo que aparezca para la patente es el
// último registrado — no hace falta ordenar de nuevo acá.
//
// La próxima mantención siempre cae en un múltiplo redondo de 1000 (1000,
// 2000, 3000, 4000...), no en "horómetro del último + 1000" — así no se va
// corriendo a números sueltos si alguna vez la mantención se registró un
// poco antes o después del horómetro exacto. Ejemplo: una retro nueva que
// nunca tuvo esta mantención y ya lleva 3570 horas → le toca a las 4000,
// no a las 4570.
function _estadoMant1000h(eq) {
  if (!eq) return null;
  const ultimo = allEventos.find(ev => ev.patente === eq.patente && ev.tipo === 'Mantención 1000 horas');
  const actual = _parseNumeroSheet(eq.horometro) || 0;
  const referencia = ultimo ? (_parseNumeroSheet(ultimo.horometro) || 0) : actual;
  const proxima = (Math.floor(referencia / INTERVALO_MANT_1000H) + 1) * INTERVALO_MANT_1000H;
  const diff = proxima - actual;
  return { ultimo, proxima, actual, diff, nuncaHecha: !ultimo };
}

// ── Ajuste de valor real contra el GPS (hoja DATOS) ─────────────────────
// La empresa de GPS actualiza sola la columna F (HORÓMETRO/ODÓMETRO) de la
// hoja DATOS. La columna G (REAJUSTE) es la que de verdad mueve la aguja
// (TOTAL = F+G, y ese TOTAL alimenta la columna L de MAQUINARIA) — antes
// había que calcular G a mano con calculadora cada vez que se revisaba una
// máquina en persona. Este panel lo hace por ti: escribes el valor real
// que ves en la máquina, y calcula y guarda solo el reajuste que
// corresponde (valor real − lo último que dijo el GPS).
async function abrirAjusteGPS(patente) {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede hacer esto', 'error');
    return;
  }
  toast('Buscando datos del GPS...', 'loading');
  try {
    await ensureToken();
    const rows = await fetchSheet(`'${CONFIG.SHEET_DATOS}'!A2:L200`);
    // Columnas (0-index): A=0 N° · B=1 EQUIPO · C=2 MARCA · D=3 MODELO ·
    // E=4 PATENTE · F=5 HORÓMETRO/ODÓMETRO · G=6 REAJUSTE · H=7 TOTAL ·
    // I=8 ÚLTIMA ACTUALIZACIÓN · J=9 TIPO · K=10 VALOR REAL · L=11 REAJUSTE
    const idx = (rows || []).findIndex(r => (r[4] || '').toString().trim().toUpperCase() === patente.toUpperCase());
    if (idx === -1) {
      toast('Este vehículo no está en la hoja DATOS', 'error');
      return;
    }
    const row = idx + 2; // A2 es la primera fila de datos
    const r = rows[idx];
    const gpsValor = _parseNumeroSheet(r[5]) || 0;
    const tipo = r[9] || '';
    const ultimaAct = r[8] || '';
    const nombre = [r[1], r[2], r[3]].filter(Boolean).join(' ');

    document.getElementById('ajuste-gps-row').value = row;
    document.getElementById('ajuste-gps-f').value = gpsValor;
    document.getElementById('ajuste-gps-vehiculo').textContent = `${nombre} — ${patente}`;
    document.getElementById('ajuste-gps-gps').textContent =
      `GPS (${tipo || 'último dato'}): ${gpsValor.toLocaleString('es-CL')}` + (ultimaAct ? ` · actualizado ${ultimaAct}` : '');
    document.getElementById('ajuste-gps-valor').value = '';
    document.getElementById('ajuste-gps-preview').textContent = '—';

    openPanel('panel-ajuste-gps');
  } catch(e) {
    toast('Error: ' + e.message, 'error');
  }
}

function _recalcularAjusteGPS() {
  const f = _parseNumeroSheet(document.getElementById('ajuste-gps-f').value) || 0;
  const valorInput = document.getElementById('ajuste-gps-valor').value;
  const preview = document.getElementById('ajuste-gps-preview');
  if (valorInput === '') { preview.textContent = '—'; preview.style.color = 'var(--ink)'; return; }
  const valor = _parseNumeroSheet(valorInput) || 0;
  const reajuste = valor - f;
  preview.textContent = (reajuste > 0 ? '+' : '') + reajuste.toLocaleString('es-CL');
  preview.style.color = reajuste === 0 ? 'var(--ink)' : (reajuste > 0 ? '#15803d' : '#b91c1c');
}

async function guardarAjusteGPS() {
  const row = document.getElementById('ajuste-gps-row').value;
  const f = _parseNumeroSheet(document.getElementById('ajuste-gps-f').value) || 0;
  const valorInput = document.getElementById('ajuste-gps-valor').value;
  if (valorInput === '') { toast('Escribe el valor real que ves en la máquina', 'error'); return; }
  const valor = _parseNumeroSheet(valorInput) || 0;
  const reajuste = valor - f;

  const btn = document.querySelector('#panel-ajuste-gps .pnl-action');
  if (btn) btnEstado(btn, 'cargando');
  try {
    // K = valor real (queda como registro, coincide con la fórmula de L),
    // G = el reajuste de verdad, que es el que mueve TOTAL (columna H) y
    // de ahí MAQUINARIA (columna L).
    await Promise.all([
      writeSheet(`'${CONFIG.SHEET_DATOS}'!K${row}`, [[valor]]),
      writeSheet(`'${CONFIG.SHEET_DATOS}'!G${row}`, [[reajuste]]),
    ]);
    toast('✓ Reajuste guardado');
    if (btn) btnEstado(btn, 'ok');
    _origClosePanel('panel-ajuste-gps');
    const idx = _panelStack.lastIndexOf('panel-ajuste-gps');
    if (idx !== -1) _panelStack.splice(idx, 1);
  } catch(e) {
    toast('Error: ' + e.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
  }
}

// Aviso bien visible de para qué equipo va a quedar el evento — se llama
// al abrir el panel Y cada vez que se cambia el <select>, para que sea
// imposible guardar sin haber visto claramente cuál es el equipo elegido
// (esto se agregó después de que un evento quedara mal cargado en el
// equipo equivocado — el primero de la lista — sin que nadie se diera
// cuenta hasta después).
function _eventoActualizarBannerEquipo() {
  const sel = document.getElementById('evento-equipo');
  const banner = document.getElementById('evento-equipo-banner');
  if (!sel || !banner) return;
  const patente = sel.value;
  if (!patente) { banner.style.display = 'none'; banner.innerHTML = ''; return; }
  const eq = allEquipos.find(e => e.patente === patente);
  const nombre = eq ? `${eq.marca} ${eq.modelo}` : patente;
  banner.style.display = 'block';
  banner.innerHTML = `⚠️ Este evento va a quedar registrado para <strong>${nombre} (${patente})</strong>. Revisa que sea el equipo correcto antes de guardar.`;
}

function openEventoPanel(patente) {
  const sel = document.getElementById('evento-equipo');
  if (sel) {
    sel.innerHTML = '<option value="">— Seleccionar equipo —</option>' +
      allEquipos.map(e =>
        `<option value="${e.patente}">${e.marca} ${e.modelo} (${e.patente})</option>`
      ).join('');
    // Siempre se fija explícito (en vez de confiar en que el <select> ya
    // haya quedado en la placeholder por las puras) — así no puede pasar
    // que quede seleccionado por accidente el primer equipo de la lista
    // en vez de "— Seleccionar equipo —" cuando no se pasa un patente
    // (ej. desde el botón general "+ Registrar evento" de la pestaña
    // Eventos, que no viene atado a ningún vehículo en particular).
    let coincide = false;
    if (patente) {
      for (const opt of sel.options) {
        if (opt.value === patente) { coincide = true; break; }
      }
    }
    sel.value = coincide ? patente : '';
  }
  document.getElementById('evento-fecha').value     = new Date().toISOString().slice(0,10);
  document.getElementById('evento-horometro').value = '';
  document.getElementById('evento-proxima').value   = '';
  document.getElementById('evento-obs').value       = '';
  limpiarFotos();
  // Muestra de entrada para qué equipo va a quedar el evento — así se ve
  // de una si el equipo precargado es el correcto, sin tener que fijarse
  // en el <select> letra por letra. Ver _eventoActualizarBannerEquipo().
  _eventoActualizarBannerEquipo();

  // Calcular sola la "Próxima mantención" (horómetro actual + intervalo del
  // vehículo) en vez de que alguien tenga que sumarlo a mano — así no puede
  // volver a pasar que quede un número viejo/equivocado ahí, desincronizado
  // del intervalo real ("Cada"). Bloqueada, no se puede pisar a mano.
  //
  // Para "Mantención 1000 horas" el intervalo es SIEMPRE 1000 (fijo, viene
  // de la placa del fabricante), sin importar el "Cada" general cargado
  // para ese vehículo — son dos mantenciones distintas con dos reglas
  // distintas.
  const equipoSel = document.getElementById('evento-equipo');
  const horometroInput = document.getElementById('evento-horometro');
  const proximaInput = document.getElementById('evento-proxima');
  const tipoSel = document.getElementById('evento-tipo');
  const opt1000h = document.getElementById('opt-mant-1000h');

  const recalcularProxima = () => {
    const eq = allEquipos.find(x => x.patente === equipoSel.value);
    const actual = _parseNumeroSheet(horometroInput.value) || 0;
    const esMant1000h = tipoSel.value === 'Mantención 1000 horas';
    if (esMant1000h) {
      // Redondea al próximo múltiplo de 1000 (ver _estadoMant1000h) — no
      // es "horómetro + 1000" a secas, así la mantención siempre cae en
      // un número redondo (1000, 2000, 3000...) sin importar el horómetro
      // exacto en el que se termine registrando.
      proximaInput.value = actual > 0 ? String((Math.floor(actual / INTERVALO_MANT_1000H) + 1) * INTERVALO_MANT_1000H) : '';
      return;
    }
    const cada = _parseNumeroSheet(eq && eq.mantCada) || 0;
    if (cada > 0 && actual > 0) proximaInput.value = _numeroParaInput(actual + cada);
    else proximaInput.value = '';
  };

  const renderChecklist1000h = () => {
    const cont = document.getElementById('evento-checklist-1000h');
    if (!cont) return;
    cont.innerHTML = CHECKLIST_MANT_1000H.map((item, i) => `<label class="checklist-1000h-item"><input type="checkbox" class="chk-1000h" value="${i}" onchange="_sincronizarDescripcion1000h()"><span>${item}</span></label>`).join('');
    _sincronizarDescripcion1000h();
  };

  const actualizarDisponibilidad1000h = () => {
    const eq = allEquipos.find(x => x.patente === equipoSel.value);
    const esRetro = eq && _esRetroexcavadora(eq.equipo);
    if (opt1000h) opt1000h.style.display = esRetro ? '' : 'none';
    // Si estaba elegida "Mantención 1000 horas" y el equipo cambió a uno
    // que no es retroexcavadora, volver al tipo por defecto para no dejar
    // seleccionada una opción que ya no corresponde.
    if (!esRetro && tipoSel.value === 'Mantención 1000 horas') {
      tipoSel.value = 'Mantención preventiva';
    }
  };

  equipoSel.onchange = () => { actualizarDisponibilidad1000h(); recalcularProxima(); toggleProxima(); };
  horometroInput.oninput = recalcularProxima;

  // Mostrar/ocultar campo próxima y checklist según tipo
  function toggleProxima() {
    const esPreventiva = tipoSel.value === 'Mantención preventiva';
    const es1000h = tipoSel.value === 'Mantención 1000 horas';
    document.getElementById('evento-proxima-group').style.display = (esPreventiva || es1000h) ? 'block' : 'none';
    document.getElementById('evento-checklist-1000h-group').style.display = es1000h ? 'block' : 'none';
    if (es1000h) renderChecklist1000h();
    recalcularProxima();
  }
  tipoSel.onchange = toggleProxima;
  tipoSel.value = 'Mantención preventiva';
  actualizarDisponibilidad1000h();
  toggleProxima();
  openPanel('panel-evento');
}

// Arma la descripción del evento a partir de los ítems marcados del
// checklist de 1000 horas — así queda guardada como texto legible en el
// historial (igual que cualquier otro evento), sin perder la comodidad de
// tildar en vez de tipear.
function _sincronizarDescripcion1000h() {
  const marcados = Array.from(document.querySelectorAll('.chk-1000h:checked'))
    .map(chk => CHECKLIST_MANT_1000H[parseInt(chk.value, 10)]);
  document.getElementById('evento-obs').value = marcados.map(t => '- ' + t).join('\n');
}

// Alias para compatibilidad con botones existentes
function openMantPanel(patente) { openEventoPanel(patente); }

async function saveEvento() {
  const patente   = document.getElementById('evento-equipo').value;
  const horometro = _numeroParaHoja(document.getElementById('evento-horometro').value);
  const fecha     = document.getElementById('evento-fecha').value;
  const tipo      = document.getElementById('evento-tipo').value;
  const obs       = document.getElementById('evento-obs').value;
  const proxima   = _numeroParaHoja(document.getElementById('evento-proxima')?.value || '');

  if (!patente || !fecha) { toast('Completa los campos obligatorios', 'error'); return; }

  // Bloquear botón para evitar doble guardado
  const btn = document.querySelector('#panel-evento .pnl-action');
  if (btn) btnEstado(btn, 'cargando');
  // Bloquear también el selector de equipo mientras se guarda — sobre
  // todo mientras se suben fotos (puede tardar), para que sea imposible
  // que algo lo toque o lo cambie en el medio sin que se note.
  const selEquipo = document.getElementById('evento-equipo');
  if (selEquipo) selEquipo.disabled = true;

  try {
    const e = allEquipos.find(x => x.patente === patente);
    const nombreEquipo = e ? `${e.marca} ${e.modelo}` : patente;

    // Subir todas las fotos desde memoria (_eventoFotos) a [PATENTE]/Eventos/
    const fotosSubidas = [];
    if (_eventoFotos.length > 0) {
      await ensureToken();
      let folderId = CONFIG.DRIVE_ROOT_FOLDER;
      try { folderId = await getSubfolder(patente, 'Eventos'); } catch(fe) {
        console.warn('[EVENTO] No se pudo obtener subcarpeta Eventos:', fe.message);
      }

      const prefixBase = `EVT_${tipo.replace(/[\s\/]/g,'_')}`;
      const fechaStr = new Date().toLocaleDateString('es-CL').replace(/\//g,'-');

      for (let i = 0; i < _eventoFotos.length; i++) {
        const foto = _eventoFotos[i];
        if (btn) btn.textContent = `Subiendo foto ${i+1}/${_eventoFotos.length}...`;
        toast(`Subiendo foto ${i+1} de ${_eventoFotos.length}...`, 'loading');

        try {
          const ext      = foto.name.split('.').pop() || 'jpg';
          const suffix   = _eventoFotos.length > 1 ? `_${i+1}` : '';
          const fileName = `${prefixBase}${suffix}_${patente}_${fechaStr}.${ext}`;

          const result = await driveUpload('flota', folderId, fileName, foto.mimeType, foto.b64, false);
          fotosSubidas.push(result.name || fileName);
          console.log('[EVENTO] Foto subida OK:', result.name);
        } catch(fotoErr) {
          console.error('[EVENTO] Error subiendo foto', i+1, fotoErr);
          toast(`Error foto ${i+1}: ${fotoErr.message}`, 'error');
        }
      }
      if (fotosSubidas.length > 0) toast(`${fotosSubidas.length} foto(s) subida(s) a Drive ✓`);
    }

    const fotoNombre = fotosSubidas.join(' | ');

    // Verificación final, justo antes de escribir de verdad: si por algún
    // motivo el equipo seleccionado cambió mientras se esperaba (ej.
    // mientras se subían las fotos), frenar y avisar en vez de guardar en
    // silencio en el equipo equivocado. El <select> queda deshabilitado
    // arriba apenas se aprieta Guardar, así que en el uso normal esto
    // nunca debería dispararse — es una red de seguridad, no algo que
    // se espere que pase.
    const patenteAlGuardar = document.getElementById('evento-equipo').value;
    if (patenteAlGuardar !== patente) {
      throw new Error('El equipo seleccionado cambió mientras se subían las fotos. Por seguridad no se guardó nada — revisa el equipo y vuelve a intentar.');
    }

    // A=FECHA_REG B=PATENTE C=EQUIPO D=HOROMETRO E=TIPO F=DESC G=FECHA_EVT H=FOTO
    const fechaReg = "'" + new Date().toLocaleDateString('es-CL');
    const fechaFmt = "'" + fecha.split('-').reverse().join('/');
    await appendSheet(`'${CONFIG.SHEET_MANTENCIONES}'!A:H`, [[
      fechaReg, patente, nombreEquipo, horometro, tipo, obs, fechaFmt, fotoNombre
    ]]);

    // Solo Mantención preventiva: actualizar última mantención (N) y próxima (M)
    if (e && tipo === 'Mantención preventiva') {
      const writes = [];
      if (horometro) {
        writes.push(writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!N${e.rowIndex}`, [[horometro]]));
        e.ultMant = horometro;
      }
      if (proxima) {
        writes.push(writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!M${e.rowIndex}`, [[proxima]]));
        e.proxMant = proxima;
      }
      if (writes.length) await Promise.all(writes);
    }

    toast('Evento registrado ✓');
    if (btn) btnEstado(btn, 'ok');
    limpiarFotos();
    // Usar _origClosePanel para no disparar history.go(-1) que deja el panel colgado
    _origClosePanel('panel-evento');
    const idx = _panelStack.lastIndexOf('panel-evento');
    if (idx !== -1) _panelStack.splice(idx, 1);
    await loadEventos();
    renderEventos();
    renderDashboard();
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  } finally {
    if (btn) btnEstado(btn, 'reset');
    if (selEquipo) selEquipo.disabled = false;
  }
}

// ── Multi-foto en evento ───────────────────────────────────────
// Fotos capturadas en memoria: array de { b64, name, size, mimeType, previewUrl }
const _eventoFotos = [];

function onFotosSelected(input) {
  if (!input.files || !input.files.length) return;
  const nuevos = Array.from(input.files);
  // Limpiar input para permitir seleccionar los mismos archivos de nuevo
  input.value = '';

  // Comprimir apenas se elige (no recién al guardar) — así la
  // previsualización ya carga liviana y rápida, y cuando se toque
  // "Guardar" el archivo pesado ya está listo, no hay que esperar de
  // nuevo en ese momento.
  nuevos.forEach(async file => {
    try {
      const c = await _comprimirImagen(file);
      _eventoFotos.push({ b64: c.b64, name: c.name, size: c.size, mimeType: c.mimeType, previewUrl: c.previewUrl });
      renderFotoPreview();
    } catch(e) {
      console.error('[FOTOS] No se pudo comprimir', file.name, e.message);
      toast('No se pudo procesar ' + file.name, 'error');
    }
  });
}

function renderFotoPreview() {
  const container = document.getElementById('evento-fotos-preview');
  if (!container) return;

  if (_eventoFotos.length === 0) {
    container.innerHTML = '';
    document.getElementById('evento-fotos-count').textContent = '';
    return;
  }

  document.getElementById('evento-fotos-count').textContent =
    `${_eventoFotos.length} foto${_eventoFotos.length > 1 ? 's' : ''} seleccionada${_eventoFotos.length > 1 ? 's' : ''}`;

  container.innerHTML = _eventoFotos.map((f, i) => `
    <div class="foto-thumb-wrap">
      <img src="${f.previewUrl}" class="foto-thumb" alt="${f.name}">
      <button class="foto-thumb-del" onclick="eliminarFoto(${i})" title="Eliminar">✕</button>
    </div>
  `).join('');
}

function eliminarFoto(index) {
  _eventoFotos.splice(index, 1);
  renderFotoPreview();
}

function limpiarFotos() {
  _eventoFotos.length = 0;
  renderFotoPreview();
}

// Alias legacy para compatibilidad
function onFotoSelected(input) {
  onFotosSelected(input);
}

// ── Cargar datos ──────────────────────────────────────────────
async function loadData(background = false) {
  // El bodeguero no lee la planilla: se salta la carga de Flota/Inventario y
  // entra directo a su módulo (sus datos los trae el Apps Script).
  if (_esSoloBodeguero()) {
    if (!background) { splash(100, '¡Listo!'); setTimeout(hideSplash, 300); }
    return;
  }
  const btn = document.getElementById('refresh-btn');
  if (btn) btn.style.opacity = '0.4';

  // En modo background (refresh silencioso) no mostramos el splash grande
  if (!background) {
    splash(10, 'Conectando con Google Sheets...');
  } else {
    toast('Actualizando datos...', 'loading');
  }

  try {
    // Columnas A→W (índices 0→22)
    // A=N° B=EQUIPO C=CODIGO D=MARCA E=MODELO F=AÑO G=COLOR H=PATENTE
    // I=ESTADO J=UBICACION K=HOROMETRO L=PROX_MANT M=ULT_MANT
    // N=SOAP O=PERMISO P=REVISION Q=? R=PATENTE2 S=OBS T=MANT_CADA
    // U=PROPIETARIO V=RUT W=LINK_FICHA_TECNICA
    //
    // Antes esto se cargaba en 4 pasos uno atrás del otro (Flota → Eventos →
    // Inventario → Movimientos), cada uno esperando al anterior aunque
    // ninguno depende del resultado de los demás — eran 4 idas y vueltas a
    // Google en fila. Pedirlos todos a la vez corta el tiempo total de
    // carga a lo que tarda el más lento de los cuatro, no la suma de todos.
    if (!background) splash(30, 'Cargando datos...');
    const [rows] = await Promise.all([
      fetchSheet(`'${CONFIG.SHEET_MAQUINARIA}'!A2:Y200`),
      loadEventos(),
      loadInventario(),
      (typeof loadMovimientos === 'function' ? loadMovimientos().catch(e => console.warn('[MOV]', e.message)) : Promise.resolve()),
    ]);
    if (!background) splash(70, 'Procesando equipos...');

    allEquipos = rows
      .filter(r => r[1] && r[1].toString().trim() && r[1].toString().trim().toUpperCase() !== 'EQUIPO')
      .map((r, i) => ({
        rowIndex:    i + 2,
        equipo:      r[1]  || '',
        marca:       r[2]  || '',
        modelo:      r[3]  || '',
        patente:     r[4]  || '',
        anio:        r[5]  || '',
        color:       r[6]  || '',
        propietario: r[7]  || '',
        rut:         r[8]  || '',
        estadoRaw:   r[9]  || '',
        estado:      parseEstado(r[9]),
        ubicacion:   r[10] || '',
        horometro:   r[11] || '',
        proxMant:    r[12] || '',
        ultMant:     r[13] || '',
        mantCada:    r[14] || '',
        soap:        parsearFecha(r[15] || ''),
        permiso:     parsearFecha(r[16] || ''),
        revision:    parsearFecha(r[17] || ''),
        obs:         r[18] || '',
        linkFicha:   r[19] || '',
        estadoDoc:   r[20] || '',
        fotoRef:     (() => {
          const u = r[21] || '';
          if (!u) return '';
          // Convertir cualquier link "de ver" de Drive (pegado a mano o generado por
          // versiones viejas de la app) al formato thumbnail que sí carga en <img>.
          // Reconoce tanto ".../file/d/ID/view" como "uc?export=view&id=ID".
          const mPath  = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
          const mQuery = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
          const fileId = (mPath && mPath[1]) || (mQuery && mQuery[1]);
          if (fileId) return `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`;
          return u;
        })(),
        fallaOperativa: r[22] || '',
        fallaEstetica:  r[23] || '',
        // Y = con qué se mide el uso de este equipo: KM (por defecto, la
        // mayoría de los vehículos) u HORAS (generadores y cierta
        // maquinaria que se mide por horómetro, no por kilometraje).
        unidadUso: (r[24] || 'KM').toString().trim().toUpperCase() === 'HORAS' ? 'HORAS' : 'KM',
      }));

    if (!background) splash(100, '¡Listo!');
    renderDashboard();
    renderEquipos();
    renderAlertas();
    renderEventos();
    // Refrescar vistas de inventario/containers si están visibles
    if (typeof renderInvLista === 'function') renderInvLista();
    if (typeof renderContainers === 'function') renderContainers();
    if (!background) {
      setTimeout(() => {
        hideSplash();
        restoreState();
        if (typeof etqAbrirPendiente === 'function') etqAbrirPendiente(); // viene de escanear un QR
      }, 300);
    }
    toast('Datos actualizados ✓');
    actualizarBannerOffline(false);
    guardarCacheOffline();
  } catch (e) {
    console.error(e);
    // Sin conexión (u otro error de red) → si hay datos guardados, mostrarlos en vez de dejar la pantalla en blanco
    const sinRed = !navigator.onLine || /Failed to fetch|NetworkError|network/i.test(e.message || '');
    if (sinRed && cargarCacheOffline()) {
      splash(100, 'Sin conexión — usando datos guardados');
      setTimeout(() => {
        hideSplash();
        document.getElementById('modulos-home').classList.remove('hidden');
        actualizarBannerOffline(true);
        chequearAlertaKilometraje();
        _renderTodoDesdeMemoria();
      }, 400);
    } else {
      splash(100, 'Error: ' + e.message);
      toast('Error: ' + e.message, 'error');
      setTimeout(hideSplash, 2000);
    }
  } finally {
    if (btn) btn.style.opacity = '1';
  }
}

// ── Dashboard ─────────────────────────────────────────────────
function renderDashboard() {
  const enOp  = allEquipos.filter(e => e.estado === 'op').length;
  const enObs = allEquipos.filter(e => e.estado === 'obs').length;
  const enDet = allEquipos.filter(e => e.estado === 'det' || e.estado === 'rep').length;
  animarContador(document.getElementById('stat-op'),  enOp);
  animarContador(document.getElementById('stat-obs'), enObs);
  animarContador(document.getElementById('stat-det'), enDet);

  // Antes esto contaba DOCUMENTOS vencidos (si una camioneta tenía el
  // SOAP y el permiso vencidos a la vez, sumaba 2) en vez de VEHÍCULOS —
  // mezclado con las otras 3 tarjetas de arriba, que sí cuentan
  // vehículos, el número quedaba sin relación real con la flota y
  // confundía más que ayudar. Ahora cuenta cuántos vehículos DISTINTOS
  // tienen al menos un documento vencido (aunque tengan varios), para que
  // las 4 tarjetas midan lo mismo: cantidad de vehículos.
  let vehiculosConDocsVenc = 0;
  allEquipos.forEach(e => {
    const tieneAlgunoVencido = ['soap','permiso','revision'].some(k => {
      const d = diasRestantes(e[k]);
      return d !== null && d < 0;
    });
    if (tieneAlgunoVencido) vehiculosConDocsVenc++;
  });
  animarContador(document.getElementById('stat-docs'), vehiculosConDocsVenc);
  document.getElementById('nav-dot').style.display = vehiculosConDocsVenc > 0 ? 'block' : 'none';

  // Mismas 4 cifras en la versión de escritorio (antes se quedaban
  // siempre en "—" porque nada las actualizaba acá).
  ['dt-stat-op','dt-stat-obs','dt-stat-det','dt-stat-docs'].forEach((id, i) => {
    const el = document.getElementById(id);
    if (el) animarContador(el, [enOp, enObs, enDet, vehiculosConDocsVenc][i]);
  });

  const docsVenc = vehiculosConDocsVenc;
  // Alertas urgentes
  const alertas = [];
  allEquipos.forEach(e => {
    [['soap','SOAP'],['permiso','Permiso Circ.'],['revision','Rev. Técnica']].forEach(([k,lbl]) => {
      const d = diasRestantes(e[k]);
      if (d !== null && d < CONFIG.DIAS_ALERTA) alertas.push({ e, lbl, d });
    });
  });
  alertas.sort((a,b) => a.d - b.d);

  document.getElementById('dash-alerts').innerHTML = alertas.slice(0,6).map(({e,lbl,d}) => {
    const cls = d < 0 ? 'red' : d < 30 ? 'amber' : 'blue';
    const txt = d < 0 ? `Vencido ${Math.abs(d)}d` : `Vence en ${d}d`;
    return `<div class="card" onclick="openFicha('${e.patente}')">
      <div class="card-icon card-icon--flota">${iconoEquipo(e.equipo)}${logoMarca(e.marca) ? `<div class="marca-logo-badge marca-logo-badge--sm"><img src="${logoMarca(e.marca)}" alt="${e.marca}"></div>` : ''}</div>
      <div class="card-body">
        <div class="card-title">${e.marca} ${e.modelo}</div>
        <div class="card-sub">${e.equipo} · ${e.patente} · ${e.ubicacion}</div>
      </div>
      <div class="card-right">
        <span class="badge ${cls}">${txt}</span>
        <span style="font-size: 12.5px;color:#aaa">${lbl}</span>
      </div>
    </div>`;
  }).join('') || emptyState('Todo al día','No hay alertas urgentes pendientes',`<path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/>`);

  // Mantenciones próximas
  const conHoro = allEquipos
    .filter(e => e.horometro && e.proxMant)
    .map(e => {
      const actual = _parseNumeroSheet(e.horometro) || 0;
      const prox   = _parseNumeroSheet(e.proxMant) || 0;
      return { ...e, actual, prox, diff: prox - actual };
    })
    .filter(e => e.prox > 0)
    .sort((a,b) => a.diff - b.diff);

  document.getElementById('dash-mant').innerHTML = conHoro.slice(0,5).map(e => {
    const cls = e.diff < 0 ? 'red' : e.diff < 500 ? 'amber' : 'green';
    return `<div class="card" onclick="openFicha('${e.patente}')">
      <div class="card-icon card-icon--flota">${iconoEquipo(e.equipo)}${logoMarca(e.marca) ? `<div class="marca-logo-badge marca-logo-badge--sm"><img src="${logoMarca(e.marca)}" alt="${e.marca}"></div>` : ''}</div>
      <div class="card-body">
        <div class="card-title">${e.marca} ${e.modelo}</div>
        <div class="card-sub">Actual: ${formatNum(e.actual)} · Próxima: ${formatNum(e.prox)}</div>
      </div>
      <span class="badge ${cls}">${e.diff >= 0 ? 'Faltan ' + formatNum(e.diff) : 'ATRASADA'}</span>
    </div>`;
  }).join('') || '<div class="empty">Sin datos de horómetro disponibles</div>';

  // Actualizar layout desktop si está activo
  if (typeof _desktopAfterLoad === 'function') _desktopAfterLoad();
}

// ── Equipos ───────────────────────────────────────────────────
function renderEquipos() {
  const txt = (document.getElementById('search-input').value || '').toLowerCase();
  const filtered = allEquipos.filter(e => {
    const matchF =
      currentFilter === 'todos' ||
      (currentFilter === 'op'  && e.estado === 'op')  ||
      (currentFilter === 'obs' && e.estado === 'obs') ||
      (currentFilter === 'det' && e.estado === 'det') ||
      (currentFilter === 'rep' && e.estado === 'rep');
    const matchT = !txt ||
      e.marca.toLowerCase().includes(txt)   ||
      e.modelo.toLowerCase().includes(txt)  ||
      e.equipo.toLowerCase().includes(txt)  ||
      e.patente.toLowerCase().includes(txt) ||
      e.ubicacion.toLowerCase().includes(txt);
    return matchF && matchT;
  }).sort((a, b) => {
    const cmp = (a.equipo||'').localeCompare(b.equipo||'', 'es');
    if (cmp !== 0) return cmp;
    return ((a.marca||'') + (a.modelo||'')).localeCompare((b.marca||'') + (b.modelo||''), 'es');
  });

  const ESTADO_CARD = { op: 'card--op', obs: 'card--obs', det: 'card--det', rep: 'card--rep' };

  document.getElementById('equipos-list').innerHTML = filtered.map(e => `
    <div class="card ${ESTADO_CARD[e.estado] || 'card--default'}" onclick="openFicha('${e.patente}')">
      <div class="card-icon card-icon--flota">${iconoEquipo(e.equipo)}${logoMarca(e.marca) ? `<div class="marca-logo-badge marca-logo-badge--sm"><img src="${logoMarca(e.marca)}" alt="${e.marca}"></div>` : ''}</div>
      <div class="card-body">
        <div class="card-title">${e.marca} ${e.modelo}</div>
        <div class="card-sub">${e.equipo} · ${e.patente}</div>
      </div>
      <div class="card-right">
        <span class="badge ${ESTADO_COLOR[e.estado]||'gray'}">${ESTADO_LABEL[e.estado]||e.estado}</span>
        <span style="font-size: 12.5px;color:#aaa">${e.ubicacion}</span>
      </div>
    </div>`).join('') || emptyState('Sin resultados', 'Prueba con otro filtro o búsqueda',
      `<circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="1.8"/><path d="M16 16l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`);
  _actualizarContadorBuscador('search-input', filtered.length);
}

function setFilter(f, btn) {
  currentFilter = f;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  try { localStorage.setItem('lst_filter', f); } catch(e) {}
  renderEquipos();
}

// ── Ficha equipo ──────────────────────────────────────────────
function openFicha(patente, soloLectura) {
  currentEquipo = allEquipos.find(e => e.patente === patente);
  if (!currentEquipo) return;
  const e = currentEquipo;
  try { localStorage.setItem('lst_ficha', patente); } catch(err) {}

  document.getElementById('ficha-title').textContent = `${e.marca} ${e.modelo}`;

  // Botón ficha técnica (Google Doc)
  const fichaBtn = e.linkFicha
    ? `<a class="ficha-link-btn" href="${e.linkFicha}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M6 2h9l3 3v17H6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h6M9 15h6M9 7h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg> Abrir ficha técnica
       </a>`
    : `<div class="ficha-link-btn disabled" style="opacity:0.4;cursor:default"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M6 2h9l3 3v17H6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 11h6M9 15h6M9 7h3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg> Ficha técnica no disponible</div>`;

  document.getElementById('ficha-body').innerHTML = `
    <div class="ficha-hero">
      <div class="ficha-hero-icon ficha-hero-icon--flota">${iconoEquipo(e.equipo)}</div>
      <div class="ficha-hero-info">
        <div class="ficha-hero-type">${e.equipo}</div>
        <div class="ficha-hero-name">${e.marca} ${e.modelo}</div>
        <div class="ficha-hero-plate">${e.patente} · ${e.anio} · ${e.color}</div>
        <span class="badge ${ESTADO_COLOR[e.estado]||'gray'}" style="margin-top:6px;display:inline-block">
          ${ESTADO_LABEL[e.estado]||e.estado}
        </span>
        ${e.estadoDoc ? `<span class="badge gray" style="margin-top:4px;display:inline-block">${e.estadoDoc}</span>` : ''}
      </div>
      ${logoMarca(e.marca) ? `<img class="ficha-hero-logo-grande" src="${logoMarca(e.marca)}" alt="${e.marca}">` : ''}
    </div>

    <div class="ficha-section">
      <div class="ficha-sec-title">Información general</div>
      ${field('Ubicación', e.ubicacion)}
      ${field('Propietario', e.propietario)}
      ${field('Año', e.anio)}
      ${field('Color', e.color)}
    </div>

    ${e.fotoRef ? `
    <div class="ficha-section" style="padding:0;overflow:hidden;border-radius:14px;cursor:pointer" onclick="abrirFotoRefModal('${e.patente}')">
      <img src="${e.fotoRef}" alt="Foto de referencia" style="width:100%;height:220px;object-fit:cover;display:block;border-radius:14px">
    </div>` : ''}

    ${docsEqSeccion({ modulo: 'flota', ident: e.patente, desc: `${e.equipo} ${e.marca} ${e.modelo}`, raiz: CONFIG.DRIVE_ROOT_FOLDER })}

    <div class="ficha-section">
      <div class="ficha-sec-title">Fotos</div>
      <div class="ficha-foto-row viewer-hidden">
        <label class="ficha-foto-btn">
          <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><rect x="3" y="4" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.7"/><circle cx="8.5" cy="9.5" r="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M3 16l5-5 3 3 4-4 6 6" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg> Elegir fotos
          <input type="file" accept="image/*" multiple onchange="onFichaFotoSelected(this,'${e.patente}')" style="display:none">
        </label>
        <label class="ficha-foto-btn">
          <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M4 8a1 1 0 0 1 1-1h2l1.2-2h7.6L17 7h2a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.4" stroke="currentColor" stroke-width="1.7"/></svg> Tomar foto
          <input type="file" accept="image/*" capture="environment" multiple onchange="onFichaFotoSelected(this,'${e.patente}')" style="display:none">
        </label>
      </div>
      <button class="ficha-link-btn" onclick="abrirCarpetaFotosEquipo('${e.patente}')" style="cursor:pointer;margin-top:8px;background:#f3f0ff;color:#6d43c9">
        <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Ver fotos guardadas
      </button>
    </div>

    <div class="ficha-section">
      <div class="ficha-sec-title">Horómetro / Odómetro</div>
      ${field('Actual', formatNum(e.horometro) + (e.mantCada ? ' · Cada ' + e.mantCada : ''))}
      ${field('Próxima mantención', formatNum(e.proxMant))}
      ${field('Última mantención', formatNum(e.ultMant))}
      ${e.obs ? `<div class="ficha-obs"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M12 3 3 19h18Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 10v3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="16.3" r="0.9" fill="currentColor"/></svg> ${e.obs}</div>` : ''}
      <button class="action-btn" onclick="openEventoPanel('${e.patente}')">+ Registrar evento</button>
      ${userRole === 'admin' ? `<button class="admin-only-btn" onclick="abrirAjusteGPS('${e.patente}')" style="width:100%;margin-top:10px;padding:10px;border-radius:10px;border:1.5px solid #0891b2;color:#0891b2;font-size: 14.5px;font-weight:600;background:none">Ajustar valor real (GPS) — solo admin</button>` : ''}
    </div>

    ${_esRetroexcavadora(e.equipo) ? (() => {
      const est = _estadoMant1000h(e);
      const badge = est.diff < 0
        ? `<span style="background:#fee2e2;color:#b91c1c;border-radius:99px;padding:3px 10px;font-size: 12.5px;font-weight:700">ATRASADA hace ${formatNum(Math.abs(est.diff))}</span>`
        : `<span style="background:${est.diff < 150 ? '#fef3c7' : '#dcfce7'};color:${est.diff < 150 ? '#b45309' : '#15803d'};border-radius:99px;padding:3px 10px;font-size: 12.5px;font-weight:700">Faltan ${formatNum(est.diff)}</span>`;
      return `
      <div class="ficha-section">
        <div class="ficha-sec-title">Mantención de 1000 horas</div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:6px">
          ${badge}
          ${est.nuncaHecha ? '<span style="font-size: 12.5px;color:var(--ink-soft)">Todavía no se registró ninguna</span>' : ''}
        </div>
        ${field('Última mantención de 1000h', est.ultimo ? formatNum(est.ultimo.horometro) + ' · ' + (est.ultimo.fechaEvento || '') : '—')}
        ${field('Próxima mantención de 1000h', formatNum(est.proxima))}
        <button class="action-btn" onclick="openEventoPanel('${e.patente}'); setTimeout(() => { document.getElementById('evento-tipo').value = 'Mantención 1000 horas'; document.getElementById('evento-tipo').onchange(); }, 50)">+ Registrar mantención de 1000h</button>
      </div>`;
    })() : ''}

    <div class="ficha-section">
      <div class="ficha-sec-title">Historial de eventos</div>
      ${renderHistorialEquipo(e.patente)}
    </div>

    <div class="ficha-section">
      <div class="ficha-sec-title">Documentos</div>
      <div class="doc-row">
        <div><div class="doc-name">SOAP</div><div class="doc-date">${e.soap||'Sin dato'}</div></div>
        <div style="display:flex;gap:6px;align-items:center">
          ${docBadge(diasRestantes(e.soap))}
          <button class="doc-open-btn" onclick="openDocDrive('${e.patente}','SOAP')"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Ver</button>
        </div>
      </div>
      <div class="doc-row">
        <div><div class="doc-name">Permiso de circulación</div><div class="doc-date">${e.permiso||'Sin dato'}</div></div>
        <div style="display:flex;gap:6px;align-items:center">
          ${docBadge(diasRestantes(e.permiso))}
          <button class="doc-open-btn" onclick="openDocDrive('${e.patente}','PERMISO')"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Ver</button>
        </div>
      </div>
      <div class="doc-row">
        <div><div class="doc-name">Revisión técnica</div><div class="doc-date">${e.revision||'Sin dato'}</div></div>
        <div style="display:flex;gap:6px;align-items:center">
          ${docBadge(diasRestantes(e.revision))}
          <button class="doc-open-btn" onclick="openDocDrive('${e.patente}','REVISION')"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Ver</button>
        </div>
      </div>
    </div>

    ${fichaBtn}
    ${e.linkFicha ? `
    <button class="ficha-link-btn" onclick="actualizarFichaTecnica('${e.patente}')" style="cursor:pointer;margin-top:6px;width:100%;display:flex;align-items:center;gap:8px;background:#eafaf0;color:#1a8a4a;border:1px solid #bfe8cf">
      <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M4 12a8 8 0 0 1 13.66-5.66L20 8M4 12a8 8 0 0 0 13.66 5.66L20 16M20 4v4h-4M4 20v-4h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg> Actualizar ficha técnica
    </button>` : ''}
    <a class="ficha-link-btn" onclick="abrirCarpetaDrive('${e.patente}')" style="cursor:pointer;margin-top:6px;display:flex;align-items:center;gap:8px;background:#e8f4fd;color:#1a73e8;border:1px solid #c5e0f5">
      <svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M3 8l1-3h6l1 2h9v12H3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg> Abrir carpeta en Drive
    </a>
    ${typeof _renderHistorialMovimientos === 'function' ? _renderHistorialMovimientos(e.patente, 'Maquinaria') : ''}
    <button class="action-btn" onclick="openEditPanel()" style="margin-top:8px${soloLectura ? ';display:none' : ''}"><svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M4 20l1-4 11-11 3 3-11 11Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 7l3 3" stroke="currentColor" stroke-width="1.7"/></svg> Editar información</button>
  `;

  openPanel('panel-ficha');
  docsEqCargar();
}

// ── Abrir carpeta Drive de un equipo ─────────────────────────
async function abrirCarpetaDrive(patente) {
  toast('Buscando carpeta en Drive...', 'loading');
  try {
    // Buscar carpeta con nombre igual a la patente dentro de DRIVE_ROOT_FOLDER
    const q = `mimeType='application/vnd.google-apps.folder' and title = '${_qEsc(patente)}' and '${CONFIG.DRIVE_ROOT_FOLDER}' in parents and trashed=false`;
    const data = await driveSearch('flota', q, { pageSize: 1 });
    if (data.files && data.files.length > 0) {
      const folderId = data.files[0].id;
      window.open(`https://drive.google.com/drive/folders/${folderId}`, '_blank');
      toast('Carpeta abierta ✓');
    } else {
      // Carpeta no existe aún — abrir la raíz
      toast('Carpeta no encontrada, abriendo carpeta raíz...', 'warn');
      window.open(`https://drive.google.com/drive/folders/${CONFIG.DRIVE_ROOT_FOLDER}`, '_blank');
    }
  } catch(e) {
    toast('Error: ' + e.message, 'error');
  }
}

// ── Fotos sueltas del vehículo (sin foto de referencia ni evento) ──────
// Se suben directo a [PATENTE]/Fotos/ en Drive, reutilizando uploadFile()
// (mismo helper que usa el resto de la app para subir a subcarpetas). No
// tocan la columna fotoRef ni requieren pasar por el panel de eventos —
// es solo un lugar rápido para dejar fotos sueltas ("del día", control de
// avance, etc.) asociadas al equipo.
async function onFichaFotoSelected(input, patente) {
  if (!input.files || !input.files.length) return;
  const files = Array.from(input.files);
  input.value = '';
  let ok = 0;
  for (let i = 0; i < files.length; i++) {
    try {
      await uploadFile(files[i], patente, 'FOTO', 'Fotos');
      ok++;
    } catch(err) {
      toast('Error al subir foto: ' + err.message, 'error');
    }
  }
  if (ok > 1) toast(`${ok} fotos subidas a Drive ✓`);
}

async function abrirCarpetaFotosEquipo(patente) {
  toast('Buscando carpeta de fotos...', 'loading');
  try {
    await ensureToken();
    const folderId = await getSubfolder(patente, 'Fotos');
    window.open(`https://drive.google.com/drive/folders/${folderId}`, '_blank');
    toast('Carpeta abierta ✓');
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function openDocDrive(patente, prefix) {
  toast('Buscando documento en Drive...', 'loading');
  try {
    // Busca en: [PATENTE]/Documentos/ → [PATENTE]/ → raíz (retrocompatible)
    const foldersToSearch = [];
    try { foldersToSearch.push(await getSubfolder(patente, 'Documentos')); } catch(e) {}
    try { foldersToSearch.push(await getFolderForPatente(patente)); } catch(e) {}
    foldersToSearch.push(CONFIG.DRIVE_ROOT_FOLDER);

    // Deduplicar
    const unique = [...new Set(foldersToSearch)];

    for (const folder of unique) {
      const q = `'${folder}' in parents and title contains '${_qEsc(prefix + '_' + patente)}' and trashed=false`;
      const data = await driveSearch('flota', q, { orderBy: 'createdTime desc' });
      if (data.files && data.files.length > 0) {
        toast('Abriendo ' + data.files[0].name + '...');
        window.open(`https://drive.google.com/uc?export=view&id=${data.files[0].id}`, '_blank');
        return;
      }
    }
    toast('No se encontró archivo de ' + prefix + ' para ' + patente + '. ¿Ya subiste el documento?', 'error');
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  }
}

// ── Alertas ───────────────────────────────────────────────────
function renderAlertas() {
  const vencidos = [], pronto = [], ok = [];

  allEquipos.forEach(e => {
    const entries = [['soap','SOAP'],['permiso','Permiso Circ.'],['revision','Rev. Técnica']];
    let hasVenc = false, hasPront = false;
    const badges = entries.map(([k,lbl]) => {
      const d = diasRestantes(e[k]);
      if (d === null) return `<span class="badge gray">${lbl} sin dato</span>`;
      if (d < 0)                  { hasVenc  = true; return `<span class="badge red badge-pulso">${lbl} vencido ${Math.abs(d)}d</span>`; }
      if (d < CONFIG.DIAS_ALERTA) { hasPront = true; return `<span class="badge ${d<30?'amber':'blue'}">${lbl} ${d}d</span>`; }
      return `<span class="badge green">${lbl} ✓ ${d}d</span>`;
    }).join('');

    const card = `<div class="card" onclick="openFicha('${e.patente}')">
      <div class="card-icon card-icon--flota">${iconoEquipo(e.equipo)}${logoMarca(e.marca) ? `<div class="marca-logo-badge marca-logo-badge--sm"><img src="${logoMarca(e.marca)}" alt="${e.marca}"></div>` : ''}</div>
      <div class="card-body">
        <div class="card-title">${e.marca} ${e.modelo}</div>
        <div class="card-sub">${e.equipo} · ${e.patente} · ${e.ubicacion}</div>
        <div class="badge-row">${badges}</div>
      </div>
    </div>`;

    if (hasVenc) vencidos.push(card);
    else if (hasPront) pronto.push(card);
    else ok.push(card);
  });

  document.getElementById('alertas-vencidos').innerHTML = vencidos.join('') || emptyState('Sin vencidos','Todos los documentos están vigentes');
  document.getElementById('alertas-pronto').innerHTML   = pronto.join('')   || emptyState('Sin vencimientos','No hay documentos por vencer pronto');
  document.getElementById('alertas-ok').innerHTML       = ok.join('')       || emptyState('Sin documentos registrados','Agrega documentos desde la ficha de cada equipo');
}


// ── Panel editar equipo ───────────────────────────────────────
function openEditPanel() {
  const e = currentEquipo;
  if (!e) return;
  document.getElementById('edit-row').value       = e.rowIndex;
  document.getElementById('edit-patente').value   = e.patente;

  // Carga estado: si el valor exacto no está en las opciones, lo agrega
  const estadoSelect = document.getElementById('edit-estado');
  const estadoVal = e.estadoRaw || 'OPERATIVO';
  let found = false;
  for (const opt of estadoSelect.options) {
    if (opt.value.trim().toUpperCase() === estadoVal.trim().toUpperCase()) {
      estadoSelect.value = opt.value;
      found = true;
      break;
    }
  }
  if (!found) {
    // Agrega el valor exacto del Sheet como opción
    const opt = document.createElement('option');
    opt.value = estadoVal;
    opt.textContent = estadoVal;
    estadoSelect.appendChild(opt);
    estadoSelect.value = estadoVal;
  }

  document.getElementById('edit-ubicacion').value = e.ubicacion;
  document.getElementById('edit-horometro').value = _numeroParaInput(e.horometro);
  document.getElementById('edit-unidad-uso').value = e.unidadUso || 'KM';
  document.getElementById('edit-mantcada').value = _numeroParaInput(e.mantCada);
  document.getElementById('edit-proxima').value   = _numeroParaInput(e.proxMant);
  document.getElementById('edit-ultima').value    = _numeroParaInput(e.ultMant);

  document.getElementById('edit-soap').value      = e.soap;
  document.getElementById('edit-permiso').value   = e.permiso;
  document.getElementById('edit-revision').value  = e.revision;
  document.getElementById('edit-obs').value       = e.obs;
  if (document.getElementById('edit-falla-operativa')) document.getElementById('edit-falla-operativa').value = e.fallaOperativa || '';
  if (document.getElementById('edit-falla-estetica'))  document.getElementById('edit-falla-estetica').value  = e.fallaEstetica || '';

  // Cargar foto de referencia actual si existe
  _editFotoRef = null;
  _editFotoRefFile = null;
  const prevImg  = document.getElementById('edit-foto-ref-img');
  const prevWrap = document.getElementById('edit-foto-ref-preview');
  const removeBtn = document.getElementById('edit-foto-ref-remove');
  const infoEl   = document.getElementById('edit-foto-ref-info');
  if (e.fotoRef) {
    prevImg.src = e.fotoRef;
    prevWrap.style.display = 'block';
    removeBtn.style.display = 'block';
    infoEl.textContent = 'Foto actual guardada';
  } else {
    prevImg.src = '';
    prevWrap.style.display = 'none';
    removeBtn.style.display = 'none';
    infoEl.textContent = '';
  }

  // Limpiar estado de archivos del equipo anterior
  Object.keys(_capturedFiles).forEach(k => delete _capturedFiles[k]);
  resetDocInputs();

  openPanel('panel-edit');
}

// ── Foto de referencia de equipo (Drive) ─────────────────────
// null = sin cambios, 'QUITAR' = borrar, File = nueva foto a subir
let _editFotoRef = null;
let _editFotoRefFile = null; // resultado ya comprimido {b64,mimeType,name} — se calcula UNA vez, al elegir la foto, no de nuevo al guardar

function onFotoRefSelected(input) {
  const file = input.files[0];
  if (!file) return;
  _editFotoRef = 'NUEVA'; // marca que hay foto nueva pendiente de subir
  input.value = '';

  const infoEl = document.getElementById('edit-foto-ref-info');
  if (infoEl) infoEl.textContent = 'Procesando foto...';

  // Se comprime UNA sola vez acá (no de nuevo al guardar) — la
  // previsualización ya sale de la versión chica, y al guardar el
  // archivo ya está listo para subir sin tener que releerlo/comprimirlo
  // de nuevo en ese momento.
  // Precalienta la carpeta destino en segundo plano mientras se comprime:
  // así al guardar ya está lista y no hay que esperar 2 idas y vueltas.
  try {
    const pat = (currentEquipo && currentEquipo.patente) || '';
    if (pat) { window._fotoRefCarpetaP = getSubfolder(pat, 'FotoRef'); window._fotoRefCarpetaP.catch(() => {}); }
  } catch (_) {}
  // 1100px basta: se muestra como miniatura w800 — menos peso, subida más rápida.
  _comprimirImagen(file, 1100, 0.72).then(c => {
    _editFotoRefFile = c;
    const prevImg   = document.getElementById('edit-foto-ref-img');
    const prevWrap  = document.getElementById('edit-foto-ref-preview');
    const removeBtn = document.getElementById('edit-foto-ref-remove');
    prevImg.src = c.previewUrl;
    prevWrap.style.display  = 'block';
    removeBtn.style.display = 'block';
    const kb = Math.round(c.size / 1024);
    if (infoEl) infoEl.textContent = `Nueva foto · ${c.name} · ${kb} KB · se subirá a Drive al guardar`;
  }).catch(e => {
    console.error('[FOTOREF] No se pudo procesar la foto:', e.message);
    toast('No se pudo procesar la foto', 'error');
    _editFotoRef = null;
  });
}

function quitarFotoRef() {
  _editFotoRef = 'QUITAR';
  _editFotoRefFile = null;
  document.getElementById('edit-foto-ref-img').src = '';
  document.getElementById('edit-foto-ref-preview').style.display = 'none';
  document.getElementById('edit-foto-ref-remove').style.display = 'none';
  document.getElementById('edit-foto-ref-info').textContent = 'Foto eliminada al guardar';
}

// Modal foto referencia a pantalla completa
function abrirFotoRefModal(patente) {
  const eq = allEquipos.find(e => e.patente === patente);
  if (!eq || !eq.fotoRef) return;
  let modal = document.getElementById('foto-ref-modal');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'foto-ref-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:9999;display:flex;align-items:center;justify-content:center;flex-direction:column';
    modal.innerHTML = `
      <button onclick="document.getElementById('foto-ref-modal').style.display='none'" style="position:absolute;top:16px;right:16px;background:rgba(255,255,255,0.15);border:none;color:#fff;font-size: 23px;width:40px;height:40px;border-radius:50%;cursor:pointer">✕</button>
      <img id="foto-ref-modal-img" src="" style="max-width:95vw;max-height:90vh;object-fit:contain;border-radius:8px">
    `;
    modal.onclick = e => { if (e.target === modal) modal.style.display = 'none'; };
    document.body.appendChild(modal);
  }
  document.getElementById('foto-ref-modal-img').src = eq.fotoRef;
  modal.style.display = 'flex';
}

// ── Reparar filas de MAQUINARIA que ya quedaron con saltos de línea en
// fallaOperativa (col W) o fallaEstetica (col X) — de antes de este
// arreglo. Reemplaza los saltos por " · " en cada celda afectada. No toca
// la altura de la fila (eso hay que ajustarlo a mano si ya quedó alta:
// seleccioná esas filas → click derecho → Cambiar tamaño de filas → un
// valor chico, tipo 21px) — pero de acá en adelante, con el texto ya en
// una sola línea, no debería volver a agrandarse sola.
async function repararFallasConSaltos() {
  if (typeof userRole !== 'undefined' && userRole !== 'admin') {
    toast('Solo un administrador puede ejecutar esto', 'error');
    return;
  }
  if (!confirm('Esto revisa toda la hoja MAQUINARIA y, en las fallas operativas/estéticas que tengan saltos de línea guardados, los reemplaza por " · " para que la celda quede en una sola línea. ¿Continuar?')) return;

  try {
    await ensureToken();
    toast('Revisando MAQUINARIA...', 'loading');
    const rows = await fetchSheet(`'${CONFIG.SHEET_MAQUINARIA}'!A3:X2000`);
    let corregidas = 0;
    for (let i = 0; i < (rows || []).length; i++) {
      const r = rows[i];
      if (!r || !r[0]) continue;
      const row = i + 3;
      const fallaOpOrig  = r[22] || '';
      const fallaEstOrig = r[23] || '';
      const fallaOpNueva  = fallaOpOrig.replace(/\r?\n+/g, ' · ').trim();
      const fallaEstNueva = fallaEstOrig.replace(/\r?\n+/g, ' · ').trim();
      const writes = [];
      if (fallaOpNueva !== fallaOpOrig)   writes.push(writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!W${row}`, [[fallaOpNueva]]));
      if (fallaEstNueva !== fallaEstOrig) writes.push(writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!X${row}`, [[fallaEstNueva]]));
      if (writes.length) { await Promise.all(writes); corregidas++; }
    }
    toast(`✓ Listo: ${corregidas} fila(s) corregida(s)`);
    console.log(`[REPARAR FALLAS] filas corregidas=${corregidas}`);
    await loadData(true);
  } catch(err) {
    toast('Error: ' + err.message, 'error');
  }
}

async function saveEquipo() {
  const row       = document.getElementById('edit-row').value;
  const estado    = document.getElementById('edit-estado').value;
  const ubicacion = document.getElementById('edit-ubicacion').value;
  const horometro = _numeroParaHoja(document.getElementById('edit-horometro').value);
  const unidadUso = document.getElementById('edit-unidad-uso').value;
  const mantCada  = _numeroParaHoja(document.getElementById('edit-mantcada').value);
  // edit-proxima ya no se lee/escribe desde acá: queda disabled y solo se
  // recalcula al registrar una mantención (igual que el horómetro, columna L).
  const ultima    = _numeroParaHoja(document.getElementById('edit-ultima').value);
  const soap      = document.getElementById('edit-soap').value;
  const permiso   = document.getElementById('edit-permiso').value;
  const revision  = document.getElementById('edit-revision').value;
  const obs       = document.getElementById('edit-obs').value;
  // Las fallas se escriben en una sola línea: si el textarea tiene saltos de
  // línea (Enter entre puntos), Sheets SIEMPRE expande la altura de la fila
  // para mostrarlos —ningún formato de ajuste de texto puede evitar eso una
  // vez que hay un salto de línea real adentro de la celda. Por eso se
  // reemplazan por " · " antes de guardar: se sigue viendo cada punto por
  // separado, pero la celda queda de una sola línea y no mueve la fila.
  const fallaOp   = (document.getElementById('edit-falla-operativa')?.value || '').replace(/\r?\n+/g, ' · ').trim();
  const fallaEst  = (document.getElementById('edit-falla-estetica')?.value  || '').replace(/\r?\n+/g, ' · ').trim();
  const patente   = document.getElementById('edit-patente').value;
  if (!row) return;

  // ── PASO 0: Leer archivos desde _capturedFiles (guardados al seleccionar) ──
  // Los input[type=file] se vacían solos en móvil durante navegación async.
  // Por eso onDocFileSelected ya convirtió cada archivo a base64 en memoria.
  // _capturedFiles[prefix] es un ARRAY (Revisión Técnica puede tener varios
  // archivos), por eso se aplana con .flat() antes de subir.
  const fileQueue = Object.values(_capturedFiles).flat().filter(Boolean);
  console.log('[SAVE] Archivos en memoria:', fileQueue.length, fileQueue.map(f => f.prefix));
  // Limpiar para el próximo uso
  Object.keys(_capturedFiles).forEach(k => delete _capturedFiles[k]);

  // Evitar doble submit si el botón ya está deshabilitado
  const btn = document.getElementById('save-equipo-btn');
  if (btn && btn.disabled) { console.warn('[SAVE] Ya hay un guardado en curso, ignorando.'); return; }
  const setBtnState = (disabled, text) => {
    if (btn) { btn.disabled = disabled; btn.textContent = text; }
  };
  setBtnState(true, 'Guardando...');

  try {
    // 1. Guardar todos los campos en Sheets
    toast('Guardando datos...', 'loading');
    console.log('[SAVE] Escribiendo fila', row, 'en Sheet...');

    // Determinar URL final de foto de referencia (Drive). La subida corre
    // EN PARALELO con las demás escrituras (antes iban una tras otra).
    let fotoRefVal = currentEquipo?.fotoRef || '';
    const subirFoto = (async () => {
      if (_editFotoRef === 'QUITAR') return '';
      if (_editFotoRef === 'NUEVA' && _editFotoRefFile) {
        toast('Subiendo foto de referencia a Drive...', 'loading');
        try {
          const fotoFolderId = await (window._fotoRefCarpetaP || getSubfolder(patente, 'FotoRef'));
          const ext = _editFotoRefFile.name.split('.').pop();
          const fileName = `FOTOREF_${patente}.${ext}`;
          const fileData = await driveUpload('flota', fotoFolderId, fileName, _editFotoRefFile.mimeType, _editFotoRefFile.b64, false);
          console.log('[FOTOREF] Subida OK:', fileData.id);
          return `https://drive.google.com/thumbnail?id=${fileData.id}&sz=w800`;
        } catch(fe) {
          console.error('[FOTOREF] Error subiendo foto:', fe);
          toast('\u26a0\ufe0f No se pudo subir la foto de referencia');
          return currentEquipo?.fotoRef || '';
        }
      }
      return fotoRefVal;
    })();
    window._fotoRefCarpetaP = null;

    const wr = (col, v) => writeSheet(`'${CONFIG.SHEET_MAQUINARIA}'!${col}${row}`, [[v]]);
    await Promise.all([
      wr('J', estado), wr('K', ubicacion),
      // Columna L y M nunca se tocan desde este panel.
      wr('N', ultima), wr('P', soap), wr('Q', permiso), wr('R', revision),
      wr('S', obs), wr('W', fallaOp), wr('X', fallaEst), wr('Y', unidadUso), wr('O', mantCada),
      subirFoto.then(url => { fotoRefVal = url; return wr('V', url); }),
    ]);
    console.log('[SAVE] Sheet OK');

    // 2. Subir archivos desde fileQueue (ya en memoria, no depende del DOM)
    if (fileQueue.length > 0) {
      await ensureToken();
      console.log('[SAVE] Token OK, subiendo', fileQueue.length, 'archivo(s)...');

      // Obtener carpeta [PATENTE]/Documentos/ — la crea si no existe
      let folderId = CONFIG.DRIVE_ROOT_FOLDER;
      try { folderId = await getSubfolder(patente, 'Documentos'); } catch(e) {
        console.warn('[SAVE] No se pudo obtener subcarpeta, usando raíz:', e.message);
      }
      console.log('[SAVE] folderId (Documentos):', folderId);

      // El nombre del archivo lleva la fecha de VENCIMIENTO del documento
      // (no la fecha en que se sube) — así, mirando la lista de archivos en
      // Drive, se puede saber a simple vista cuál es el vigente y cuál ya
      // venció, sin tener que abrir cada uno. Si por algún motivo se sube
      // el archivo sin haber cargado la fecha de vencimiento, se usa la
      // fecha de hoy como respaldo (mejor eso que dejar el nombre vacío).
      const vencimientoPorPrefix = { SOAP: soap, PERMISO: permiso, REVISION: revision };

      setBtnState(true, `Subiendo ${fileQueue.length} archivo(s)...`);
      toast(`Subiendo ${fileQueue.length} archivo(s)...`);

      // Se suben TODOS a la vez en vez de uno por uno — antes cada archivo
      // esperaba a que el anterior terminara del todo (viaje de ida y
      // vuelta completo al Apps Script) antes de arrancar el siguiente,
      // lo que hacía sentir la subida mucho más lenta de lo necesario
      // apenas había más de un documento junto (ej. varias fotos de
      // Revisión Técnica). Cada promesa atrapa su propio error para que
      // si uno falla no frene ni tire abajo a los demás.
      const resultados = await Promise.all(fileQueue.map(doc => {
        const ext = doc.name.split('.').pop();
        // Si hay más de un archivo con el mismo prefix (ej: 2 fotos de
        // Revisión Técnica), se numera para no pisarse en Drive.
        const numSufijo = doc.multiIdx ? `_${doc.multiIdx}` : '';
        const vencimiento = (vencimientoPorPrefix[doc.prefix] || '').trim();
        const fechaParaNombre = vencimiento
          ? vencimiento.replace(/\//g, '-')
          : new Date().toLocaleDateString('es-CL').replace(/\//g, '-');
        const fileName = `${doc.prefix}_${patente}_${fechaParaNombre}${numSufijo}.${ext}`;

        console.log('[SAVE] Subiendo a Drive:', fileName);
        return driveUpload('flota', folderId, fileName, doc.mimeType, doc.b64, false)
          .then(result => {
            console.log('[SAVE] Subida OK:', result.id, result.name);
            return { doc, ok: true };
          })
          .catch(err => {
            console.error('[SAVE] Error subiendo ' + doc.prefix + ':', err);
            return { doc, ok: false, error: err };
          });
      }));

      const exitosos = resultados.filter(r => r.ok);
      const fallidos = resultados.filter(r => !r.ok);
      if (exitosos.length) toast(`${exitosos.length} archivo(s) subido(s) a Drive ✓`);
      fallidos.forEach(r => toast('Error subiendo ' + r.doc.prefix + ': ' + r.error.message, 'error'));
    }

    // 3. Cerrar y recargar
    // Usamos _origClosePanel directamente para NO disparar history.go(-1),
    // que causaría un popstate que vuelve a cerrar el panel y rompe el flujo.
    resetDocInputs();
    _editFotoRef = null;
  _editFotoRefFile = null;
    setBtnState(false, 'Guardar');
    _origClosePanel('panel-edit');
    // Limpiar el stack de paneles para que el botón Back no quede desincronizado
    const editIdx = _panelStack.lastIndexOf('panel-edit');
    if (editIdx !== -1) _panelStack.splice(editIdx, 1);
    // Esperar animación de cierre (280ms) antes de recargar y abrir ficha
    await new Promise(r => setTimeout(r, 320));
    // background=true: evita el splash y el "hideSplash()" que al terminar
    // siempre vuelve a mostrar modulos-home, lo que sacaba al usuario de la ficha.
    await loadData(true);
    if (patente) openFicha(patente);

  } catch(err) {
    console.error('[SAVE] Error general:', err);
    toast('Error al guardar: ' + err.message, 'error');
    setBtnState(false, 'Guardar');
  }
}

// ── Navegación ────────────────────────────────────────────────
function showPage(id, btn) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
  document.getElementById('page-' + id).classList.add('active');
  btn.classList.add('active');
  const titles = { dashboard:'Inicio', equipos:'Equipos', alertas:'Alertas', eventos:'Eventos' };
  document.getElementById('page-title').textContent = titles[id] || id;
  try { localStorage.setItem('lst_page', id); } catch(e) {}
}

function goEquipos(filter) {
  const btn = document.querySelector('.nav-item:nth-child(2)');
  showPage('equipos', btn);
  currentFilter = filter;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  const idx = { op:1, obs:2, det:3, rep:4 }[filter];
  if (idx !== undefined) document.querySelectorAll('.chip')[idx].classList.add('active');
  renderEquipos();
}

const isDesktop = () => window.innerWidth >= 900;

function openPanel(id) {
  const el = document.getElementById(id);
  // Forzar posición inicial ANTES de mostrar el elemento,
  // así el navegador siempre tiene un punto de partida para la transición
  // (sin esto, la primera vez que se abre un panel no hay animación porque
  // el elemento nunca tuvo un transform definido en un frame visible anterior).
  el.style.transform = 'translateX(100%)';
  el.classList.remove('hidden');
  // Doble rAF: el primero confirma que el elemento ya tiene display,
  // el segundo dispara la transición CSS desde 100% → 0.
  requestAnimationFrame(() => requestAnimationFrame(() => el.style.transform = 'translateX(0)'));

  // Desktop: overlay detrás del panel
  if (isDesktop() && !document.getElementById('panel-overlay')) {
    const ov = document.createElement('div');
    ov.id = 'panel-overlay';
    ov.className = 'panel-overlay';
    ov.onclick = () => {
      // cierra el panel visible más reciente
      const visible = [...document.querySelectorAll('.panel:not(.hidden)')].pop();
      if (visible) closePanel(visible.id);
    };
    document.getElementById('app').appendChild(ov);
  }
}

function closePanel(id) {
  const el = document.getElementById(id);
  el.style.transform = 'translateX(100%)';
  if (id === 'panel-ficha') {
    try { localStorage.removeItem('lst_ficha'); } catch(e) {}
  }
  // Usar transitionend para ocultar el panel exactamente cuando termina la animación,
  // sin lag ni glitch de setTimeout. Fallback por si el evento no dispara.
  let _panelClosed = false;
  function _onPanelClose() {
    if (_panelClosed) return;
    _panelClosed = true;
    el.removeEventListener('transitionend', _onPanelClose);
    el.classList.add('hidden');
    // Desktop: quitar overlay si ya no queda ningún panel abierto
    if (isDesktop()) {
      const stillOpen = document.querySelectorAll('.panel:not(.hidden)').length;
      if (!stillOpen) {
        const ov = document.getElementById('panel-overlay');
        if (ov) ov.remove();
      }
    }
  }
  el.addEventListener('transitionend', _onPanelClose, { once: true });
  setTimeout(_onPanelClose, 320); // fallback
}

// ── Restaurar estado anterior ─────────────────────────────────
function restoreState() {
  try {
    const page   = localStorage.getItem('lst_page')  || 'dashboard';
    const ficha  = localStorage.getItem('lst_ficha');
    const filter = localStorage.getItem('lst_filter') || 'todos';

    // Restaura pestaña activa
    const navIdx = { dashboard:0, equipos:1, alertas:2, eventos:3 };
    const idx = navIdx[page];
    if (idx !== undefined) {
      const btn = document.querySelectorAll('.nav-item')[idx];
      if (btn) showPage(page, btn);
    }

    // Restaura filtro de equipos
    currentFilter = filter;
    const chipIdx = { todos:0, op:1, obs:2, det:3, rep:4 };
    const ci = chipIdx[filter];
    if (ci !== undefined) {
      const chip = document.querySelectorAll('.chip')[ci];
      if (chip) { document.querySelectorAll('.chip').forEach(c => c.classList.remove('active')); chip.classList.add('active'); }
    }

    // Restaura ficha abierta
    if (ficha && page === 'equipos') {
      setTimeout(() => openFicha(ficha), 100);
    }
  } catch(e) {}
}

// ── Init ──────────────────────────────────────────────────────
// ── Sistema PIN ──────────────────────────────────────────────
const PIN_KEY        = 'lst_pin_ok';
const PIN_ATTEMPTS   = 'lst_pin_attempts';
const PIN_BLOCK_TIME = 'lst_pin_block';
const PINS_VALIDOS   = ['1234', '5678', '9012', '3456']; // Cambia estos PINs

let pinIngresado = '';

function initPin() {
  // PIN eliminado — el acceso se controla solo por Google OAuth + rol en hoja USUARIOS
  enterApp();
}

function mostrarPantallaPIN() {
  document.getElementById('pin-screen').classList.remove('hidden');
  pinIngresado = '';
  actualizarPuntos();
  verificarBloqueo();
}

function verificarBloqueo() {
  const blockTime = parseInt(localStorage.getItem(PIN_BLOCK_TIME) || '0');
  const ahora = Date.now();
  if (blockTime > ahora) {
    const seg = Math.ceil((blockTime - ahora) / 1000);
    document.getElementById('pin-hint').textContent = `Demasiados intentos. Espera ${seg}s`;
    document.getElementById('pin-hint').style.color = '#EF4444';
    setTimeout(verificarBloqueo, 1000);
    return false;
  }
  document.getElementById('pin-hint').textContent = 'Ingresa tu PIN';
  document.getElementById('pin-hint').style.color = '';
  return true;
}

function pinPresionar(digito) {
  if (!verificarBloqueo()) return;
  if (pinIngresado.length >= 4) return;
  pinIngresado += digito;
  actualizarPuntos();
  if (pinIngresado.length === 4) {
    setTimeout(validarPin, 150);
  }
}

function pinBorrar() {
  pinIngresado = pinIngresado.slice(0, -1);
  actualizarPuntos();
}

function actualizarPuntos() {
  const puntos = document.querySelectorAll('.pin-dot');
  puntos.forEach((dot, i) => {
    dot.classList.toggle('filled', i < pinIngresado.length);
  });
}

function validarPin() {
  if (PINS_VALIDOS.includes(pinIngresado)) {
    // PIN correcto
    localStorage.setItem(PIN_KEY, 'true');
    localStorage.removeItem(PIN_ATTEMPTS);
    localStorage.removeItem(PIN_BLOCK_TIME);
    document.getElementById('pin-screen').classList.add('hidden');
    enterApp();
  } else {
    // PIN incorrecto
    const intentos = parseInt(localStorage.getItem(PIN_ATTEMPTS) || '0') + 1;
    localStorage.setItem(PIN_ATTEMPTS, intentos.toString());
    if (intentos >= 3) {
      localStorage.setItem(PIN_BLOCK_TIME, (Date.now() + 60000).toString());
      localStorage.setItem(PIN_ATTEMPTS, '0');
    }
    document.getElementById('pin-hint').textContent = intentos >= 3 
      ? 'Bloqueado 1 minuto' 
      : `PIN incorrecto (${3 - intentos} intentos restantes)`;
    document.getElementById('pin-hint').style.color = '#EF4444';
    // Vibrar si disponible
    if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
    pinIngresado = '';
    actualizarPuntos();
    setTimeout(verificarBloqueo, 1500);
  }
}

// Muestra la pantalla de login con un mensaje dado. Si conectando=true,
// oculta el botón y muestra el spinner en su lugar (reconexión en
// silencio); si no, muestra el botón normal para que la persona entre
// con Google. No usa el splash oscuro para este caso — mantiene una sola
// pantalla consistente en vez de saltar entre login y splash.
function mostrarLogin(hint, conectando) {
  document.getElementById('login-hint').textContent = hint || 'Inicia sesión para acceder a los datos';
  document.getElementById('login-btn').classList.toggle('hidden', !!conectando);
  document.getElementById('login-spinner').classList.toggle('hidden', !conectando);
  document.getElementById('login-screen').classList.remove('hidden');
}

function enterApp() {
  // Sin conexión al entrar → ir directo a modo offline con lo último guardado,
  // sin intentar login/token (fallaría igual y solo demora la espera).
  if (!navigator.onLine) {
    iniciarModoOffline();
    return;
  }

  initOAuth();

  // Regreso desde Google por redirección (#access_token=...)
  if (_procesarRetornoOAuth()) { history.replaceState({ lst: 'base' }, ''); return; }

  // Estado base en el historial → el botón Back no saldrá de la app
  history.replaceState({ lst: 'base' }, '');

  // Restaurar rol guardado
  try {
    const savedRole  = localStorage.getItem(ROLE_KEY);
    const savedRoles = localStorage.getItem(ROLES_KEY);
    const savedEmail = localStorage.getItem(EMAIL_KEY);
    if (savedRole) {
      userRole  = savedRole;
      userRoles = savedRoles ? (JSON.parse(savedRoles) || []) : [];
      userEmail = savedEmail || '';
      applyViewerMode();
      actualizarChipUsuario();
    }
  } catch(e) {}

  const hadLogin   = localStorage.getItem('lst_had_login');
  const savedEmail = localStorage.getItem(EMAIL_KEY) || '';

  // ── Caso 1: token aún válido → splash normal + carga ──
  if (loadSavedToken()) {
    document.getElementById('login-screen').classList.add('hidden');
    const splashEl = document.getElementById('splash');
    splashEl.classList.remove('hidden');
    document.getElementById('splash-progress').classList.add('splash-waiting');
    document.getElementById('splash-hint').textContent = 'Conectando...';
    // Revisar el rol de nuevo cada vez que se abre la app (no solo cuando
    // se toca "Iniciar sesión con Google") — así, si alguien le cambia el
    // rol a una persona en la hoja USUARIOS, se aplica solo la próxima vez
    // que esa persona entra, sin que tenga que cerrar sesión a propósito.
    checkUserRole().finally(() => loadData());
    return;
  }

  // ── Caso 2: ya hizo login antes → reconectar en silencio con la misma
  //    cuenta, mostrando el login con un spinner en vez del splash. Así el
  //    arranque usa siempre la misma pantalla liviana hasta que efectivamente
  //    hay datos que cargar (recién ahí aparece el splash con progreso). ──
  let _prefRedir = false; try { _prefRedir = localStorage.getItem('lst_login_redirect') === '1'; } catch (e) {}
  if (hadLogin && _prefRedir) {
    mostrarLogin('Sesión vencida — toca el botón para entrar', false);
    return;
  }
  if (hadLogin) {
    mostrarLogin('Conectando...', true);

    // Antes esto reintentaba hasta 3 veces con un watchdog de 6s cada una
    // (hasta ~20s pegado en "Conectando..." sin ningún cambio visible antes
    // de rendirse) — se sentía trabado. Ahora son máximo 2 intentos con un
    // watchdog más corto, y el mensaje cambia en cada intento para que se
    // note que la app sigue viva y no se colgó.
    let intentosInit = 0;
    const MAX_INTENTOS_SILENCIOSOS = 2;
    function intentarSilencioso() {
      intentosInit++;
      if (intentosInit > 1) {
        document.getElementById('login-hint').textContent = `Conectando (intento ${intentosInit})...`;
      }
      if (tokenClient) {
        const prevCb = tokenClient.callback;
        let resuelto = false;

        // Watchdog: en Safari/iOS, requestAccessToken con prompt:'' (silencioso)
        // puede quedar colgado sin disparar el callback NI de éxito NI de error
        // (problema conocido de Google Identity Services en Safari, relacionado
        // con el bloqueo de cookies/almacenamiento de terceros). Sin este timeout
        // la app se queda pegada en "Conectando..." para siempre en esos casos.
        const watchdog = setTimeout(() => {
          if (resuelto) return;
          resuelto = true;
          tokenClient.callback = prevCb;
          if (intentosInit < MAX_INTENTOS_SILENCIOSOS) {
            setTimeout(intentarSilencioso, 1000);
          } else {
            mostrarLogin('No se pudo reconectar solo — inicia sesión de nuevo', false);
          }
        }, 4000);

        tokenClient.callback = (response) => {
          if (resuelto) return;
          resuelto = true;
          clearTimeout(watchdog);
          tokenClient.callback = prevCb;
          if (response.error) {
            if (intentosInit < MAX_INTENTOS_SILENCIOSOS && response.error !== 'access_denied') {
              setTimeout(intentarSilencioso, 1000);
            } else {
              // Tras varios fallos → login
              mostrarLogin('No se pudo reconectar solo — inicia sesión de nuevo', false);
            }
            return;
          }
          saveToken(response.access_token, response.expires_in || 3600);
          userEmail = savedEmail || localStorage.getItem(EMAIL_KEY) || '';
          // Recién ahora, con la sesión ya renovada, pasamos del login al
          // splash con progreso — loadData() ya maneja el splash y al final
          // muestra modulos-home
          document.getElementById('login-screen').classList.add('hidden');
          document.getElementById('splash').classList.remove('hidden');
          document.getElementById('splash-progress').classList.add('splash-waiting');
          // Revisar el rol de nuevo (mismo motivo que en el Caso 1: que un
          // cambio de rol en USUARIOS se aplique solo con volver a entrar,
          // sin tener que cerrar sesión a propósito)
          checkUserRole().finally(() => loadData());
        };
        tokenClient.requestAccessToken({ prompt: '', login_hint: savedEmail });
      } else if (intentosInit < 8) {
        setTimeout(intentarSilencioso, 500);
      } else {
        mostrarLogin('Inicia sesión para acceder a los datos', false);
      }
    }
    setTimeout(intentarSilencioso, 400);
    return;
  }

  // ── Caso 3: primera vez → el login ya está visible por defecto ──
  mostrarLogin('Inicia sesión para acceder a los datos', false);
}

document.addEventListener('DOMContentLoaded', () => {
  initPin();
  const home = document.getElementById('modulos-home');
  if (home) home.addEventListener('scroll', _actualizarScrollHintModulos, { passive: true });
  window.addEventListener('resize', () => _actualizarScrollHintModulos());
  // Primer chequeo — por si la pantalla de módulos arranca visible
  // (ej. modo offline) sin pasar por aplicarRestriccionModulosHome antes.
  setTimeout(_actualizarScrollHintModulos, 300);

  // Esqueleto de carga: apenas arranca la página, todas las listas quedan
  // con tarjetas "shimmer" en vez de blanco — cada módulo las pisa solo con
  // sus datos reales apenas termina de cargar (o con emptyState() si no hay
  // nada), así que no hace falta tocar cada función de carga una por una.
  ['equipos-list', 'inv-lista', 'inv-dt-lista', 'cont-lista', 'cont-dt-lista',
   'movh-lista', 'movh-dt-lista', 'and-lista', 'and-dt-lista',
   'bit-lista', 'bit-dt-lista', 'arr-lista', 'arr-dt-lista'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = skeletonCards(3);
  });
});

// ── Helpers para upload de documentos en formulario edición ──
// Almacén en memoria — se llena al seleccionar, se lee al guardar.
// Cada prefix guarda un ARRAY de archivos (normalmente 1, pero Revisión
// Técnica permite varios — ej: la revisión y el certificado de gases).
const _capturedFiles = {};

function onDocFileSelected(input, labelId) {
  const label = document.getElementById(labelId);
  const files = Array.from(input.files || []);
  const prefix = { 'soap-file':'SOAP', 'permiso-file':'PERMISO', 'revision-file':'REVISION' }[input.id];

  if (files.length > 0) {
    // IMPORTANTE: NO usar label.textContent (destruye el <input> hijo del label)
    // Actualizar solo el nodo de texto, manteniendo el input intacto
    const textNode = Array.from(label.childNodes).find(n => n.nodeType === Node.TEXT_NODE);
    const texto = files.length === 1
      ? '\u2705 ' + files[0].name + ' '
      : `\u2705 ${files.length} archivos seleccionados `;
    if (textNode) {
      textNode.textContent = texto;
    } else {
      label.insertBefore(document.createTextNode(texto), label.firstChild);
    }
    label.classList.add('selected');

    // Comprimir cada archivo AHORA, antes de cualquier await o
    // navegación — mismo motivo que antes (evita releer/comprimir de
    // nuevo al guardar), aplicado también a las fotos de documentos.
    _capturedFiles[prefix] = [];
    let leidos = 0;
    files.forEach((file, idx) => {
      _comprimirImagen(file).then(c => {
        _capturedFiles[prefix][idx] = {
          b64: c.b64, name: c.name, size: c.size, mimeType: c.mimeType, prefix,
          // Si hay más de un archivo con el mismo prefix, se numera en el
          // nombre del archivo en Drive para no pisarse entre sí (ver
          // saveEquipo). Con uno solo no lleva número, como antes.
          multiIdx: files.length > 1 ? (idx + 1) : null,
        };
        leidos++;
        console.log('[CAPTURE] Guardado en memoria:', prefix, c.name, c.size, `(${leidos}/${files.length})`);
      }).catch(e => console.error('[CAPTURE] Error comprimiendo archivo:', e.message));
    });
  } else {
    label.classList.remove('selected');
    delete _capturedFiles[prefix];
  }
}

// Llama a esto desde saveEquipo para subir los 3 docs si tienen archivo
async function uploadDocFiles(patente) {
  const docs = [
    { inputId: 'soap-file',     prefix: 'SOAP'    },
    { inputId: 'permiso-file',  prefix: 'PERMISO' },
    { inputId: 'revision-file', prefix: 'REVISION'},
  ];

  // Verifica si hay archivos seleccionados
  const hasFiles = docs.some(d => {
    const el = document.getElementById(d.inputId);
    return el && el.files && el.files[0];
  });
  if (!hasFiles) return;

  toast('Subiendo documentos...', 'loading');
  let uploaded = 0;

  for (const doc of docs) {
    const input = document.getElementById(doc.inputId);
    if (!input || !input.files || !input.files[0]) continue;
    const file = input.files[0];
    console.log('Subiendo:', doc.prefix, file.name, file.size, 'bytes');
    try {
      await ensureToken();
      console.log('Token OK, subiendo a carpeta de:', patente);
      const result = await uploadFile(file, patente, doc.prefix, 'Documentos');
      console.log('Subida exitosa:', result);
      uploaded++;
      toast(doc.prefix + ' subido ✓');
    } catch(e) {
      console.error('Error subiendo ' + doc.prefix + ':', e);
      toast('Error ' + doc.prefix + ': ' + e.message, 'error');
    }
  }
  if (uploaded > 0) toast(`${uploaded} documento(s) subido(s) a Drive ✓`);
}

// Resetea los inputs de archivo del formulario de edición
function resetDocInputs() {
  // Limpiar memoria
  Object.keys(_capturedFiles).forEach(k => delete _capturedFiles[k]);

  const ic = '<svg viewBox="0 0 24 24" fill="none" class="inline-ic"><path d="M7 11V6a4 4 0 0 1 8 0v9a3 3 0 1 1-6 0V8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const configs = [
    { labelId: 'soap-file-label',     inputId: 'soap-file',     text: ic + ' Subir archivo SOAP',         multiple: false },
    { labelId: 'permiso-file-label',  inputId: 'permiso-file',  text: ic + ' Subir archivo Permiso',      multiple: false },
    { labelId: 'revision-file-label', inputId: 'revision-file', text: ic + ' Subir archivo(s) Rev. Técnica', multiple: true },
  ];

  configs.forEach(function(cfg) {
    var label = document.getElementById(cfg.labelId);
    if (!label) return;

    // Reconstruir el label completo con un input nuevo limpio
    // (el input anterior puede haber sido destruido por textContent en onDocFileSelected)
    label.classList.remove('selected');
    label.innerHTML =
      cfg.text + ' ' +
      '<input type="file" id="' + cfg.inputId + '" accept="image/*,.pdf" ' + (cfg.multiple ? 'multiple ' : '') +
      'onchange="onDocFileSelected(this,\'' + cfg.labelId + '\')" style="display:none">';
  });
}


// ── Test de conexión al Apps Script (diagnóstico) ────────────
async function testAppsScript() {
  toast('Probando conexión con Apps Script...', 'loading');
  try {
    const res = await fetch(APPS_SCRIPT_URL, { method: 'GET' });
    const text = await res.text();
    const data = JSON.parse(text);
    if (data.status === 'ok') {
      toast('✅ Apps Script OK — conexión funciona');
    } else {
      toast('⚠️ Apps Script responde pero con estado: ' + JSON.stringify(data), 'error');
    }
  } catch(e) {
    toast('❌ No se puede conectar al Apps Script: ' + e.message, 'error');
  }
}

// ══ BUSCADOR GLOBAL (pantalla de inicio) ══════════════════════
// Encuentra cualquier ítem por código/patente/marca/modelo en TODA la
// app (Flota, Inventario completo, Containers, Andamios, Arriendos) y
// abre su ficha directo, sin tener que saber en qué módulo vive.
let _globalSearchDatosListos = false;
// Un módulo está permitido en la búsqueda si la persona ve TODO (admin,
// viewer, o sin rol de módulo asignado) o si ese módulo puntual está en
// su lista de roles — el mismo criterio que ya usa
// aplicarRestriccionModulosHome() para decidir qué tarjetas mostrar en
// la pantalla de inicio. Sin esto, alguien con acceso SOLO a Flota podía
// buscar y encontrar (y abrir) herramientas de Inventario, que es
// justo lo que el rol restringido debería impedir.
function _moduloPermitidoBusqueda(mod) {
  const irrestricto = (userRole === 'admin' || userRole === 'viewer' || !userRoles.length);
  // También cuenta la versión "solo lectura" del rol (ej. 'flota-viewer')
  // — esa persona puede VER ese módulo aunque no pueda editarlo, así que
  // tiene que poder encontrarlo en el buscador global igual que cualquier
  // otro rol de ese módulo.
  return irrestricto || userRoles.includes(mod) || userRoles.includes(mod + '-viewer');
}

async function _asegurarDatosBusquedaGlobal() {
  if (_globalSearchDatosListos) return;
  const tareas = [];
  // Flota ya se carga sola al iniciar sesión (loadData), así que allEquipos
  // ya está listo de entrada — acá solo hace falta traer lo que se carga
  // recién al entrar a cada módulo (inventario, andamios, arriendos). Y
  // solo si la persona tiene permiso para ese módulo — si no lo tiene, ni
  // siquiera se pide el dato (no solo se oculta el resultado).
  if (_moduloPermitidoBusqueda('inventario') && typeof loadInventario === 'function' && !allGeneradores.length && !allMaqMenor.length && !allHerramientas.length && !allTopografico.length) {
    tareas.push(loadInventario().catch(e => console.warn('[BUSCADOR] Inventario:', e.message)));
  }
  if (_moduloPermitidoBusqueda('andamios') && typeof andCargar === 'function' && !allAndamios.length) {
    tareas.push(andCargar().catch(e => console.warn('[BUSCADOR] Andamios:', e.message)));
  }
  if (_moduloPermitidoBusqueda('arriendos') && typeof loadArriendos === 'function' && !allArriendos.length) {
    tareas.push(loadArriendos().catch(e => console.warn('[BUSCADOR] Arriendos:', e.message)));
  }
  if (tareas.length) await Promise.all(tareas);
  _globalSearchDatosListos = true;
}

// Quita tildes/acentos para comparar sin que "ménsula" sin tilde (o
// cualquier otra palabra escrita rápido, sin acentos, como se escribe
// normalmente en el celular) deje de encontrar cosas que sí tienen tilde
// en el Sheet. Se usa tanto en lo que se escribe como en lo que se busca,
// así da lo mismo con o sin tilde de cualquiera de los dos lados.
function _sinTildes(s) {
  return (s || '').toString().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function buscarGlobal(query) {
  const txt = _sinTildes((query || '').trim());
  const cont = document.getElementById('busqueda-global-resultados');
  const btnLimpiar = document.getElementById('busqueda-global-clear');
  if (!cont) return;

  if (btnLimpiar) btnLimpiar.classList.toggle('hidden', !(query || '').length);

  if (txt.length < 2) { cont.classList.add('hidden'); cont.innerHTML = ''; _actualizarContadorBuscador('busqueda-global-input', 0); return; }

  cont.classList.remove('hidden');
  cont.innerHTML = '<div class="busqueda-global-msg">Buscando en toda la app...</div>';
  await _asegurarDatosBusquedaGlobal();

  // Si mientras cargaba los datos la persona ya cambió lo que escribió,
  // no pisar con resultados de una búsqueda que ya no corresponde
  const actual = _sinTildes((document.getElementById('busqueda-global-input')?.value || '').trim());
  if (actual !== txt) return;

  const resultados = [];

  if (_moduloPermitidoBusqueda('flota')) {
    (typeof allEquipos !== 'undefined' ? allEquipos : []).forEach(e => {
      const texto = _sinTildes([e.equipo, e.marca, e.modelo, e.patente, e.codigo].filter(Boolean).join(' '));
      if (!texto.includes(txt)) return;
      resultados.push({
        cat: 'Flota',
        icono: (typeof iconoEquipo === 'function' ? iconoEquipo(e.equipo) : ''),
        titulo: [e.marca, e.modelo].filter(Boolean).join(' ') || e.equipo,
        sub: e.patente || '',
        ubicacion: e.ubicacion || '',
        ir: () => {
          // Antes esto solo cambiaba de pestaña DENTRO de Flota (showPage/
          // dtShowPage), pero nunca navegaba primero de la pantalla de
          // inicio HACIA Flota (a diferencia de los demás resultados, que
          // sí llaman irAModulo antes) — por eso el menú se deslizaba pero
          // Flota nunca terminaba de abrirse. Con irAModulo('flota') primero
          // y el mismo pequeño delay que usan las otras categorías (para
          // esperar a que la transición termine antes de seleccionar la
          // pestaña/ficha), queda igual que el resto.
          irAModulo('flota');
          setTimeout(() => {
            if (typeof IS_DESKTOP === 'function' && IS_DESKTOP()) {
              dtShowPage('equipos', document.querySelectorAll('.desktop-nav-item')[0]);
              dtSelectEquipo(e.patente);
            } else {
              showPage('equipos', document.querySelectorAll('.nav-item')[1]);
              openFicha(e.patente);
            }
          }, 340);
        },
      });
    });
  }

  if (_moduloPermitidoBusqueda('inventario')) {
    const catsInv = [
      ['generadores', typeof allGeneradores !== 'undefined' ? allGeneradores : [], 'Generador'],
      ['maqmenor', typeof allMaqMenor !== 'undefined' ? allMaqMenor : [], 'Maq. Menor'],
      ['herramientas', typeof allHerramientas !== 'undefined' ? allHerramientas : [], 'Herramienta'],
      ['topografico', typeof allTopografico !== 'undefined' ? allTopografico : [], 'Topográfico'],
    ];
    catsInv.forEach(([mod, arr, etiqueta]) => {
      arr.forEach(i => {
        const texto = _sinTildes([i.equipo, i.marca, i.modelo, i.codigo, i.numIdent].filter(Boolean).join(' '));
        if (!texto.includes(txt)) return;
        resultados.push({
          cat: etiqueta,
          icono: (typeof invIcono === 'function' ? invIcono(i.equipo) : ''),
          titulo: [i.marca, i.modelo].filter(Boolean).join(' ') || i.equipo,
          sub: i.codigo || i.numIdent || '',
          ubicacion: i.ubicacion || '',
          ir: () => {
            irAModulo('inventario');
            setTimeout(() => { invSetModulo(mod); invAbrirDetalle(mod, i.rowIndex); }, 340);
          },
        });
      });
    });
  }

  if (_moduloPermitidoBusqueda('containers')) {
    (typeof allContainers !== 'undefined' ? allContainers : []).forEach(c => {
      const texto = _sinTildes([c.tipo, 'N' + c.num, c.codigo].filter(Boolean).join(' '));
      if (!texto.includes(txt)) return;
      resultados.push({
        cat: 'Container',
        icono: '<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="7" width="18" height="12" rx="1.5" stroke="white" stroke-width="1.7"/><path d="M9 7v12M15 7v12" stroke="white" stroke-width="1.4"/></svg>',
        titulo: c.tipo, sub: c.codigo || ('N° ' + c.num),
        ubicacion: c.ubicacion || '',
        ir: () => { irAModulo('containers'); setTimeout(() => contAbrirDetalle(c.rowIndex), 340); },
      });
    });
  }

  if (_moduloPermitidoBusqueda('andamios')) {
    (typeof allAndamios !== 'undefined' ? allAndamios : []).forEach(p => {
      const texto = _sinTildes(p.tipo || '');
      if (!texto.includes(txt)) return;
      resultados.push({
        cat: 'Andamios',
        icono: '<svg viewBox="0 0 24 24" fill="none"><path d="M4 21V3M20 21V3M4 8h16M4 16h16" stroke="white" stroke-width="1.7" stroke-linecap="round"/></svg>',
        titulo: p.tipo, sub: (p.cantidad || 0) + ' piezas',
        cantidad: p.cantidad || 0, // Andamios se cuenta en piezas totales, no hay ubicación por pieza acá
        ir: () => { irAModulo('andamios'); setTimeout(() => andAbrirEditar(p.rowIndex), 340); },
      });
    });
  }

  if (_moduloPermitidoBusqueda('arriendos')) {
    (typeof allArriendos !== 'undefined' ? allArriendos : []).forEach(a => {
      const texto = _sinTildes([a.equipo, a.proveedor].filter(Boolean).join(' '));
      if (!texto.includes(txt)) return;
      resultados.push({
        cat: 'Arriendos',
        icono: '<svg viewBox="0 0 24 24" fill="white"><path d="M11 6H14L17.29 2.7A1 1 0 0 1 18.71 2.7L21.29 5.29A1 1 0 0 1 21.29 6.7L19 9H11V11A1 1 0 0 1 10 12A1 1 0 0 1 9 11V8A2 2 0 0 1 11 6M5 11V15L2.71 17.29A1 1 0 0 0 2.71 18.7L5.29 21.29A1 1 0 0 0 6.71 21.29L11 17H15A1 1 0 0 0 16 16V15H17A1 1 0 0 0 18 14V13H19A1 1 0 0 0 20 12V11H13V12A2 2 0 0 1 11 14H9A2 2 0 0 1 7 12V9Z"/></svg>',
        titulo: a.equipo, sub: a.proveedor || '',
        ubicacion: a.obra || '',
        ir: () => { irAModulo('arriendos'); setTimeout(() => arrAbrirDetalle(a.rowIndex), 340); },
      });
    });
  }

  if (!resultados.length) {
    cont.innerHTML = `<div class="busqueda-global-msg">Sin resultados para "${query}"</div>`;
    _actualizarContadorBuscador('busqueda-global-input', 0);
    return;
  }

  window._resultadosBusquedaGlobal = resultados;
  window._textoBusquedaGlobal = query;
  const encabezadoResumen = `
    <button type="button" class="busqueda-global-resumen-btn" onclick="generarResumenDeBusquedaGlobal()">
      <svg viewBox="0 0 24 24" fill="none" width="15" height="15"><path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 3v5h5M9 13h6M9 17h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
      Generar resumen de estos ${resultados.length} resultado(s)
    </button>`;
  cont.innerHTML = encabezadoResumen + resultados.slice(0, 30).map((r, idx) => `
    <div class="busqueda-global-item" onclick="_irAResultadoGlobal(${idx})">
      <div class="busqueda-global-icon">${r.icono || ''}</div>
      <div class="busqueda-global-item-body">
        <div class="busqueda-global-cat">${r.cat}</div>
        <div class="busqueda-global-item-titulo">${r.titulo}</div>
        <div class="busqueda-global-item-sub">${r.sub}</div>
      </div>
      <svg class="busqueda-global-item-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </div>`).join('');
  _actualizarContadorBuscador('busqueda-global-input', resultados.length);
}

// ── Contador "N resultados" junto a cada buscador ────────────────────────
// Cada función que renderiza una lista filtrada llama a esto al final,
// pasándole el/los id(s) del campo de búsqueda correspondiente (a veces
// hay dos: la versión de escritorio y la de celular comparten el mismo
// contador) y cuántos ítems quedaron después de filtrar. Solo se muestra
// mientras haya algo escrito — si el campo está vacío no tiene sentido
// mostrar "38 resultados" cuando en realidad son todos los que hay.
function _actualizarContadorBuscador(inputIds, cantidad) {
  const ids = Array.isArray(inputIds) ? inputIds : [inputIds];
  ids.forEach(id => {
    const input = document.getElementById(id);
    const contador = document.getElementById(id + '-contador');
    if (!contador) return;
    const tieneTexto = !!(input && input.value.length);
    contador.classList.toggle('hidden', !tieneTexto);
    contador.textContent = cantidad === 1 ? '1 resultado' : `${cantidad} resultados`;
  });
}

// ── Botón "×" para limpiar cualquier buscador de la app ─────────────────
// Genérico: sirve para el buscador global de inicio Y para los buscadores
// de listas de cada módulo (Flota, Inventario, Containers, Movimientos,
// Andamios, Bitácora, Arriendos) — todos comparten el mismo comportamiento:
// un botón visible mientras haya texto escrito que lo borra de una sola
// vez, sin tener que seleccionarlo y apretar borrar a mano.
function limpiarBuscador(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.value = '';
  // Dispara el mismo evento 'input' que ya dispara cada buscador al
  // escribir, así se reusa tal cual el oninput que ya tenía cada uno
  // (re-renderiza su lista sin filtro, o vacía los resultados globales)
  // sin tener que duplicar esa lógica acá.
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
}

// Muestra/oculta el botón "×" de cada buscador según tenga texto o no —
// delegado en un único listener (en vez de repetirlo en cada oninput) para
// que alcance por igual a los 16+ buscadores de la app.
document.addEventListener('input', (ev) => {
  const input = ev.target;
  if (!input || input.tagName !== 'INPUT' || input.type !== 'text') return;
  const wrap = input.closest('.searchbox, .desktop-search, .inv-desktop-search, .form-group');
  if (!wrap) return;
  const btn = wrap.querySelector('.searchbox-clear');
  if (btn) btn.classList.toggle('hidden', !input.value.length);
});

// Limpia el buscador global (texto + resultados) de una sola vez — además
// de lo genérico de arriba, acá también hay que ocultar el panel flotante
// de resultados y limpiar la caché de la última búsqueda.
function limpiarBusquedaGlobal() {
  limpiarBuscador('busqueda-global-input');
  const cont = document.getElementById('busqueda-global-resultados');
  if (cont) { cont.classList.add('hidden'); cont.innerHTML = ''; }
  window._resultadosBusquedaGlobal = [];
  window._textoBusquedaGlobal = '';
}

// Al volver a tocar el campo (ej. después de haber mirado otra parte de la
// pantalla de inicio), si ya había una búsqueda con resultados, la vuelve
// a mostrar tal cual estaba — no hace falta borrar y volver a escribir lo
// mismo para "recuperar" el filtro.
function _reabrirBusquedaGlobalSiCorresponde() {
  const input = document.getElementById('busqueda-global-input');
  const cont = document.getElementById('busqueda-global-resultados');
  if (!input || !cont || !input.value.trim()) return;
  if (window._resultadosBusquedaGlobal && window._resultadosBusquedaGlobal.length && window._textoBusquedaGlobal === input.value) {
    cont.classList.remove('hidden');
  } else {
    buscarGlobal(input.value);
  }
}

// Genera el mismo tipo de documento de "Generar resumen" pero acotado a lo
// que arrojó la búsqueda global — ej: buscar "demoledores" y generar de
// una el conteo por ubicación de solo esos resultados, sin tener que
// contarlos a mano ni pasar por el panel de filtros general.
async function generarResumenDeBusquedaGlobal() {
  const resultados = window._resultadosBusquedaGlobal || [];
  if (!resultados.length) return;

  // Reagrupa los resultados ya encontrados en la misma forma que usa
  // _construirYAbrirDocResumen: { ubicacion: { categoría: [items] } }.
  const porUbicacion = {};
  resultados.forEach(r => {
    const u = (r.ubicacion || '').toString().trim() || 'Sin ubicación';
    if (!porUbicacion[u]) porUbicacion[u] = {};
    if (!porUbicacion[u][r.cat]) porUbicacion[u][r.cat] = [];
    if (r.cat === 'Andamios') {
      porUbicacion[u][r.cat].push({ tipo: r.titulo, cantidad: r.cantidad || 0 });
    } else {
      porUbicacion[u][r.cat].push([r.titulo, r.sub].filter(Boolean).join(' — '));
    }
  });

  const query = (window._textoBusquedaGlobal || '').trim();
  const fecha = new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const categorias = [...new Set(resultados.map(r => r.cat))];

  await _construirYAbrirDocResumen(porUbicacion, {
    btn: document.querySelector('.busqueda-global-resumen-btn'),
    filtroUbicacion: '',
    filtroModulos: null, // ya viene pre-filtrado por la búsqueda, no hace falta filtrar módulo de nuevo
    tituloDoc: `RESUMEN DE BÚSQUEDA — "${query.toUpperCase()}"`,
    subtituloHeader: categorias.map(c => c.toUpperCase()).join(' · '),
    nombreArchivo: `Resumen — ${query} — ${fecha}`,
    mensajeSinDatos: 'No se encontró ubicación para armar el resumen de esta búsqueda',
  });
}

function _irAResultadoGlobal(idx) {
  const r = (window._resultadosBusquedaGlobal || [])[idx];
  if (!r) return;
  document.getElementById('busqueda-global-resultados').classList.add('hidden');
  document.getElementById('busqueda-global-input').value = '';
  document.getElementById('busqueda-global-clear')?.classList.add('hidden');
  r.ir();
}

// Cierra (oculta) la lista de resultados si se toca cualquier otro lugar de
// la pantalla — pero SIN borrar lo que la persona escribió, así al volver
// a tocar el buscador (ver _reabrirBusquedaGlobalSiCorresponde) el filtro
// sigue ahí tal cual quedó, en vez de tener que volver a escribirlo.
document.addEventListener('click', (ev) => {
  const wrap = document.querySelector('.busqueda-global-wrap');
  const cont = document.getElementById('busqueda-global-resultados');
  if (!wrap || !cont || cont.classList.contains('hidden')) return;
  if (!wrap.contains(ev.target)) cont.classList.add('hidden');
});

// ── Interceptar refresh para no perder sesión ─────────────────
// En móvil: bloquea el gesto pull-to-refresh del navegador.
// En desktop: intercepta Ctrl+R / F5 y en vez de recargar llama loadData().

// Fix scroll Android Chrome: el problema es que overscroll-behavior
// debe estar en el elemento que scrollea, no en body/html.
// Además prevenimos pull-to-refresh solo cuando el dedo va hacia abajo
// y el elemento scrolleable está al tope.
document.addEventListener('DOMContentLoaded', () => {
  // Aplicar overscroll-behavior: contain a todos los contenedores scrolleables
  // Esto evita que el scroll "se pegue" al llegar al fondo
  const style = document.createElement('style');
  style.textContent = `
    .panel-body, .pages, .panel, .ficha-body {
      overscroll-behavior: contain;
      -webkit-overflow-scrolling: touch;
    }
    body, html {
      overscroll-behavior-y: none;
    }
    .chips, .inv-tabs, .movh-tabs-bar, .movh-chips-row {
      overscroll-behavior-x: contain;
    }
  `;
  document.head.appendChild(style);
});

let _touchStartY = 0;
let _touchTarget  = null;

document.addEventListener('touchstart', (e) => {
  _touchStartY = e.touches[0].clientY;
  _touchTarget  = e.target;
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  // Solo bloquear pull-to-refresh, nunca bloquear scroll normal dentro de paneles
  const dy = e.touches[0].clientY - _touchStartY;

  // Si el dedo va hacia abajo (dy > 0), verificar si el elemento que scrollea
  // está en el tope — en ese caso bloquear el pull-to-refresh
  if (dy > 0) {
    // Buscar el ancestro scrolleable más cercano
    let el = _touchTarget;
    let scrollable = null;
    while (el && el !== document.body) {
      const st = window.getComputedStyle(el);
      const overflow = st.overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) {
        scrollable = el;
        break;
      }
      el = el.parentElement;
    }
    // Solo bloquear si no hay elemento scrolleable (o está en el tope y es el window)
    if (!scrollable && window.scrollY === 0) {
      e.preventDefault();
    } else if (scrollable && scrollable.scrollTop === 0) {
      e.preventDefault();
    }
    // Si scrollable.scrollTop > 0, dejar pasar (el usuario está scrolleando hacia arriba)
  }
}, { passive: false });

// Interceptar Ctrl+R / F5 en desktop → recargar datos sin perder sesión
document.addEventListener('keydown', (e) => {
  const isRefresh = e.key === 'F5' || (e.ctrlKey && e.key === 'r') || (e.metaKey && e.key === 'r');
  if (!isRefresh) return;
  const inApp = !document.getElementById('login-screen') || document.getElementById('login-screen').classList.contains('hidden');
  if (!inApp) return;
  e.preventDefault();
  toast('Actualizando datos...', 'loading');
  loadData();
});

// ── Manejo del botón Back del navegador ──────────────────────
// Cada vez que se abre un panel, empujamos un estado al historial.
// Cuando el usuario presiona Back, cerramos el panel en vez de salir.
// Un estado base ("app") queda siempre en el historial para que el primer
// Back cierre el panel activo en vez de salir de la app.

const _panelStack = [];

// Empujar estado base al arrancar para "atrapar" el primer Back
function _pushBaseState() {
  history.replaceState({ lst: 'base' }, '');
}

const _origOpenPanel = openPanel;
window.openPanel = function(id) {
  history.pushState({ panel: id }, '');
  _panelStack.push(id);
  _origOpenPanel(id);
};

const _origClosePanel = closePanel;
window.closePanel = function(id) {
  // Al cerrar el panel de edición, siempre limpiar archivos capturados y labels
  if (id === 'panel-edit') {
    resetDocInputs();
  }
  if (_panelStack.length && _panelStack[_panelStack.length - 1] === id) {
    _panelStack.pop();
    // go(-1) disparará popstate, que llama closePanel de nuevo → evitar loop
    history.go(-1);
  } else {
    _origClosePanel(id);
  }
};

window.addEventListener('popstate', (e) => {
  if (_panelStack.length > 0) {
    const id = _panelStack.pop();
    _origClosePanel(id);
    // Si ya no quedan paneles, volver a empujar el estado base
    if (_panelStack.length === 0) {
      setTimeout(() => history.pushState({ lst: 'base' }, ''), 50);
    }
  } else {
    // Sin paneles: re-empujar estado base para no salir de la app
    setTimeout(() => history.pushState({ lst: 'base' }, ''), 50);
  }
});
