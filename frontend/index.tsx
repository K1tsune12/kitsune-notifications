import { definePlugin, IconsModule } from '@steambrew/client';
import {
	EFFECT_BOUNCE,
	EFFECT_FADE,
	EFFECT_SCALE,
	EFFECT_SLIDE,
	POSITION_BOTTOM_LEFT,
	POSITION_BOTTOM_RIGHT,
	POSITION_TOP_LEFT,
	POSITION_TOP_RIGHT,
	type Settings,
	SLIDE_DOWN,
	SLIDE_LEFT,
	SLIDE_RIGHT,
	SLIDE_UP,
} from './config';
import { alive, onTeardown, patchMethod, teardownAll } from './hooks';
import { initLanguage } from './i18n';
import { MICA_MARKER, markForGlass, micaStatus, patchMarkedWindows, probeMica } from './mica';
import { sendTestNotification } from './testToast';
import { SettingsPanel } from './Settings';
import { installSoundHooks, reloadSounds } from './sound';
import { dlog, errText, isInGame, state, useOverlayProfile } from './state';
import { loadSettings, monitorLogicalRect, type MonitorRect, refreshMonitorList, setReloadHandler, subscribeMonitors, subscribeSettings } from './store';
import { version as PLUGIN_VERSION } from '../package.json';

// Toast popups: Steam creates one hidden window per toast, named
// `notificationtoasts_<id>_desktop` (desktop) or `notificationtoasts_uid<appid>-<id>`
// (in-game), shows it with ShowWindow and then drives it every animation frame with
// popup.SteamClient.Window.MoveTo(x, y, dpi). We hook that window's MoveTo so every
// move lands on our corner, and run our own entry/exit animation around Steam's
// real toast lifetime.

// A reloaded copy of the plugin first undoes the old copy's hooks.
try { (window as any).__kitsuneNotifications?.teardown?.(); } catch (_e) { /* old copy gone */ }

const TOAST_NAME_RE = /^notificationtoasts_(?:uid(\d+)-)?(\d+)/;

// Steam's toast timing (steamui ToastManager): 300 ms fade-in after ShowWindow, the
// notification's nToastDurationMS (5000 by default) on screen, 300 ms fade-out, then
// HideWindow and the window closes.
const STEAM_FADE_IN_MS = 300;
const STEAM_FADE_OUT_MS = 300;
const STEAM_DEFAULT_TOAST_MS = 5000;

const TOAST_W_FALLBACK = 283;
const TOAST_H_FALLBACK = 105;
const CASCADE_GAP = 6;
const MAX_SLOTS = 16;
const OFF_SCREEN_BUFFER = 50;
const HOOK_RETRY_LIMIT = 60;
const HOOK_RETRY_MS = 500;
const DOC_READY_RETRY_LIMIT = 20;
const DOC_READY_RETRY_MS = 25;
const FRAME_FALLBACK_MS = 16;
const SHOW_FALLBACK_MS = 3000;
const RESOLVED_POLL_MS = 50;
const POPPED_TTL_MS = 120000;

// --- slots (cascade stacking) ------------------------------------------------------------

const slots: (string | null)[] = new Array(MAX_SLOTS).fill(null);

function claimSlot(name: string): number {
	for (let i = 0; i < MAX_SLOTS; i++) {
		if (slots[i] === null) { slots[i] = name; return i; }
	}
	return 0;
}

function releaseSlot(name: string): void {
	for (let i = 0; i < MAX_SLOTS; i++) {
		if (slots[i] === name) { slots[i] = null; return; }
	}
}

// --- active profile ----------------------------------------------------------------------

const activePosition = (s: Settings): number => (useOverlayProfile(s) ? s.overlayPosition : s.position);
const activeEffect = (s: Settings): string => (useOverlayProfile(s) ? s.overlayEffect : s.effect);
const activeSlideDirection = (s: Settings): string => (useOverlayProfile(s) ? s.overlaySlideDirection : s.slideDirection);
const activeMonitorIndex = (s: Settings): number => (useOverlayProfile(s) ? s.overlayMonitorIndex : s.monitorIndex);
const animMs = (s: Settings): number => Math.max(50, Math.min(2000, Number(s.animDurationMs) || 320));

function activeMargins(s: Settings): { mt: number; mr: number; mb: number; ml: number } {
	if (useOverlayProfile(s)) {
		return { mt: s.overlayMarginTopPx, mr: s.overlayMarginRightPx, mb: s.overlayMarginBottomPx, ml: s.overlayMarginLeftPx };
	}
	return { mt: s.marginTopPx, mr: s.marginRightPx, mb: s.marginBottomPx, ml: s.marginLeftPx };
}

// --- monitors ----------------------------------------------------------------------------

// Logical monitor rects, enumerated at startup and again from the panel's Refresh button
// (a native call; it is not run on its own while a game may be changing display mode).
let monitorsLogical: MonitorRect[] = [];
// Full monitor rects in physical pixels plus each monitor's scale (1.0 = 100 %).
let monitorsPhys: (MonitorRect & { scale: number; primary: boolean })[] = [];

function applyMonitors(mons: any[]): void {
	monitorsLogical = mons.map(monitorLogicalRect);
	monitorsPhys = mons.map((m: any) => ({
		left: m.left, top: m.top, width: m.right - m.left, height: m.bottom - m.top, scale: (m.dpi || 96) / 96, primary: !!m.primary,
	}));
	dlog(`monitors: ${monitorsPhys.map((m) => `${m.width}x${m.height}@${m.left},${m.top} x${m.scale}`).join(', ')}`);
}
onTeardown(subscribeMonitors((mons) => { if (alive()) applyMonitors(mons); }));
// The backend may still be starting when the plugin loads (GetMonitors then fails and
// comes back empty), so retry until it answers; a chosen monitor is ignored meanwhile.
let monitorRetry: ReturnType<typeof setTimeout> | null = null;
function refreshMonitors(triesLeft = 30): void {
	if (monitorRetry) { clearTimeout(monitorRetry); monitorRetry = null; }
	refreshMonitorList().then((mons) => {
		if (!alive()) return;
		// A non-empty list reaches applyMonitors through the subscription.
		if (mons.length === 0 && triesLeft > 0) monitorRetry = setTimeout(() => refreshMonitors(triesLeft - 1), 2000);
	}).catch(() => {});
}
onTeardown(() => { if (monitorRetry) clearTimeout(monitorRetry); });

