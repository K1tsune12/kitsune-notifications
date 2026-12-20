// Settings persistence (Lua backend) with a localStorage mirror of the last good
// settings, plus the other backend calls.
//
// When the backend is not running (for example after Millennium updated itself
// while Steam stayed open, every server call fails with "plugin not running"),
// the plugin keeps using the mirrored settings instead of silently falling back
// to the defaults, and retries the backend in the background.

import { callable } from '@steambrew/client';
import { DEFAULTS, EFFECT_SLIDE, EFFECT_SLIDE_FADE, SETTINGS_VERSION, type Settings } from './config';
import { dlog, errText, state } from './state';

const loadSettingsRaw = callable<[], string>('LoadSettings');
const saveSettingsRaw = callable<[{ payload: string }], string>('SaveSettings');
const loadSoundRaw = callable<[{ payload: string }], string>('LoadSound');
const getMonitorsRaw = callable<[], string>('GetMonitors');
export const importSoundRaw = callable<[{ payload: string }], string>('ImportSound');
export const clearSoundRaw = callable<[{ payload: string }], string>('ClearSound');

const MIRROR_KEY = 'kitsune-notifications:settings';
const BACKEND_RETRY_MS = 5000;
const BACKEND_RETRY_LIMIT = 36; // 3 minutes

export const SUPPORTED_SOUND_FORMATS = 'MP3, WAV, OGG, M4A, FLAC, Opus';
const SOUND_MIME: Record<string, string> = {
	mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', opus: 'audio/ogg',
};

type Listener = (s: Settings) => void;
const listeners = new Set<Listener>();
export function subscribeSettings(cb: Listener): () => void {
	listeners.add(cb);
	return () => { listeners.delete(cb); };
}
function notify(s: Settings): void {
	listeners.forEach((cb) => { try { cb(s); } catch (_e) { /* ignore */ } });
}

// Backend reachability, shown as a warning in the settings panel.
let backendOk = true;
const backendListeners = new Set<(ok: boolean) => void>();
export const isBackendOk = (): boolean => backendOk;
export function subscribeBackend(cb: (ok: boolean) => void): () => void {
	backendListeners.add(cb);
	return () => { backendListeners.delete(cb); };
}
function setBackendOk(ok: boolean): void {
	if (ok === backendOk) return;
	backendOk = ok;
	backendListeners.forEach((cb) => { try { cb(ok); } catch (_e) { /* ignore */ } });
}

// v0.1/v0.2 stored a single `marginPx` and a `delayMs`: spread the legacy margin across
// the four directional keys and drop `delayMs`. Before settings v2, "slide" also faded;
// that look is now "slide-fade" and "slide" is a pure slide.
function migrate(stored: Record<string, any>): Partial<Settings> {
	const legacyMargin = typeof stored.marginPx === 'number' ? stored.marginPx : undefined;
	const out: Record<string, any> = { ...stored };
	for (const key of ['marginTopPx', 'marginRightPx', 'marginBottomPx', 'marginLeftPx']) {
		if (out[key] === undefined && legacyMargin !== undefined) out[key] = legacyMargin;
	}
	delete out.marginPx;
	delete out.delayMs;
	if ((typeof out.settingsVersion === 'number' ? out.settingsVersion : 1) < 2) {
		if (out.effect === EFFECT_SLIDE) out.effect = EFFECT_SLIDE_FADE;
		if (out.overlayEffect === EFFECT_SLIDE) out.overlayEffect = EFFECT_SLIDE_FADE;
	}
	out.settingsVersion = SETTINGS_VERSION;
	return out as Partial<Settings>;
}

const withDefaults = (raw: Record<string, any>): Settings => ({ ...DEFAULTS, ...migrate(raw) });

function writeMirror(s: Settings): void {
	try { localStorage.setItem(MIRROR_KEY, JSON.stringify(s)); } catch (_e) { /* best effort */ }
}

function readMirror(): Settings | null {
	try {
		const raw = localStorage.getItem(MIRROR_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw);
		return parsed && typeof parsed === 'object' ? withDefaults(parsed) : null;
	} catch (_e) {
		return null;
	}
}

async function loadFromBackend(): Promise<Settings> {
	const raw = await loadSettingsRaw();
	const parsed = JSON.parse(raw) as Record<string, any>;
	if (!parsed || typeof parsed !== 'object') throw new Error('bad settings payload');
	return withDefaults(parsed);
}

