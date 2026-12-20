// Custom notification sounds.
//
// Main path (same as Decky Sound Toasts): wrap NotificationStore.PlayNotificationSound(n).
// Steam calls it the moment a toast window is shown, and n.eType says what kind of
// notification it is. Unlike a plain "return early", the call is always passed down
// the chain (other plugins, e.g. Kitsune Trophy Toasts, start their own work from it);
// when our sound plays, Steam's own is silenced for that one call by making
// ChooseSound return nothing.
//
// Optional fallbacks, used only if the webpack-style module lookups still resolve
// (they are at risk on the ES module Steam client):
//  - the nav-sound manager's PlayNavSound: catches a toast sound replayed outside
//    PlayNotificationSound (Trophy Toasts' fallback when its own sound fails);
//  - AudioPlaybackManager.PlayAudioURL: friend status and chat message sounds, which
//    Steam plays directly, often without a toast.

import { findModuleExport, modules } from '@steambrew/client';
import {
	ALL_SOUND_CATEGORIES,
	SOUND_CAT_ACHIEVEMENT,
	SOUND_CAT_FRIEND_INGAME,
	SOUND_CAT_FRIEND_ONLINE,
	SOUND_CAT_GENERAL,
	SOUND_CAT_MESSAGE,
	SOUND_CAT_SCREENSHOT,
	soundCatForProfile,
	soundSettingKey,
	soundVolumeKey,
} from './config';
import { alive, findOwner, patchMethod } from './hooks';
import { dlog, errText, state, useOverlayProfile } from './state';
import { getSoundDataUri } from './store';

// Steam's EClientNotificationType values (SteamDatabase/SteamTracking), grouped the
// same way as Decky Sound Toasts (src/categories.ts). Anything else is "general".
const ETYPE_TO_CATEGORY: Record<number, string> = {
	3: SOUND_CAT_FRIEND_INGAME, // FriendInGame
	4: SOUND_CAT_FRIEND_ONLINE, // FriendOnline
	5: SOUND_CAT_ACHIEVEMENT, // Achievement
	8: SOUND_CAT_MESSAGE, // FriendMessage
	9: SOUND_CAT_MESSAGE, // GroupChatMessage
	14: SOUND_CAT_SCREENSHOT, // Screenshot
	27: SOUND_CAT_MESSAGE, // Comment
};

export function categoryForEType(eType: unknown): string {
	return (typeof eType === 'number' && ETYPE_TO_CATEGORY[eType]) || SOUND_CAT_GENERAL;
}

const HOOK_RETRY_LIMIT = 60;
const HOOK_RETRY_MS = 500;

// --- playback ------------------------------------------------------------------------

const audioCache: Record<string, HTMLAudioElement> = {};
const loading = new Set<string>();
const lastPlayed: Record<string, number> = {};

/** `cat` is a resolved category (desktop base id, or 'ig_'-prefixed for in-game). */
export function hasCustomSound(cat: string): boolean {
	if (!state.current.customSoundsEnabled) return false;
	return !!(state.current as any)[soundSettingKey(cat)];
}

function volumeFor(cat: string): number {
	const v = (state.current as any)[soundVolumeKey(cat)];
	const own = typeof v === 'number' ? v : 100;
	const master = typeof state.current.masterVolume === 'number' ? state.current.masterVolume : 100;
	return Math.max(0, Math.min(1, (own / 100) * (master / 100)));
}

async function preload(cat: string): Promise<HTMLAudioElement | null> {
	if (audioCache[cat]) return audioCache[cat];
	if (loading.has(cat)) return null;
	loading.add(cat);
	try {
		const uri = await getSoundDataUri(cat);
		if (!uri) return null;
		const a = new Audio(uri);
		audioCache[cat] = a;
		return a;
	} finally {
		loading.delete(cat);
	}
}

let soundSignature = '';

/** After a settings change: when the sound setup changed, drop the cached audio and
 *  warm every configured sound (other changes, like a margin slider, cost nothing). */
export function reloadSounds(): void {
	const sig = JSON.stringify([state.current.customSoundsEnabled, ALL_SOUND_CATEGORIES.map((c) => (state.current as any)[soundSettingKey(c)])]);
	if (sig === soundSignature) return;
	soundSignature = sig;
	for (const k of Object.keys(audioCache)) delete audioCache[k];
	if (!state.current.customSoundsEnabled) return;
	for (const cat of ALL_SOUND_CATEGORIES) if (hasCustomSound(cat)) void preload(cat);
}

/** A category's file was replaced or removed (same file name possible): reload it. */
export function invalidateSound(cat: string): void {
	delete audioCache[cat];
	setTimeout(() => { if (hasCustomSound(cat)) void preload(cat); }, 0);
}

/** True when the category's custom sound is set AND loaded. Steam's own sound is only
 *  replaced then: with the backend down (file unreadable) Steam's sound keeps playing
 *  instead of the toast going silent. Kicks off a load for next time. */
function ready(cat: string): boolean {
	if (!hasCustomSound(cat)) return false;
	if (audioCache[cat]) return true;
	void preload(cat);
	return false;
}