/** Scale of the monitor chosen for desktop toasts, or null (automatic / in-game).
 *  Steam passes its primary monitor's scale with every move and resize, which makes a
 *  toast on a monitor with another scale too big and misplaced; Steam's browser is
 *  per-monitor DPI aware, so passing that monitor's own scale renders it correctly. */
function chosenMonitorScale(settings: Settings, inOverlay: boolean): number | null {
	if (inOverlay) return null;
	const idx = activeMonitorIndex(settings);
	return idx >= 0 && monitorsPhys[idx] ? monitorsPhys[idx].scale : null;
}

// The DPI Steam passes to MoveTo for desktop toasts (its default monitor's scale), used
// until a popup's own MoveTo call tells us the real value.
let defaultDpi: number | null = null;
function refreshDefaultDpi(): void {
	try {
		(window as any).SteamClient?.Window?.GetDefaultMonitorDimensions?.()
			.then((d: any) => { if (typeof d?.flHorizontalScale === 'number' && d.flHorizontalScale > 0) defaultDpi = d.flHorizontalScale; })
			.catch(() => {});
	} catch (_e) { /* optional */ }
}

/** Work area used for positioning: the chosen monitor, or the toast's current screen.
 *  Toasts inside the game overlay always use the overlay's own surface (the game's
 *  screen): monitor coordinates mean nothing there. */
function activeMonitorRect(win: any, settings: Settings): MonitorRect {
	const idx = activeMonitorIndex(settings);
	const inOverlay = TOAST_NAME_RE.exec(String(win?.name || ''))?.[1] !== undefined;
	if (!inOverlay && idx >= 0 && monitorsLogical[idx]) return monitorsLogical[idx];
	const s = win.screen || {};
	return { left: s.availLeft || 0, top: s.availTop || 0, width: s.availWidth || 1920, height: s.availHeight || 1080 };
}

const rectsOverlapV = (a: MonitorRect, b: MonitorRect): boolean => a.top < b.top + b.height && a.top + a.height > b.top;
const rectsOverlapH = (a: MonitorRect, b: MonitorRect): boolean => a.left < b.left + b.width && a.left + a.width > b.left;

/** Whether another monitor sits immediately beyond `rect` (logical, at `scale`) in
 *  direction `dir`. Compared in physical pixels: logical rects of monitors with
 *  different scales do not line up. */
function hasNeighbor(rect: MonitorRect, dir: string, scale: number): boolean {
	const T = 12;
	const k = scale > 0 ? scale : 1;
	const r = { left: rect.left * k, top: rect.top * k, width: rect.width * k, height: rect.height * k };
	const cx = r.left + r.width / 2;
	const cy = r.top + r.height / 2;
	for (const m of monitorsPhys) {
		// Skip the monitor the rect is on.
		if (cx >= m.left && cx < m.left + m.width && cy >= m.top && cy < m.top + m.height) continue;
		if (dir === SLIDE_RIGHT && m.left >= r.left + r.width - T && rectsOverlapV(m, r)) return true;
		if (dir === SLIDE_LEFT && m.left + m.width <= r.left + T && rectsOverlapV(m, r)) return true;
		if (dir === SLIDE_DOWN && m.top >= r.top + r.height - T && rectsOverlapH(m, r)) return true;
		if (dir === SLIDE_UP && m.top + m.height <= r.top + T && rectsOverlapH(m, r)) return true;
	}
	return false;
}

interface Size { w: number; h: number; }

/** The toast's size: what Steam last asked for with ResizeTo (it moves first and
 *  resizes right after, so a new window still measures 1x1 on its first move), else
 *  the window's own size. */
function toastSize(win: any, known: Size): Size {
	const ow = win.outerWidth >= 50 ? win.outerWidth : 0;
	const oh = win.outerHeight >= 20 ? win.outerHeight : 0;
	return { w: known.w || ow || TOAST_W_FALLBACK, h: known.h || oh || TOAST_H_FALLBACK };
}

function computeTargetXY(win: any, settings: Settings, slot: number, size: Size, rect?: MonitorRect): { x: number; y: number } {
	const r = rect ?? activeMonitorRect(win, settings);
	const { w, h } = size;
	const cascadeStep = h + CASCADE_GAP;
	const { mt, mr, mb, ml } = activeMargins(settings);

	let x: number;
	let y: number;
	switch (activePosition(settings)) {
		case POSITION_TOP_RIGHT:
			x = r.left + r.width - w - mr; y = r.top + mt + slot * cascadeStep; break;
		case POSITION_TOP_LEFT:
			x = r.left + ml; y = r.top + mt + slot * cascadeStep; break;
		case POSITION_BOTTOM_LEFT:
			x = r.left + ml; y = r.top + r.height - h - mb - slot * cascadeStep; break;
		case POSITION_BOTTOM_RIGHT:
		default:
			x = r.left + r.width - w - mr; y = r.top + r.height - h - mb - slot * cascadeStep;
	}
	// Keep the toast fully within the chosen monitor so it never lands off-screen.
	x = Math.max(r.left, Math.min(x, r.left + r.width - w));
	y = Math.max(r.top, Math.min(y, r.top + r.height - h));
	return { x, y };
}

// --- animation CSS -----------------------------------------------------------------------

/** The direction a travelling effect uses: explicit, or (auto) away from the corner. */
function resolvedDirection(position: number, direction: string): string {
	if (direction === SLIDE_UP || direction === SLIDE_DOWN || direction === SLIDE_LEFT || direction === SLIDE_RIGHT) return direction;
	return position === POSITION_TOP_RIGHT || position === POSITION_TOP_LEFT ? SLIDE_UP : SLIDE_DOWN;
}

function offTransform(dir: string): string {
	switch (dir) {
		case SLIDE_UP: return 'translateY(-110%)';
		case SLIDE_DOWN: return 'translateY(110%)';
		case SLIDE_LEFT: return 'translateX(-110%)';
		default: return 'translateX(110%)';
	}
}

/** Fade and Scale animate in place; the travelling effects move the OS window too. */
const effectMovesWindow = (effect: string): boolean => effect !== EFFECT_FADE && effect !== EFFECT_SCALE;

