// Appels à l'API Windows (user32, kernel32, dwmapi) via koffi.
// Toutes les coordonnées sont en pixels physiques : le processus Electron est
// "per-monitor DPI aware", donc ces valeurs sont justes sur les deux écrans,
// quelle que soit leur mise à l'échelle (125 % / 150 %).

const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const kernel32 = koffi.load('kernel32.dll');
const dwmapi = koffi.load('dwmapi.dll');

const HANDLE = koffi.pointer('HANDLE', koffi.opaque());
koffi.alias('HWND', HANDLE);
koffi.alias('HMONITOR', HANDLE);

const POINT = koffi.struct('POINT', { x: 'int32', y: 'int32' });
const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
const MONITORINFO = koffi.struct('MONITORINFO', {
  cbSize: 'uint32',
  rcMonitor: RECT,
  rcWork: RECT,
  dwFlags: 'uint32',
});

const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)');

const api = {
  EnumWindows: user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)'),
  GetWindowThreadProcessId: user32.func('uint32 __stdcall GetWindowThreadProcessId(HWND hWnd, _Out_ uint32 *pid)'),
  IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(HWND hWnd)'),
  IsIconic: user32.func('bool __stdcall IsIconic(HWND hWnd)'),
  IsZoomed: user32.func('bool __stdcall IsZoomed(HWND hWnd)'),
  GetWindow: user32.func('HWND __stdcall GetWindow(HWND hWnd, uint32 cmd)'),
  GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(HWND hWnd)'),
  GetWindowTextW: user32.func('int __stdcall GetWindowTextW(HWND hWnd, _Out_ uint8_t *buf, int max)'),
  keybd_event: user32.func('void __stdcall keybd_event(uint8 vk, uint8 scan, uint32 flags, uintptr_t extra)'),
  GetWindowRect: user32.func('bool __stdcall GetWindowRect(HWND hWnd, _Out_ RECT *rect)'),
  ShowWindow: user32.func('bool __stdcall ShowWindow(HWND hWnd, int cmd)'),
  SetWindowPos: user32.func('bool __stdcall SetWindowPos(HWND hWnd, intptr_t after, int x, int y, int cx, int cy, uint32 flags)'),
  SetForegroundWindow: user32.func('bool __stdcall SetForegroundWindow(HWND hWnd)'),
  GetCursorPos: user32.func('bool __stdcall GetCursorPos(_Out_ POINT *pt)'),
  GetForegroundWindow: user32.func('HWND __stdcall GetForegroundWindow()'),
  WindowFromPoint: user32.func('HWND __stdcall WindowFromPoint(POINT pt)'),
  GetAncestor: user32.func('HWND __stdcall GetAncestor(HWND hWnd, uint32 flags)'),
  GetClassNameW: user32.func('int __stdcall GetClassNameW(HWND hWnd, _Out_ uint8_t *buf, int max)'),
  IsWindow: user32.func('bool __stdcall IsWindow(HWND hWnd)'),
  GetAsyncKeyState: user32.func('int16 __stdcall GetAsyncKeyState(int vKey)'),
  MonitorFromPoint: user32.func('HMONITOR __stdcall MonitorFromPoint(POINT pt, uint32 flags)'),
  GetMonitorInfoW: user32.func('bool __stdcall GetMonitorInfoW(HMONITOR mon, _Inout_ MONITORINFO *info)'),
  OpenProcess: kernel32.func('HANDLE __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
  QueryFullProcessImageNameW: kernel32.func('bool __stdcall QueryFullProcessImageNameW(HANDLE proc, uint32 flags, _Out_ uint8_t *buf, _Inout_ uint32 *size)'),
  CloseHandle: kernel32.func('bool __stdcall CloseHandle(HANDLE h)'),
  DwmGetWindowAttribute: dwmapi.func('int32 __stdcall DwmGetWindowAttribute(HWND hWnd, uint32 attr, _Out_ RECT *value, uint32 size)'),
};

const GW_OWNER = 4;
const SW_RESTORE = 9;
const SW_MINIMIZE = 6;
const GA_ROOTOWNER = 3;
const HWND_TOPMOST = -1;
const HWND_NOTOPMOST = -2;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const SWP_SHOWWINDOW = 0x0040;
const MONITOR_DEFAULTTONEAREST = 2;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const VK_LBUTTON = 0x01;

function cheminProcessus(pid) {
  const h = api.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
  if (!h) return null; // processus protégé ou lancé en administrateur
  try {
    const buf = Buffer.alloc(2048);
    const taille = [1024];
    if (!api.QueryFullProcessImageNameW(h, 0, buf, taille)) return null;
    return buf.toString('utf16le', 0, taille[0] * 2);
  } finally {
    api.CloseHandle(h);
  }
}