/** Debounced so the overlapping hooks can never play one event twice. */
function playNow(cat: string): void {
	const now = Date.now();
	const cooldown = cat.indexOf('friend') !== -1 || cat.indexOf('screenshot') !== -1 ? 1500 : 300;
	if (lastPlayed[cat] && now - lastPlayed[cat] < cooldown) return;
	lastPlayed[cat] = now;
	const a = audioCache[cat];
	if (a) {
		try {
			a.currentTime = 0;
			a.volume = volumeFor(cat);
			a.play().catch(() => {});
		} catch (_e) { /* ignore */ }
	} else {
		// Not loaded yet (first use, or the backend was slow): play once it arrives.
		void preload(cat).then((x) => {
			if (!x) return;
			x.volume = volumeFor(cat);
			x.play().catch(() => {});
		});
	}
}

/** Play the configured sound for a category if it is set (preview, tests). */
export function playCategory(cat: string): void {
	if (hasCustomSound(cat)) playNow(cat);
}

// --- Kitsune Trophy Toasts handoff -----------------------------------------------------

/** Kitsune Trophy Toasts replaces achievement toasts and plays its own sound; it says
 *  whether it currently owns the achievement sound. */
function trophyToastsOwnsSound(): boolean {
	try {
		const api = (window as any).__kitsuneTrophyToasts;
		return !!(api && typeof api.handlesAchievementSound === 'function' && api.handlesAchievementSound());
	} catch (_e) {
		return false;
	}
}

/** The resolved category whose custom sound should replace Steam's, or null. */
function customFor(base: string | null): string | null {
	if (!base) return null;
	if (base === SOUND_CAT_ACHIEVEMENT && trophyToastsOwnsSound()) {
		// Trophy Toasts plays its own sound for this unlock and swallows Steam's further
		// down the chain. If its sound fails it replays Steam's path with the claim
		// released, so ours still plays as the fallback (through PlayNavSound).
		dlog('achievement sound left to Kitsune Trophy Toasts');
		return null;
	}
	const rc = soundCatForProfile(base, useOverlayProfile());
	return ready(rc) ? rc : null;
}

// While true, Steam's own toast sound is being silenced (see silenced()).
let silencing = false;
// While true, the main hook already decided this toast's sound: the nav-sound
// fallback must not pick a (possibly different) category for it again.
let insideMain = false;

function throughMain<T>(fn: () => T): T {
	const was = insideMain;
	insideMain = true;
	try { return fn(); } finally { insideMain = was; }
}

/** Run `fn` (the original PlayNotificationSound chain) with Steam's sound choice
 *  disabled, so everything else in the chain still runs but no default sound plays. */
function silenced<T>(store: any, fn: () => T): T {
	const had = Object.prototype.hasOwnProperty.call(store, 'ChooseSound');
	const prev = store.ChooseSound;
	silencing = true;
	try {
		try { store.ChooseSound = (): null => null; } catch (_e) { /* PlayNavSound fallback still mutes */ }
		return fn();
	} finally {
		silencing = false;
		try {
			if (had) store.ChooseSound = prev;
			else delete store.ChooseSound;
		} catch (_e) { /* ignore */ }
	}
}

// --- main hook: NotificationStore.PlayNotificationSound -------------------------------

function installNotificationSoundHook(attempt = 0): void {
	if (!alive()) return;
	const store = (window as any).NotificationStore;
	const owner = store && findOwner(store, 'PlayNotificationSound');
	if (!owner) {
		if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installNotificationSoundHook(attempt + 1), HOOK_RETRY_MS);
		else dlog('NotificationStore.PlayNotificationSound not found; custom toast sounds only via fallbacks');
		return;
	}
	const ok = patchMethod(owner, 'PlayNotificationSound', (orig, live) => function (this: any, ...args: any[]) {
		let cat: string | null = null;
		if (live()) {
			try {
				const n = args[0];
				const base = categoryForEType(n?.eType);
				cat = customFor(base);
				dlog(`PlayNotificationSound eType=${n?.eType} -> ${base}${cat ? ` (custom ${cat})` : ''}`);
			} catch (e) {
				dlog(`sound handler error: ${errText(e)}`);
			}
		}
		if (!cat) return throughMain(() => orig.apply(this, args));
		playNow(cat);
		return throughMain(() => silenced(this || store, () => orig.apply(this, args)));
	});
	dlog(ok ? 'PlayNotificationSound hook installed' : 'PlayNotificationSound is read-only; not hooked');

	// Steam plays a separate shutter sound when a screenshot starts; with a custom
	// screenshot sound, ours plays there instead (the toast's own sound is debounced).
	const shotOwner = findOwner(store, 'OnScreenshotStarted');
	if (shotOwner) {
		patchMethod(shotOwner, 'OnScreenshotStarted', (orig, live) => function (this: any, ...args: any[]) {
			if (live()) {
				try {
					const cat = customFor(SOUND_CAT_SCREENSHOT);
					if (cat) { playNow(cat); return undefined; }
				} catch (_e) { /* fall through */ }
			}
			return orig.apply(this, args);
		});
	}
}

// --- fallback: nav sound manager ---------------------------------------------------------