function cornerOrigin(position: number): string {
	switch (position) {
		case POSITION_TOP_RIGHT: return 'top right';
		case POSITION_TOP_LEFT: return 'top left';
		case POSITION_BOTTOM_LEFT: return 'bottom left';
		default: return 'bottom right';
	}
}

interface Keyframes { from: string; to: string; inEasing: string; outEasing: string; origin: string; }

function keyframesFor(effect: string, position: number, direction: string): Keyframes {
	const off = offTransform(resolvedDirection(position, direction));
	switch (effect) {
		case EFFECT_FADE:
			return { from: 'opacity: 0;', to: 'opacity: 1;', inEasing: 'ease-out', outEasing: 'ease-in', origin: 'center' };
		case EFFECT_SCALE:
			// Pronounced zoom with overshoot so it reads apart from Fade.
			return {
				from: 'transform: scale(0.6); opacity: 0;', to: 'transform: scale(1); opacity: 1;',
				inEasing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', outEasing: 'cubic-bezier(0.5, 0, 0.75, 0)', origin: cornerOrigin(position),
			};
		case EFFECT_BOUNCE:
			return {
				from: `transform: ${off}; opacity: 0;`, to: 'transform: none; opacity: 1;',
				inEasing: 'cubic-bezier(0.34, 1.56, 0.64, 1)', outEasing: 'cubic-bezier(0.4, 0, 0.6, 1)', origin: 'center',
			};
		case EFFECT_SLIDE:
			return {
				from: `transform: ${off};`, to: 'transform: none;',
				inEasing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', outEasing: 'cubic-bezier(0.4, 0, 0.6, 1)', origin: 'center',
			};
		default: // EFFECT_SLIDE_FADE
			return {
				from: `transform: ${off}; opacity: 0;`, to: 'transform: none; opacity: 1;',
				inEasing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', outEasing: 'cubic-bezier(0.4, 0, 0.6, 1)', origin: 'center',
			};
	}
}

const STYLE_ATTR = 'data-kitsune';
const CARD_ATTR = 'data-kitsune-card';

const clamp = (v: unknown, lo: number, hi: number, dflt: number): number => {
	const n = Number(v);
	return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt;
};

/** Custom background: Steam's own toast card gradient (#23262e -> #0e141b) redone in
 *  the chosen colour and opacity. */
function backgroundCss(s: Settings): string {
	if (!s.bgCustom) return '';
	const h = clamp(s.bgH, 0, 360, 211);
	const sat = clamp(s.bgS, 0, 100, 32);
	const l = clamp(s.bgL, 0, 100, 8);
	const a = clamp(s.bgOpacity, 0, 100, 70) / 100;
	const light = Math.min(100, l + 8);
	// Steam's card is body > #popup_target > div; the selector needs no JS timing (the
	// tag is kept for markup that differs).
	return `#popup_target > div:first-child, [${CARD_ATTR}] { background: radial-gradient(155.42% 100% at 0 0, hsla(${h}, ${sat}%, ${light}%, ${a}) 0%, hsla(${h}, ${sat}%, ${l}%, ${a}) 100%) !important; }`;
}

/** Mark Steam's toast card (the first element under body with a gradient background),
 *  so the background rule needs none of Steam's hashed class names. */
function tagCard(win: any): boolean {
	const doc = win.document;
	if (!doc?.body) return false;
	if (doc.querySelector(`[${CARD_ATTR}]`)) return true;
	const queue: [Element, number][] = Array.from(doc.body.children as HTMLCollection).map((e) => [e, 1] as [Element, number]);
	while (queue.length) {
		const [el, depth] = queue.shift()!;
		try {
			const bi: string = win.getComputedStyle(el).backgroundImage || '';
			if (bi.indexOf('gradient') !== -1) { el.setAttribute(CARD_ATTR, '1'); return true; }
		} catch (_e) { /* detached */ }
		if (depth < 4) for (const c of Array.from(el.children)) queue.push([c, depth + 1]);
	}
	// Steam's toast stylesheet can load after the card exists, so the gradient is not
	// computed yet: fall back to the card's place in Steam's toast markup (body > div > div).
	const card = doc.body.firstElementChild?.firstElementChild;
	if (card && card.childElementCount > 0) { card.setAttribute(CARD_ATTR, '1'); return true; }
	return false;
}

/** The entry runs once `kitsune-in` is added (when Steam shows the window), the exit
 *  with `kitsune-exiting`. Targets html (not body) so the whole document animates
 *  without a ghost frame. */
function injectAnimationCss(win: any, effect: string, position: number, direction: string, ms: number): void {
	const doc = win.document;
	if (!doc || doc.querySelector(`style[${STYLE_ATTR}]`)) return;
	const k = keyframesFor(effect, position, direction);
	const style = doc.createElement('style');
	style.setAttribute(STYLE_ATTR, 'animation');
	style.textContent = `
		@keyframes kitsune-toast-in { from { ${k.from} } to { ${k.to} } }
		@keyframes kitsune-toast-out { from { ${k.to} } to { ${k.from} } }
		html { transform-origin: ${k.origin}; }
		html.kitsune-in { animation: kitsune-toast-in ${ms}ms ${k.inEasing} both; }
		html.kitsune-exiting { animation: kitsune-toast-out var(--kitsune-exit-ms, ${ms}ms) ${k.outEasing} both; }
		html, body { background: transparent !important; }
		${backgroundCss(state.current)}
	`;
	(doc.head || doc.documentElement).appendChild(style);
}

function removeAnimationCss(win: any): void {
	try {
		const doc = win.document;
		doc?.querySelector(`style[${STYLE_ATTR}]`)?.remove();
		doc?.documentElement?.classList?.remove('kitsune-in', 'kitsune-exiting');
	} catch (_e) { /* doc may be gone */ }
}

// --- Steam's toast notifications (for each toast's real duration) --------------------------

// Steam's toast stack pops notifications out of the store before creating their windows;
// keep the popped ones by id so a window can find its nToastDurationMS.
const popped = new Map<string, { n: any; at: number }>();