// Fenêtres principales (visibles, sans propriétaire, avec un titre) d'un exécutable,
// dans l'ordre d'empilement : la première est la plus récemment au premier plan.
function trouverFenetres(cheminExe) {
  const cible = cheminExe.toLowerCase();
  const cacheChemins = new Map();
  const resultat = [];
  api.EnumWindows((hwnd) => {
    if (!api.IsWindowVisible(hwnd)) return true;
    if (api.GetWindow(hwnd, GW_OWNER)) return true;
    if (api.GetWindowTextLengthW(hwnd) === 0) return true;
    const pid = [0];
    api.GetWindowThreadProcessId(hwnd, pid);
    if (!cacheChemins.has(pid[0])) cacheChemins.set(pid[0], cheminProcessus(pid[0]));
    const chemin = cacheChemins.get(pid[0]);
    if (chemin && chemin.toLowerCase() === cible) resultat.push(hwnd);
    return true;
  }, 0);
  return resultat;
}

// Les poignées de fenêtre renvoyées par koffi sont des objets : pour les comparer,
// on compare leur adresse.
function memeFenetre(a, b) {
  return Boolean(a && b) && koffi.address(a) === koffi.address(b);
}

function processusDe(hwnd) {
  const pid = [0];
  api.GetWindowThreadProcessId(hwnd, pid);
  return pid[0];
}

function cheminFenetre(hwnd) {
  return hwnd ? cheminProcessus(processusDe(hwnd)) : null;
}

function fenetreAuPremierPlan() {
  return api.GetForegroundWindow();
}

// Fenêtre principale visible à un point de l'écran (en pixels physiques).
function fenetreSous(pt) {
  const h = api.WindowFromPoint(pt);
  return h ? api.GetAncestor(h, GA_ROOTOWNER) : null;
}

function classeFenetre(hwnd) {
  const buf = Buffer.alloc(512);
  const n = api.GetClassNameW(hwnd, buf, 256);
  return buf.toString('utf16le', 0, n * 2);
}

// Le Bureau est une fenêtre de l'Explorateur de classe Progman ou WorkerW.
function estBureau(hwnd) {
  const c = classeFenetre(hwnd);
  return c === 'Progman' || c === 'WorkerW';
}

function existe(hwnd) {
  return Boolean(hwnd) && api.IsWindow(hwnd);
}

function reduire(hwnd) {
  api.ShowWindow(hwnd, SW_MINIMIZE);
}

function positionCurseur() {
  const pt = {};
  api.GetCursorPos(pt);
  return { x: pt.x, y: pt.y };
}

function boutonGaucheEnfonce() {
  return (api.GetAsyncKeyState(VK_LBUTTON) & 0x8000) !== 0;
}

function zoneTravailSous(pt) {
  const mon = api.MonitorFromPoint(pt, MONITOR_DEFAULTTONEAREST);
  const info = { cbSize: koffi.sizeof(MONITORINFO) };
  api.GetMonitorInfoW(mon, info);
  return info.rcWork;
}

// Sous Windows 11, le rectangle d'une fenêtre inclut des bordures invisibles
// (zone de redimensionnement). On les mesure pour coller la partie visible au bord.
function bordsInvisibles(hwnd) {
  const r = {};
  api.GetWindowRect(hwnd, r);
  const v = {};
  if (api.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, v, koffi.sizeof(RECT)) !== 0) {
    return { gauche: 0, haut: 0, droite: 0, bas: 0, rect: r };
  }
  return {
    gauche: v.left - r.left,
    haut: v.top - r.top,
    droite: r.right - v.right,
    bas: r.bottom - v.bottom,
    rect: r,
  };
}