/** The settings from disk, or (backend down) the last good ones mirrored locally. */
export async function loadSettings(): Promise<Settings> {
	try {
		const s = await loadFromBackend();
		writeMirror(s);
		setBackendOk(true);
		return s;
	} catch (e) {
		setBackendOk(false);
		const mirrored = readMirror();
		// dlog needs the debug flag: take it from the mirror when that is all we have.
		if (mirrored) state.current = { ...state.current, debugMode: mirrored.debugMode };
		dlog(`LoadSettings failed (${errText(e)}); using ${mirrored ? 'the mirrored settings' : 'the defaults (no mirror yet)'}`);
		retryBackend();
		return mirrored ?? { ...DEFAULTS };
	}
}

// Settings changed while the backend was down: written to disk once it answers.
let pendingSave: Settings | null = null;
let onReloaded: ((s: Settings) => void) | null = null;
let retrying = false;

/** Called once at startup with the function that applies reloaded settings. */
export function setReloadHandler(fn: (s: Settings) => void): void {
	onReloaded = fn;
}

/** Keep asking the backend until it answers, then sync: push changes made while it
 *  was down, or hand over the settings from disk. */
export function retryBackend(attempt = 0): void {
	if (retrying && attempt === 0) return;
	retrying = true;
	setTimeout(async () => {
		try {
			let s: Settings;
			if (pendingSave) {
				s = pendingSave;
				const res = JSON.parse(await saveSettingsRaw({ payload: JSON.stringify(s) }));
				if (res && res.success === false) throw new Error(res.error || 'save failed');
				pendingSave = null;
			} else {
				s = await loadFromBackend();
			}
			writeMirror(s);
			setBackendOk(true);
			retrying = false;
			dlog('backend reachable again; settings synced with disk');
			onReloaded?.(s);
			notify(s);
		} catch (_e) {
			if (attempt + 1 < BACKEND_RETRY_LIMIT) retryBackend(attempt + 1);
			else retrying = false;
		}
	}, BACKEND_RETRY_MS);
}

/** Save, mirror and live-apply. When the backend is down the change still applies
 *  (and is mirrored) for this session, and is written once the backend answers. */
export async function saveSettings(s: Settings): Promise<void> {
	writeMirror(s);
	notify(s);
	try {
		const res = JSON.parse(await saveSettingsRaw({ payload: JSON.stringify(s) }));
		if (res && res.success === false) throw new Error(res.error || 'save failed');
		pendingSave = null;
		setBackendOk(true);
	} catch (e) {
		pendingSave = s;
		setBackendOk(false);
		dlog(`SaveSettings failed: ${errText(e)}`);
		retryBackend();
	}
}

export interface MonitorRect { left: number; top: number; width: number; height: number; }

/** The physical monitor list from the native backend. */
export async function fetchMonitors(): Promise<any[]> {
	try {
		const r = JSON.parse(await getMonitorsRaw());
		return Array.isArray(r.monitors) ? r.monitors : [];
	} catch (_e) { return []; }
}

// The last monitor list the backend gave, shared by the toast code and the panel.
let monitorCache: any[] = [];
const monitorListeners = new Set<(mons: any[]) => void>();
export const currentMonitors = (): any[] => monitorCache;
export function subscribeMonitors(cb: (mons: any[]) => void): () => void {
	monitorListeners.add(cb);
	return () => { monitorListeners.delete(cb); };
}
/** Ask the backend for the monitors again; listeners hear about a non-empty answer. */
export async function refreshMonitorList(): Promise<any[]> {
	const mons = await fetchMonitors();
	if (mons.length) {
		monitorCache = mons;
		monitorListeners.forEach((cb) => { try { cb(mons); } catch (_e) { /* ignore */ } });
	}
	return mons;
}

/** MoveTo uses logical (CSS) pixels, so convert the physical work area by the monitor's DPI scale. */
export function monitorLogicalRect(m: any): MonitorRect {
	const scale = (m.dpi || 96) / 96;
	return {
		left: Math.round(m.workLeft / scale),
		top: Math.round(m.workTop / scale),
		width: Math.round((m.workRight - m.workLeft) / scale),
		height: Math.round((m.workBottom - m.workTop) / scale),
	};
}

const soundMime = (ext: string): string => SOUND_MIME[ext] || 'audio/mpeg';

/** Reads the stored file from disk each time so a replaced sound is never stale. */
export async function getSoundDataUri(category: string): Promise<string | null> {
	try {
		const r = JSON.parse(await loadSoundRaw({ payload: JSON.stringify({ category }) }));
		if (r.found && r.data) return `data:${soundMime(r.ext)};base64,${r.data}`;
	} catch (_e) { /* backend down or file gone */ }
	return null;
}