function installPopHook(attempt = 0): void {
	if (!alive()) return;
	const store = (window as any).NotificationStore;
	const proto = store && Object.getPrototypeOf(store);
	if (!proto || typeof proto.PopNextToastNotification !== 'function') {
		if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installPopHook(attempt + 1), HOOK_RETRY_MS);
		else dlog('PopNextToastNotification not found; toasts use the default duration');
		return;
	}
	const ok = patchMethod(proto, 'PopNextToastNotification', (orig, live) => function (this: any, ...args: any[]) {
		const n = orig.apply(this, args);
		if (live() && n && n.notificationID !== undefined) {
			const now = Date.now();
			popped.set(String(n.notificationID), { n, at: now });
			for (const [k, v] of popped) if (now - v.at > POPPED_TTL_MS) popped.delete(k);
		}
		return n;
	});
	dlog(ok ? 'toast pop hook installed' : 'toast pop hook could not be patched');
}

// --- Kitsune Trophy Toasts coordination ----------------------------------------------------

/** True when Kitsune Trophy Toasts has taken this toast window over (it draws its own
 *  card and positions the window itself). Asks its API when it has one, otherwise
 *  looks for the style it injects into windows it owns. */
function trophyOwnsPopup(win: any, name: string): boolean {
	try {
		const api = (window as any).__kitsuneTrophyToasts;
		if (api && typeof api.ownsPopup === 'function' && api.ownsPopup(name)) return true;
		// Older Trophy Toasts builds (no ownsPopup), or before its card is up.
		return !!win?.document?.getElementById?.('ktt-style');
	} catch (_e) {
		return false;
	}
}

// --- per-toast lifecycle -----------------------------------------------------------------

/** Off-screen point beyond monitor `r`'s edge in direction d (confined to the screen
 *  when another monitor sits there, so nothing bleeds onto it). */
function offPointFor(start: { x: number; y: number }, r: MonitorRect, w: number, h: number, d: string, scale: number): { x: number; y: number } {
	let x = start.x;
	let y = start.y;
	if (d === SLIDE_LEFT) x = r.left - w - OFF_SCREEN_BUFFER;
	else if (d === SLIDE_RIGHT) x = r.left + r.width + OFF_SCREEN_BUFFER;
	else if (d === SLIDE_UP) y = r.top - h - OFF_SCREEN_BUFFER;
	else y = r.top + r.height + OFF_SCREEN_BUFFER;
	if (hasNeighbor(r, d, scale)) {
		x = Math.max(r.left, Math.min(x, r.left + r.width - w));
		y = Math.max(r.top, Math.min(y, r.top + r.height - h));
	}
	return { x, y };
}

const easeOutCubic = (p: number): number => 1 - Math.pow(1 - p, 3);
// Overshoot like the CSS cubic-bezier(0.34, 1.56, 0.64, 1) used for Bounce.
const easeBack = (p: number): number => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

// --- "show on all monitors": a mirror window per other monitor ------------------------------

interface Mirror { show: () => void; close: () => void; }

const MIRROR_PREFIX = 'kitsunemirror_';
const MIRROR_MAX_LIFE_MS = 60000;
const openMirrors = new Set<Mirror>();
const closeAllMirrors = () => { for (const m of [...openMirrors]) m.close(); };
onTeardown(closeAllMirrors);
// Mirrors are not tracked by Steam's popup manager, so close them ourselves on a reload.
window.addEventListener('beforeunload', closeAllMirrors);
onTeardown(() => window.removeEventListener('beforeunload', closeAllMirrors));

/** The monitor a desktop toast is on: the chosen one, else Steam's default (the primary). */
function realMonitorIndex(settings: Settings): number {
	const idx = activeMonitorIndex(settings);
	if (idx >= 0 && monitorsPhys[idx]) return idx;
	const p = monitorsPhys.findIndex((m) => m.primary);
	return p >= 0 ? p : 0;
}

/** Child-index path from `root` down to `node`, or null when it is not under root. */
function pathOf(node: Node | null, root: Node): number[] | null {
	const path: number[] = [];
	let n: Node | null = node;
	while (n && n !== root) {
		const parent: Node | null = n.parentNode;
		if (!parent) return null;
		path.unshift(Array.prototype.indexOf.call(parent.childNodes, n));
		n = parent;
	}
	return n === root ? path : null;
}

function nodeAt(path: number[], root: Node): Node | null {
	let n: Node | null = root;
	for (const i of path) { n = n?.childNodes[i] ?? null; if (!n) return null; }
	return n;
}

/** Open a copy of toast window `src` on monitor `k`: made by Steam's own popup creator
 *  with the toast's creation params (same window kind and flags), the content kept in
 *  sync, clicks passed to the real toast. Silent: the sound plays once, from the real toast. */