// Ramène la fenêtre au-dessus des autres et la place contre le bord, à hauteur du curseur.
function amenerSousCurseur(hwnd, bord) {
  const curseur = positionCurseur();
  const zone = zoneTravailSous(curseur);
  const largeurZone = zone.right - zone.left;
  const hauteurZone = zone.bottom - zone.top;

  if (api.IsIconic(hwnd) || api.IsZoomed(hwnd)) api.ShowWindow(hwnd, SW_RESTORE);

  const b = bordsInvisibles(hwnd);
  let w = b.rect.right - b.rect.left;
  let h = b.rect.bottom - b.rect.top;
  w = Math.min(w, Math.round(largeurZone * 0.8));
  h = Math.min(h, Math.round(hauteurZone * 0.85));

  let x;
  let y;
  if (bord === 'gauche') {
    x = zone.left - b.gauche;
    y = curseur.y - Math.round(h / 2);
  } else if (bord === 'droite') {
    x = zone.right - w + b.droite;
    y = curseur.y - Math.round(h / 2);
  } else { // haut
    x = curseur.x - Math.round(w / 2);
    y = zone.top - b.haut;
  }
  if (bord !== 'haut') y = Math.max(zone.top - b.haut, Math.min(y, zone.bottom - h + b.bas));
  if (bord === 'haut') x = Math.max(zone.left - b.gauche, Math.min(x, zone.right - w + b.droite));

  // Passer en "toujours au-dessus" puis le retirer : la fenêtre se retrouve en tête
  // de l'empilement sans avoir besoin du focus, que Windows refuse souvent.
  api.SetWindowPos(hwnd, HWND_TOPMOST, x, y, w, h, SWP_SHOWWINDOW | SWP_NOACTIVATE);
  api.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  const focus = api.SetForegroundWindow(hwnd);

  return { x, y, w, h, curseur, focus };
}

// Ramène la fenêtre au premier plan, agrandie (plein écran) sur l'écran du curseur.
const SW_MAXIMIZE = 3;
function amenerEnPleinEcran(hwnd) {
  const curseur = positionCurseur();
  const zone = zoneTravailSous(curseur);
  if (api.IsIconic(hwnd)) api.ShowWindow(hwnd, SW_RESTORE);

  // Déjà agrandie sur le bon écran : rien à déplacer. Sinon on la restaure, on la pose sur cet
  // écran, puis on l'agrandit (une fenêtre agrandie ne peut pas changer d'écran directement).
  const r = {};
  api.GetWindowRect(hwnd, r);
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  const surCetEcran = cx >= zone.left && cx < zone.right && cy >= zone.top && cy < zone.bottom;
  if (!(api.IsZoomed(hwnd) && surCetEcran)) {
    if (api.IsZoomed(hwnd)) api.ShowWindow(hwnd, SW_RESTORE);
    const w = Math.min(r.right - r.left, zone.right - zone.left);
    const h = Math.min(r.bottom - r.top, zone.bottom - zone.top);
    api.SetWindowPos(hwnd, 0, zone.left, zone.top, w, h, SWP_NOACTIVATE | 0x0004 /* SWP_NOZORDER */);
    api.ShowWindow(hwnd, SW_MAXIMIZE);
  }
  api.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW | SWP_NOACTIVATE);
  api.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
  const focus = api.SetForegroundWindow(hwnd);
  return { x: zone.left, y: zone.top, w: zone.right - zone.left, h: zone.bottom - zone.top, curseur, focus };
}

// Exécutables des fenêtres d'application ouvertes (visibles, avec un titre), du plus récent au plus ancien.
function applicationsOuvertes() {
  const vus = new Set();
  const cacheChemins = new Map();
  api.EnumWindows((hwnd) => {
    if (!api.IsWindowVisible(hwnd) || api.GetWindow(hwnd, GW_OWNER) || api.GetWindowTextLengthW(hwnd) === 0) return true;
    const pid = [0];
    api.GetWindowThreadProcessId(hwnd, pid);
    if (!cacheChemins.has(pid[0])) cacheChemins.set(pid[0], cheminProcessus(pid[0]));
    const chemin = cacheChemins.get(pid[0]);
    if (chemin) vus.add(chemin);
    return true;
  }, 0);
  return [...vus];
}

