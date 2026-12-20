// Glass behind desktop toasts, done by Kitsune Mica (another Millennium plugin).
//
// Mica's contract: a window whose native title contains "[mica]" gets the blur when
// Mica's backend method PatchMarkedWindows runs (cheap, throttled to once per 250 ms,
// call again after a resize or move). Unmarked toast windows are never patched.
// In-game toasts are drawn inside the game overlay, so only desktop toasts can blur.

import { dlog, errText } from './state';

export const MICA_MARKER = '[mica]';

// null until the first call answers: true when Mica's method exists and ran.
let micaOk: boolean | null = null;
const listeners = new Set<(ok: boolean | null) => void>();

export const micaStatus = (): boolean | null => micaOk;
export function subscribeMica(cb: (ok: boolean | null) => void): () => void {
	listeners.add(cb);
	return () => { listeners.delete(cb); };
}
function setOk(ok: boolean): void {
	if (ok === micaOk) return;
	micaOk = ok;
	listeners.forEach((cb) => { try { cb(ok); } catch (_e) { /* ignore */ } });
}

/** Ask Mica to patch every marked window now. */
export function patchMarkedWindows(): void {
	try {
		const M = (window as any).Millennium;
		if (typeof M?.callServerMethod !== 'function') { setOk(false); return; }
		Promise.resolve(M.callServerMethod('kitsune-mica', 'PatchMarkedWindows')).then(
			() => setOk(true),
			(e: unknown) => {
				if (micaOk !== false) dlog(`Kitsune Mica PatchMarkedWindows failed: ${errText(e)}`);
				setOk(false);
			},
		);
	} catch (e) {
		dlog(`Kitsune Mica call failed: ${errText(e)}`);
		setOk(false);
	}
}

/** Add the marker to a toast window's title (keeping Steam's `notificationtoasts_`
 *  prefix) and ask Mica to patch it. */
export function markForGlass(win: any): void {
	try {
		const doc = win.document;
		if (doc && String(doc.title || '').indexOf(MICA_MARKER) === -1) {
			doc.title = `${doc.title || win.name || 'notificationtoasts'} ${MICA_MARKER}`;
		}
	} catch (_e) { /* doc may not exist yet */ }
	patchMarkedWindows();
}

/** Probe once at startup so the panel can say whether the glass is available. */
export function probeMica(): void {
	patchMarkedWindows();
}