function createMirror(src: any, params: any, k: number, slot: number, size: () => Size, glass: boolean, motion: () => { dx: number; dy: number }): Mirror | null {
	const mon = monitorsLogical[k];
	const phys = monitorsPhys[k];
	const sdoc = src?.document;
	if (!mon || !phys || !sdoc?.body) return null;
	const create = (window as any).g_PopupManager?.constructor?.CreatePopup;
	if (typeof create !== 'function' || !params || typeof params !== 'object') { dlog('no popup creator or toast params; no mirror'); return null; }
	const scale = phys.scale;
	const name = `${MIRROR_PREFIX}${Date.now().toString(36)}_${k}`;
	const sz0 = size();
	let mw: any = null;
	try {
		const made = create(name, {
			...params,
			title: glass ? `${name} ${MICA_MARKER}` : name,
			dimensions: { width: sz0.w, height: sz0.h, left: mon.left, top: mon.top },
			replace_existing_popup: false,
		});
		mw = made?.popup ?? null;
	} catch (e) { dlog(`mirror open failed: ${errText(e)}`); }
	if (!mw?.document) return null;
	const mdoc = mw.document;
	mdoc.title = glass ? `${name} ${MICA_MARKER}` : name;
	mdoc.documentElement.className = String(sdoc.documentElement.className || '').replace(/\bkitsune-(in|exiting)\b/g, '').trim();
	// The creator copied the client's shared CSS; take the toast's own set instead
	// (it also holds our animation and background rules).
	for (const el of Array.from(mdoc.head?.querySelectorAll('style, link[rel~="stylesheet"]') ?? []) as Element[]) el.remove();
	for (const el of Array.from(sdoc.head?.children ?? []) as Element[]) {
		const tag = el.tagName;
		if (tag === 'STYLE' || (tag === 'LINK' && /stylesheet/i.test(el.getAttribute('rel') || ''))) {
			try { mdoc.head.appendChild(mdoc.importNode(el, true)); } catch (_e) { /* skip */ }
		}
	}

	let closed = false;
	let shown = false;
	const timers: number[] = [];
	const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, Math.max(0, ms))); };

	// Content: a full copy, then attribute changes applied in place (Steam restyles
	// elements while the toast runs; recopying everything would reload its images).
	const fullSync = () => {
		try {
			mdoc.body.className = sdoc.body.className;
			mdoc.body.innerHTML = sdoc.body.innerHTML;
		} catch (_e) { /* a window is gone */ }
	};
	fullSync();
	let resyncQueued = false;
	const observer = new (src.MutationObserver || MutationObserver)((records: MutationRecord[]) => {
		if (closed) return;
		for (const r of records) {
			if (r.type === 'attributes' && r.attributeName) {
				const path = r.target === sdoc.body ? [] : pathOf(r.target, sdoc.body);
				const t = path ? nodeAt(path, mdoc.body) as Element | null : null;
				if (!t || !(r.target as Element).getAttribute) { resyncQueued = true; continue; }
				const v = (r.target as Element).getAttribute(r.attributeName);
				if (v === null) t.removeAttribute?.(r.attributeName);
				else t.setAttribute?.(r.attributeName, v);
			} else {
				resyncQueued = true;
			}
		}
		if (resyncQueued) { resyncQueued = false; fullSync(); }
	});
	try { observer.observe(sdoc.body, { subtree: true, childList: true, characterData: true, attributes: true }); } catch (_e) { /* ignore */ }

	// A click on the copy clicks the same element in the real toast.
	mdoc.addEventListener('click', (e: Event) => {
		try {
			const path = pathOf(e.target as Node, mdoc.body);
			const el = path ? nodeAt(path, sdoc.body) as HTMLElement | null : null;
			el?.click?.();
		} catch (_e) { /* ignore */ }
	});

	const win = () => mw?.SteamClient?.Window;
	let lastX = NaN;
	let lastY = NaN;
	const move = (x: number, y: number) => {
		if (x === lastX && y === lastY) return;
		lastX = x;
		lastY = y;
		try { const sc = win(); if (sc?.MoveTo) sc.MoveTo(x, y, scale); else mw.moveTo(x, y); } catch (_e) { /* gone */ }
	};
	const target = () => computeTargetXY(mw, state.current, slot, size(), mon);
	// Where the copy sits now: its own spot, plus the original's current offset from its
	// spot (the original's slide, bounce or park), converted to this monitor's scale.
	const place = () => {
		const t = target();
		const o = motion();
		move(Math.round(t.x + o.dx / scale), Math.round(t.y + o.dy / scale));
	};

	// The entry/exit classes (and the exit length) follow the original's html element,
	// so the CSS animations start on the same frame.
	const syncRootClass = () => {
		try {
			const se = sdoc.documentElement;
			const me = mdoc.documentElement;
			if (me.className !== se.className) me.className = se.className;
			const ms = se.style.getPropertyValue('--kitsune-exit-ms');
			if (ms && me.style.getPropertyValue('--kitsune-exit-ms') !== ms) me.style.setProperty('--kitsune-exit-ms', ms);
		} catch (_e) { /* a window is gone */ }
	};
	const rootObserver = new (src.MutationObserver || MutationObserver)(() => { if (!closed) syncRootClass(); });
	try { rootObserver.observe(sdoc.documentElement, { attributes: true, attributeFilter: ['class', 'style'] }); } catch (_e) { /* ignore */ }

	// The toast's own styles arrive after its window exists: take them again at show time.
	const copyHead = () => {
		try {
			for (const el of Array.from(mdoc.head.querySelectorAll('style, link[rel~="stylesheet"]')) as Element[]) el.remove();
			for (const el of Array.from(sdoc.head?.children ?? []) as Element[]) {
				const tag = el.tagName;
				if (tag === 'STYLE' || (tag === 'LINK' && /stylesheet/i.test(el.getAttribute('rel') || ''))) mdoc.head.appendChild(mdoc.importNode(el, true));
			}
		} catch (_e) { /* ignore */ }
	};

	const close = () => {
		if (closed) return;
		closed = true;
		openMirrors.delete(mirror);
		for (const t of timers.splice(0)) clearTimeout(t);
		try { observer.disconnect(); } catch (_e) { /* ignore */ }
		try { rootObserver.disconnect(); } catch (_e) { /* ignore */ }
		try { const sc = win(); if (sc?.Close) sc.Close(); else mw.close(); } catch (_e) { try { mw.close(); } catch (_e2) { /* gone */ } }
	};

	// Follow the original every frame (timer frames: a just-shown window may not run rAF yet).
	const follow = () => {
		if (closed) return;
		place();
		timers.push(window.setTimeout(follow, 16));
	};

	/** Show the copy now (the original was just shown); it then moves with the original. */
	const show = (tries = 0) => {
		if (closed || shown) return;
		const sc = win();
		if (!sc?.ShowWindow) {
			if (tries < 40) later(() => show(tries + 1), 10);
			else { dlog(`mirror ${name}: no SteamClient.Window; closed`); close(); }
			return;
		}
		shown = true;
		copyHead();
		syncRootClass();
		const s = size();
		try { sc.ResizeTo?.(s.w, s.h, scale); } catch (_e) { /* ignore */ }
		place();
		try { sc.ShowWindow(); } catch (_e) { /* ignore */ }
		follow();
		if (glass) { later(() => markForGlass(mw), 0); later(patchMarkedWindows, 300); }
	};

	const mirror: Mirror = { show: () => show(0), close };
	openMirrors.add(mirror);
	later(close, MIRROR_MAX_LIFE_MS);
	return mirror;
}

interface ActiveToast { cleanup: () => void; }
const active = new Map<string, ActiveToast>();