// ---- Musique : touches média et titre de la fenêtre ----
// Les touches média de Windows pilotent l'application de musique qui joue (Spotify, Deezer, navigateur…).
const TOUCHES_MEDIA = { suivant: 0xB0, precedent: 0xB1, lecture: 0xB3 };
const KEYEVENTF_EXTENDEDKEY = 0x1, KEYEVENTF_KEYUP = 0x2;
function toucheMedia(action) {
  const vk = TOUCHES_MEDIA[action];
  if (!vk) return false;
  api.keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY, 0);
  api.keybd_event(vk, 0, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP, 0);
  return true;
}
function titreFenetre(hwnd) {
  const n = api.GetWindowTextLengthW(hwnd);
  if (!n) return '';
  const buf = Buffer.alloc((n + 1) * 2);
  const lu = api.GetWindowTextW(hwnd, buf, n + 1);
  return buf.toString('utf16le', 0, lu * 2);
}
// Fenêtres d'un exécutable ; à défaut, celles d'un exécutable du même nom (un raccourci du Microsoft
// Store comme …\WindowsApps\Spotify.exe lance en réalité un Spotify.exe rangé ailleurs)
function fenetresDe(cheminExe) {
  const f = trouverFenetres(cheminExe);
  if (f.length) return f;
  const nomDe = (c) => c.slice(Math.max(c.lastIndexOf('\\'), c.lastIndexOf('/')) + 1).toLowerCase();
  const nom = nomDe(cheminExe);
  // raccourcis du Store dont le vrai programme porte un autre nom
  const EQUIVALENTS = { 'mediaplayer.exe': ['microsoft.media.player.exe'] };
  const noms = new Set([nom, ...(EQUIVALENTS[nom] || [])]);
  const resultat = [];
  const cache = new Map();
  api.EnumWindows((hwnd) => {
    if (!api.IsWindowVisible(hwnd) || api.GetWindow(hwnd, GW_OWNER) || api.GetWindowTextLengthW(hwnd) === 0) return true;
    const pid = [0];
    api.GetWindowThreadProcessId(hwnd, pid);
    if (!cache.has(pid[0])) cache.set(pid[0], cheminProcessus(pid[0]));
    const c = cache.get(pid[0]);
    if (c && noms.has(nomDe(c))) resultat.push(hwnd);
    return true;
  }, 0);
  return resultat;
}
// Titres des fenêtres principales d'un exécutable (la plus récente d'abord)
function titresDe(cheminExe) {
  return fenetresDe(cheminExe).map(titreFenetre).filter(Boolean);
}
// Ramène devant la fenêtre principale d'un exécutable ; faux s'il n'en a pas d'ouverte
function ramenerDevant(cheminExe) {
  const h = fenetresDe(cheminExe)[0];
  if (!h) return false;
  if (api.IsIconic(h)) api.ShowWindow(h, 9); // SW_RESTORE
  api.SetForegroundWindow(h);
  return true;
}

// ---- Barres d'application (comme la barre des tâches) : réserver un bord de l'écran ----
// Windows retire la bande réservée de la zone de travail : les fenêtres agrandies s'arrêtent à côté.
const shell32 = koffi.load('shell32.dll');
const APPBARDATA = koffi.struct('APPBARDATA', { cbSize: 'uint32', hWnd: 'HWND', uCallbackMessage: 'uint32', uEdge: 'uint32', rc: RECT, lParam: 'intptr_t' });
const SHAppBarMessage = shell32.func('uintptr_t __stdcall SHAppBarMessage(uint32 msg, _Inout_ APPBARDATA *data)');
const ABM_NEW = 0, ABM_REMOVE = 1, ABM_QUERYPOS = 2, ABM_SETPOS = 3;
const COTES = { gauche: 0, haut: 1, droite: 2, bas: 3 };

// `poignee` : getNativeWindowHandle() d'Electron. `ecran` : rectangle de l'écran en pixels physiques.
// Renvoie la réservation (à garder pour la libérer) ; c'est à l'appelant de placer la fenêtre dessus.
function reserverBord(poignee, bord, ecran, epaisseur) {
  const hwnd = koffi.decode(poignee, 'HWND');
  const abd = { cbSize: koffi.sizeof(APPBARDATA), hWnd: hwnd, uCallbackMessage: 0x8001, uEdge: COTES[bord], lParam: 0,
                rc: { left: ecran.x, top: ecran.y, right: ecran.x + ecran.width, bottom: ecran.y + ecran.height } };
  if (!SHAppBarMessage(ABM_NEW, abd)) return null;
  const ajuster = () => {
    if (bord === 'gauche') abd.rc.right = abd.rc.left + epaisseur;
    else if (bord === 'droite') abd.rc.left = abd.rc.right - epaisseur;
    else if (bord === 'haut') abd.rc.bottom = abd.rc.top + epaisseur;
    else abd.rc.top = abd.rc.bottom - epaisseur;
  };
  ajuster();
  SHAppBarMessage(ABM_QUERYPOS, abd);                          // Windows peut décaler (autres barres)
  ajuster();
  SHAppBarMessage(ABM_SETPOS, abd);
  return abd;
}
function libererBord(abd) {
  if (abd) try { SHAppBarMessage(ABM_REMOVE, abd); } catch (_) { /* déjà libérée */ }
}

module.exports = {
  toucheMedia,
  titresDe,
  ramenerDevant,
  reserverBord,
  libererBord,
  trouverFenetres,
  amenerSousCurseur,
  amenerEnPleinEcran,
  applicationsOuvertes,
  positionCurseur,
  boutonGaucheEnfonce,
  zoneTravailSous,
  cheminProcessus,
  cheminFenetre,
  processusDe,
  memeFenetre,
  fenetreAuPremierPlan,
  fenetreSous,
  classeFenetre,
  estBureau,
  existe,
  reduire,
};
