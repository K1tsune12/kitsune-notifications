// Shared runtime state: the live settings, whether a game is running, and the
// debug logger. Kept apart so the toast and sound modules don't import each other.

import { callable } from '@steambrew/client';
import { DEFAULTS, type Settings } from './config';

export const state = {
	current: { ...DEFAULTS } as Settings,
	gamesRunning: 0,
	// Timestamp of the last toast popup, so message sounds only fire alongside a real
	// notification (Steam also plays the message sound at login and in focused chats).
	lastToastAt: 0,
	// Steam replays friend status sounds in bulk at login and when a game launches or
	// closes; those are swallowed until this time.
	friendSuppressUntil: 0,
};

export const isInGame = (): boolean => state.gamesRunning > 0;
export const useOverlayProfile = (s: Settings = state.current): boolean => s.overlayEnabled && isInGame();

const debugLog = callable<[{ payload: string }], string>('DebugLog');

/** Debug-mode log: the plugin log file through the backend, plus the console (which
 *  still works when the backend is down). */
export function dlog(msg: string): void {
	if (!state.current.debugMode) return;
	try { console.log(`[kitsune-notifications] ${msg}`); } catch (_e) { /* ignore */ }
	debugLog({ payload: msg }).catch(() => {});
}

export const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