function handlePopupCreated(popup: any): void {
	const params: any = popup?.params ?? popup?.m_rgParams ?? null;
	const win: any = popup?.window;
	const name: string = win?.name || '';
	const m = TOAST_NAME_RE.exec(name);
	if (!m) return;
	state.lastToastAt = Date.now();
	if (!state.current.enabled || active.has(name)) return;
	if (trophyOwnsPopup(win, name)) {
		dlog(`toast ${name} belongs to Kitsune Trophy Toasts; left alone`);
		return;
	}

	const sc = win.SteamClient?.Window;
	if (!sc || typeof sc.MoveTo !== 'function') {
		dlog(`no SteamClient.Window.MoveTo on toast ${name}`);
		return;
	}

	const id = m[2];
	const slot = claimSlot(name);
	const restores: (() => void)[] = [];
	const timers: number[] = [];
	let finished = false;
	let handedOff = false;
	let dpi: unknown = defaultDpi ?? false;
	let shownAt = 0;
	let exitStarted = false;
	let exitAnimating = false;
	let exitX = 0;
	let exitY = 0;

	const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, Math.max(0, ms))); };
	const known: Size = { w: 0, h: 0 };
	const baseTarget = () => computeTargetXY(win, state.current, slot, toastSize(win, known));
	// Override point while our own entry/exit moves the window (Steam's per-frame MoveTo
	// calls land there too instead of fighting the animation).
	const targetFor = () => (exitAnimating ? { x: exitX, y: exitY } : baseTarget());

	// Glass (Kitsune Mica blur): the blur covers the whole window, so a travelling effect
	// moves the window itself on entry and exit instead of the content inside it.
	const glass = !!(state.current.bgCustom && state.current.bgBlur && !m[1] && micaStatus() !== false);
	const glassMoves = () => glass && effectMovesWindow(activeEffect(state.current));

	// Snapshot before hooking: drives our own moves without recursing through the hook.
	const rawMove = sc.MoveTo.bind(sc);
	const inOverlay = !!m[1];
	// The DPI sent with our moves and resizes: the chosen monitor's own scale, else Steam's.
	const useDpi = (): unknown => chosenMonitorScale(state.current, inOverlay) ?? dpi;
	const scaleNum = (): number => { const v = Number(useDpi()); return v > 0 ? v : 1; };
	const moveRaw = (x: number, y: number) => { try { rawMove(x, y, useDpi()); } catch (_e) { /* window gone */ } };

	/** Trophy Toasts took the window over after us: step aside for good. */
	const steppedAside = (): boolean => {
		if (handedOff) return true;
		if (!trophyOwnsPopup(win, name)) return false;
		handedOff = true;
		closeMirrors();
		removeAnimationCss(win);
		dlog(`toast ${name} taken over by Kitsune Trophy Toasts; stepping aside`);
		return true;
	};

	// "Show on all monitors": copies of a desktop toast on every other monitor.
	const mirrors: Mirror[] = [];
	const closeMirrors = () => { for (const mm of mirrors.splice(0)) mm.close(); };
	// The original's current offset from its resting spot, in physical pixels: the copies
	// add it to their own spot, so they move (or stay still) exactly like the original.
	const motion = () => {
		if (!exitAnimating) return { dx: 0, dy: 0 };
		const b = baseTarget();
		const k = scaleNum();
		return { dx: (exitX - b.x) * k, dy: (exitY - b.y) * k };
	};
	// Made as soon as the toast window exists (hidden), so they can show on the same
	// frame as the original.
	const prepareMirrors = () => {
		if (inOverlay || !state.current.allMonitors || monitorsPhys.length < 2) return;
		const real = realMonitorIndex(state.current);
		for (let k = 0; k < monitorsPhys.length; k++) {
			if (k === real) continue;
			const mm = createMirror(win, params, k, slot, () => toastSize(win, known), glass, motion);
			if (mm) mirrors.push(mm);
		}
		dlog(`toast ${name}: ${mirrors.length} mirror(s)`);
	};

	const cleanup = () => {
		if (finished) return;
		finished = true;
		closeMirrors();
		for (const t of timers.splice(0)) clearTimeout(t);
		for (const r of restores.splice(0).reverse()) { try { r(); } catch (_e) { /* ignore */ } }
		releaseSlot(name);
		active.delete(name);
	};
	active.set(name, { cleanup });

	// Every Steam-driven move lands on our spot; Steam's DPI argument is remembered and
	// passed through on every move (it is the scale Steam's logical coordinates use).
	const rMove = patchMethod(sc, 'MoveTo', (orig, live) => function (this: any, x: number, y: number, ...rest: unknown[]) {
		if (rest.length) dpi = rest[0];
		if (!live() || steppedAside()) return orig.call(this, x, y, ...rest);
		const t = targetFor();
		return orig.call(this, t.x, t.y, useDpi());
	}, false);
	if (rMove) restores.push(rMove);
	else dlog(`MoveTo hook failed on ${name}`);

	// Learn the size Steam gives the toast; a size change re-places it at once.
	const rSize = patchMethod(sc, 'ResizeTo', (orig, live) => function (this: any, w: number, h: number, ...rest: unknown[]) {
		const mon = chosenMonitorScale(state.current, inOverlay);
		const ret = mon !== null && typeof w === 'number' && typeof h === 'number' ? orig.call(this, w, h, mon) : orig.call(this, w, h, ...rest);
		if (live() && !handedOff && typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0 && (w !== known.w || h !== known.h)) {
			known.w = w;
			known.h = h;
			if (!exitAnimating && !steppedAside()) { const t = baseTarget(); moveRaw(t.x, t.y); }
			if (glass) patchMarkedWindows();
		}
		return ret;
	}, false);
	if (rSize) restores.push(rSize);

	const rLoc = patchMethod(sc, 'MoveToLocation', (orig, live) => function (this: any, ...args: unknown[]) {
		if (!live() || steppedAside()) return orig.apply(this, args);
		const t = targetFor();
		return orig.call(this, t.x, t.y);
	}, false);
	if (rLoc) restores.push(rLoc);

	// Animation CSS (retry until the document exists).
	const tryInject = (attempts: number) => {
		if (finished || handedOff) return;
		if (win.document?.documentElement) {
			injectAnimationCss(win, activeEffect(state.current), activePosition(state.current), activeSlideDirection(state.current), animMs(state.current));
			if (glass) markForGlass(win);
			if (state.current.bgCustom) {
				// Steam renders the card some time after the window exists (later still when
				// its images are slow): watch the document until the card is there.
				if (!tagCard(win)) {
					try {
						const obs = new (win.MutationObserver || MutationObserver)(() => {
							if (finished || handedOff || tagCard(win)) obs.disconnect();
						});
						obs.observe(win.document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
						restores.push(() => obs.disconnect());
					} catch (_e) { /* fall back to the show-time check */ }
				}
			}
		} else if (attempts < DOC_READY_RETRY_LIMIT) {
			setTimeout(() => tryInject(attempts + 1), DOC_READY_RETRY_MS);
		}
	};
	tryInject(0);
	restores.push(() => { if (!handedOff) removeAnimationCss(win); });

	// The exit: CSS animates the content; for travelling effects a rAF loop slides the OS
	// window in sync, Fade/Scale park it off-screen once faded.
	const runExit = (ms: number) => {
		if (finished || handedOff || exitStarted) return;
		exitStarted = true;
		const settings = state.current;
		const effect = activeEffect(settings);
		const r = activeMonitorRect(win, settings);
		const { w, h } = toastSize(win, known);
		const start = baseTarget();
		if (!glassMoves()) {
			try {
				const el = win.document?.documentElement;
				el?.style?.setProperty('--kitsune-exit-ms', `${ms}ms`);
				el?.classList?.add('kitsune-exiting');
				el?.classList?.remove('kitsune-in');
			} catch (_e) { /* doc may be gone */ }
		}
		dlog(`toast ${name} exit (${ms} ms)`);

		if (!effectMovesWindow(effect)) {
			later(() => {
				if (finished) return;
				// Park off a neighbour-free edge so the backdrop leaves without touching another screen.
				let px = start.x;
				let py = start.y;
				if (!hasNeighbor(r, SLIDE_DOWN, scaleNum())) py = r.top + r.height + OFF_SCREEN_BUFFER;
				else if (!hasNeighbor(r, SLIDE_UP, scaleNum())) py = r.top - h - OFF_SCREEN_BUFFER;
				else if (!hasNeighbor(r, SLIDE_RIGHT, scaleNum())) px = r.left + r.width + OFF_SCREEN_BUFFER;
				else if (!hasNeighbor(r, SLIDE_LEFT, scaleNum())) px = r.left - w - OFF_SCREEN_BUFFER;
				exitX = px;
				exitY = py;
				exitAnimating = true;
				moveRaw(exitX, exitY);
			}, ms);
			return;
		}

		const end = offPoint(start, r, w, h, resolvedDirection(activePosition(settings), activeSlideDirection(settings)));
		slideWindow(start, end, ms, easeOutCubic, () => {});
	};

	const offPoint = (start: { x: number; y: number }, r: MonitorRect, w: number, h: number, d: string) => offPointFor(start, r, w, h, d, scaleNum());

	/** Move the OS window from `a` to `b` over `ms` (rAF), holding Steam's moves off. */
	const slideWindow = (a: { x: number; y: number }, b: { x: number; y: number } | (() => { x: number; y: number }), ms: number, ease: (p: number) => number, done: () => void) => {
		exitX = a.x;
		exitY = a.y;
		exitAnimating = true;
		moveRaw(exitX, exitY);
		const perf = win.performance && typeof win.performance.now === 'function' ? win.performance : performance;
		const startedAt = perf.now();
		const raf = (fn: () => void) => {
			if (typeof win.requestAnimationFrame === 'function') win.requestAnimationFrame(fn);
			else setTimeout(fn, FRAME_FALLBACK_MS);
		};
		const step = () => {
			if (finished) return;
			const to = typeof b === 'function' ? b() : b;
			const p = Math.min((perf.now() - startedAt) / ms, 1);
			const e = ease(p);
			exitX = Math.round(a.x + (to.x - a.x) * e);
			exitY = Math.round(a.y + (to.y - a.y) * e);
			moveRaw(exitX, exitY);
			if (p < 1) raf(step);
			else done();
		};
		raf(step);
	};

	/** Schedule the exit so it ends exactly when Steam hides the window. */
	const scheduleExit = () => {
		const ms = animMs(state.current);
		const n = popped.get(id)?.n;
		const resolved = typeof n?.fnNotificationResolved === 'function' ? n.fnNotificationResolved : null;
		if (resolved) {
			// Ends when the notification resolves (unknown time): watch it, and fit the
			// exit into Steam's fade-out.
			const poll = () => {
				if (finished || exitStarted) return;
				let done = false;
				try { done = !!resolved(); } catch (_e) { done = false; }
				if (done) runExit(Math.min(ms, STEAM_FADE_OUT_MS));
				else later(poll, RESOLVED_POLL_MS);
			};
			later(poll, STEAM_FADE_IN_MS);
			return;
		}
		const duration = typeof n?.nToastDurationMS === 'number' && n.nToastDurationMS > 0 ? n.nToastDurationMS : STEAM_DEFAULT_TOAST_MS;
		const hideIn = STEAM_FADE_IN_MS + duration + STEAM_FADE_OUT_MS;
		const exitIn = Math.max(hideIn - ms, Math.min(ms, hideIn / 2));
		const exitMs = Math.min(ms, hideIn - exitIn);
		dlog(`toast ${name} shown; duration ${duration} ms${n ? '' : ' (default)'}, exit in ${exitIn} ms`);
		later(() => runExit(exitMs), exitIn);
	};

	const onShown = () => {
		if (shownAt || finished) return;
		shownAt = Date.now();
		// The card is on screen by now: make sure the background rule has it.
		if (!handedOff && state.current.bgCustom) { try { tagCard(win); } catch (_e) { /* ignore */ } }
		if (!handedOff && glassMoves()) {
			// Slide the blurred window in from off-screen; Steam's moves wait until it lands.
			const settings = state.current;
			const { w, h } = toastSize(win, known);
			const target = baseTarget();
			const from = offPoint(target, activeMonitorRect(win, settings), w, h, resolvedDirection(activePosition(settings), activeSlideDirection(settings)));
			const bounce = activeEffect(settings) === EFFECT_BOUNCE;
			slideWindow(from, baseTarget, animMs(settings), bounce ? easeBack : easeOutCubic, () => {
				if (!exitStarted) { exitAnimating = false; const t = baseTarget(); moveRaw(t.x, t.y); }
				patchMarkedWindows();
			});
		} else if (!handedOff) {
			try { win.document?.documentElement?.classList?.add('kitsune-in'); } catch (_e) { /* ignore */ }
		}
		// Mica patches the window once it is really on screen (its calls are cheap).
		if (glass) { later(() => markForGlass(win), 0); later(patchMarkedWindows, 300); }
		if (!handedOff) for (const mm of mirrors) { try { mm.show(); } catch (e) { dlog(`mirror show failed: ${errText(e)}`); } }
		scheduleExit();
	};

	// The window is created hidden; Steam shows it when the toast really starts (after
	// BReadyToShowToast lets it), which is when the entry animation and the clock start.
	const rShow = patchMethod(sc, 'ShowWindow', (orig, live) => function (this: any, ...args: unknown[]) {
		if (live()) { try { onShown(); } catch (e) { dlog(`onShown failed: ${errText(e)}`); } }
		return orig.apply(this, args);
	}, false);
	if (rShow) restores.push(rShow);
	// No ShowWindow seen (hook missing, or Steam showed it another way): start anyway.
	later(onShown, rShow ? SHOW_FALLBACK_MS : 0);

	try { prepareMirrors(); } catch (e) { dlog(`mirrors failed: ${errText(e)}`); }
	dlog(`toast ${name} hooked into slot ${slot}`);
}

