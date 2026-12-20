// Fires one of Steam's own test toasts, for the settings panel's test button.

import { dlog, errText } from './state';

/** Fire one of Steam's own test toasts (a download complete for the running or most
 *  recently played game). */
export function sendTestNotification(): boolean {
	try {
		const w = window as any;
		const store = w.NotificationStore;
		if (typeof store?.TestDownloadComplete !== 'function') return false;
		let appid = Number(w.SteamUIStore?.MainRunningApp?.appid) || 0;
		if (!appid) {
			try {
				const apps = (w.appStore?.allApps || []).filter((a: any) => a.app_type === 1 && a.rt_last_time_played > 0);
				apps.sort((a: any, b: any) => b.rt_last_time_played - a.rt_last_time_played);
				appid = Number(apps[0]?.appid) || 0;
			} catch (_e) { /* fall back below */ }
		}
		store.TestDownloadComplete(appid || 480);
		dlog(`test notification sent (appid ${appid || 480})`);
		return true;
	} catch (e) {
		dlog(`test notification failed: ${errText(e)}`);
		return false;
	}
}