function installNavSoundFallback(attempt = 0): void {
	if (!alive()) return;
	let mgr: any = null;
	let PN: any = null;
	try {
		mgr = findModuleExport((e: any) => e && typeof e.PlayNavSound === 'function' && typeof e.RegisterCallbackOnPlaySound === 'function');
		PN = findModuleExport((e: any) => e && e.ToastAchievement !== undefined && e.ToastMisc !== undefined);
	} catch (_e) { /* module lookups unavailable on this client */ }
	if (!mgr || !PN) {
		if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installNavSoundFallback(attempt + 1), HOOK_RETRY_MS);
		else dlog('nav sound fallback unavailable (module lookup found nothing)');
		return;
	}
	const baseFor = (type: unknown): string | null => {
		if (type === PN.ToastAchievement) return SOUND_CAT_ACHIEVEMENT;
		if (type === PN.ToastMisc || type === PN.ToastMiscShort) return SOUND_CAT_GENERAL;
		if (type === PN.Screenshot) return SOUND_CAT_SCREENSHOT;
		return null;
	};
	const owner = findOwner(mgr, 'PlayNavSound');
	const ok = patchMethod(owner, 'PlayNavSound', (orig, live) => function (this: any, ...args: any[]) {
		if (live()) {
			try {
				const base = baseFor(args[0]);
				if (base && silencing) return undefined;
				const cat = insideMain ? null : customFor(base);
				if (cat) { playNow(cat); return undefined; }
			} catch (_e) { /* fall through */ }
		}
		return orig.apply(this, args);
	});
	dlog(ok ? 'nav sound fallback installed' : 'nav sound fallback could not be patched');
}

// --- fallback: PlayAudioURL (friend status and chat message sounds) ---------------------

const TOAST_SOUND_WINDOW_MS = 2000;
const MESSAGE_SOUND_RE = /steam_at_mention|steam_chatroom_notification|ui_steam_message|message_old/i;
const FRIEND_ONLINE_RE = /smoother_friend_online|friend_online/i;
const FRIEND_INGAME_RE = /smoother_friend_join|friend_join/i;

function audioUrlHandler(url: unknown): boolean {
	if (typeof url !== 'string') return false;
	if (MESSAGE_SOUND_RE.test(url)) {
		const rc = soundCatForProfile(SOUND_CAT_MESSAGE, useOverlayProfile());
		if (!ready(rc)) return false;
		// Always suppress Steam's default; the message sound can fire just before the
		// toast. Play ours only if a toast shows around now (none at login: stay silent).
		const t0 = Date.now();
		if (t0 - state.lastToastAt < TOAST_SOUND_WINDOW_MS) playNow(rc);
		else setTimeout(() => { if (state.lastToastAt >= t0) playNow(rc); }, 600);
		return true;
	}
	// Friend status sounds play without a toast (so they are not toast-gated), but Steam
	// re-fires them in bulk on login and game open/close: swallow that window.
	const fbase = FRIEND_INGAME_RE.test(url) ? SOUND_CAT_FRIEND_INGAME
		: FRIEND_ONLINE_RE.test(url) ? SOUND_CAT_FRIEND_ONLINE : null;
	if (!fbase) return false;
	const rc = soundCatForProfile(fbase, useOverlayProfile());
	if (!ready(rc)) return false;
	if (Date.now() >= state.friendSuppressUntil) playNow(rc);
	return true;
}

function installAudioUrlFallback(attempt = 0): void {
	if (!alive()) return;
	// Several AudioPlaybackManager instances exist; hook the object that owns the
	// method (instance or prototype), each one once.
	const owners = new Set<any>();
	try {
		for (const m of (modules as Map<string, any>).values()) {
			for (const mod of [m && m.default, m]) {
				if (!mod || typeof mod !== 'object') continue;
				for (const name in mod) {
					let exp: any;
					try { exp = mod[name]; } catch (_e) { continue; }
					if (!exp) continue;
					const target = typeof exp === 'object' ? exp : typeof exp === 'function' ? exp.prototype : null;
					if (!target || typeof target.PlayAudioURL !== 'function') continue;
					const owner = findOwner(target, 'PlayAudioURL');
					if (owner) owners.add(owner);
				}
			}
		}
	} catch (_e) { /* module map unavailable on this client */ }
	let count = 0;
	for (const owner of owners) {
		const ok = patchMethod(owner, 'PlayAudioURL', (orig, live) => function (this: any, url: any, ...rest: any[]) {
			if (live()) {
				try { if (audioUrlHandler(url)) return undefined; } catch (_e) { /* fall through */ }
			}
			return orig.apply(this, [url, ...rest]);
		});
		if (ok) count++;
	}
	if (count > 0) dlog(`PlayAudioURL fallback installed on ${count} object(s)`);
	else if (attempt < HOOK_RETRY_LIMIT) setTimeout(() => installAudioUrlFallback(attempt + 1), HOOK_RETRY_MS);
	else dlog('PlayAudioURL fallback unavailable (no export found)');
}

export function installSoundHooks(): void {
	installNotificationSoundHook();
	installNavSoundFallback();
	installAudioUrlFallback();
}