function handlePopupDestroyed(popup: any): void {
	const name: string = popup?.window?.name || popup?.m_strName || '';
	if (!TOAST_NAME_RE.test(name)) return;
	active.get(name)?.cleanup();
	releaseSlot(name);
}

onTeardown(() => { for (const t of [...active.values()]) t.cleanup(); });

// --- registration --------------------------------------------------------------------------

const unregister = (h: any) => { try { (h?.Unregister ?? h?.unregister)?.call(h); } catch (_e) { /* ignore */ } };

function installPopupHooks(attempt = 0): void {
	if (!alive()) return;
	const mgr: any = (window as any).g_PopupManager;
	if (!mgr?.AddPopupCreatedCallback) {
		if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installPopupHooks(attempt + 1), HOOK_RETRY_MS);
		else dlog('g_PopupManager never appeared');
		return;
	}
	try {
		const created = mgr.AddPopupCreatedCallback(handlePopupCreated);
		onTeardown(() => unregister(created));
		const destroyed = mgr.AddPopupDestroyedCallback?.(handlePopupDestroyed);
		onTeardown(() => unregister(destroyed));
		dlog('popup callbacks registered');
	} catch (e) {
		dlog(`popup callback registration failed: ${errText(e)}`);
	}
}

const FRIEND_REFRESH_SUPPRESS_MS = 5000;

/** Track running games so the in-game profile applies while one runs. */
function installGameLifecycleHook(attempt = 0): void {
	if (!alive()) return;
	const sc: any = (window as any).SteamClient;
	const reg = sc?.GameSessions?.RegisterForAppLifetimeNotifications;
	if (typeof reg !== 'function') {
		if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installGameLifecycleHook(attempt + 1), HOOK_RETRY_MS);
		else dlog('GameSessions.RegisterForAppLifetimeNotifications never appeared');
		return;
	}
	// A game may already be running when the plugin loads.
	try {
		const running = (window as any).SteamUIStore?.RunningApps;
		if (Array.isArray(running)) state.gamesRunning = running.length;
	} catch (_e) { /* starts at 0 */ }
	try {
		const h = reg.call(sc.GameSessions, (n: { unAppID: number; bRunning: boolean }) => {
			// A game opening/closing makes Steam re-fire friend status sounds in bulk.
			state.friendSuppressUntil = Date.now() + FRIEND_REFRESH_SUPPRESS_MS;
			if (n.bRunning) state.gamesRunning++;
			else if (state.gamesRunning > 0) state.gamesRunning--;
			dlog(`game ${n.unAppID} ${n.bRunning ? 'started' : 'ended'}, running=${state.gamesRunning}`);
		});
		onTeardown(() => unregister(h));
		dlog(`game lifecycle hook registered (running=${state.gamesRunning})`);
	} catch (e) {
		dlog(`game lifecycle hook failed: ${errText(e)}`);
	}
}

// --- startup ---------------------------------------------------------------------------------

// One-time: drop stale sound data URIs cached in localStorage by older builds.
try { Object.keys(localStorage).filter((k) => k.indexOf('kitsune_sound_') === 0).forEach((k) => localStorage.removeItem(k)); } catch (_e) { /* ignore */ }

// Steam syncs friend statuses at startup and replays their sounds; mute that burst.
state.friendSuppressUntil = Date.now() + FRIEND_REFRESH_SUPPRESS_MS;

const applySettings = (s: Settings) => { state.current = s; reloadSounds(); };
setReloadHandler((s) => { applySettings(s); refreshMonitors(); });
onTeardown(subscribeSettings(applySettings));

void initLanguage();
// Sound hooks after settings load, so debug logging is available while they install.
loadSettings().then((s) => {
	if (!alive()) return;
	applySettings(s);
	dlog(`v${PLUGIN_VERSION} loaded (in game: ${isInGame()})`);
	installSoundHooks();
});
installPopHook();
installPopupHooks();
installGameLifecycleHook();
refreshMonitors();
refreshDefaultDpi();
setTimeout(() => { if (alive()) probeMica(); }, 3000);

(window as any).__kitsuneNotifications = {
	version: PLUGIN_VERSION,
	teardown: teardownAll,
	test: sendTestNotification,
	state: () => ({ settings: state.current, gamesRunning: state.gamesRunning, active: [...active.keys()], slots: [...slots], defaultDpi, monitors: monitorsPhys.length }),
};
onTeardown(() => { try { delete (window as any).__kitsuneNotifications; } catch (_e) { /* ignore */ } });

const SettingsIcon = (IconsModule as any)?.Settings;

export default definePlugin(() => ({
	title: 'Kitsune Notifications',
	icon: SettingsIcon ? <SettingsIcon /> : <span>🔔</span>,
	content: <SettingsPanel />,
	onDismount() { teardownAll(); },
}) as any);
