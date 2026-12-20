// Setting constants, defaults and key helpers. No imports, so every other module
// can depend on it without import cycles.

export const POSITION_BOTTOM_RIGHT = 0;
export const POSITION_TOP_RIGHT = 1;
export const POSITION_TOP_LEFT = 2;
export const POSITION_BOTTOM_LEFT = 3;

export const EFFECT_SLIDE = 'slide';
export const EFFECT_SLIDE_FADE = 'slide-fade';
export const EFFECT_FADE = 'fade';
export const EFFECT_SCALE = 'scale';
export const EFFECT_BOUNCE = 'bounce';

export const SLIDE_AUTO = 'auto';
export const SLIDE_UP = 'up';
export const SLIDE_DOWN = 'down';
export const SLIDE_LEFT = 'left';
export const SLIDE_RIGHT = 'right';

export const SOUND_CAT_MESSAGE = 'message';
export const SOUND_CAT_GENERAL = 'general';
export const SOUND_CAT_ACHIEVEMENT = 'achievement';
export const SOUND_CAT_FRIEND_ONLINE = 'friend_online';
export const SOUND_CAT_FRIEND_INGAME = 'friend_ingame';
export const SOUND_CAT_SCREENSHOT = 'screenshot';

export const ANIM_DURATION_MIN = 100;
export const ANIM_DURATION_MAX = 1200;

// Bumped when stored values need a one-time migration (see Settings.migrate).
export const SETTINGS_VERSION = 2;

export const DEFAULTS = {
	settingsVersion: SETTINGS_VERSION,
	enabled: true,
	position: POSITION_TOP_RIGHT,
	monitorIndex: -1,
	effect: EFFECT_SLIDE_FADE,
	slideDirection: SLIDE_AUTO,
	animDurationMs: 320,
	marginTopPx: 16,
	marginRightPx: 16,
	marginBottomPx: 16,
	marginLeftPx: 16,
	debugMode: false,
	overlayEnabled: false,
	overlayPosition: POSITION_TOP_RIGHT,
	overlayMonitorIndex: -1,
	overlayEffect: EFFECT_SLIDE_FADE,
	overlaySlideDirection: SLIDE_AUTO,
	overlayMarginTopPx: 16,
	overlayMarginRightPx: 16,
	overlayMarginBottomPx: 16,
	overlayMarginLeftPx: 16,
	// Custom toast background (HSL colour + opacity), optional Kitsune Mica blur behind.
	bgCustom: false,
	bgH: 211,
	bgS: 32,
	bgL: 8,
	bgOpacity: 70,
	bgBlur: true,
	// Desktop toasts also shown on every other monitor (a mirror window per monitor).
	allMonitors: false,
	customSoundsEnabled: false,
	masterVolume: 100,
	soundFileMessage: '',
	soundFileGeneral: '',
	soundFileAchievement: '',
	soundFileFriendOnline: '',
	soundFileFriendInGame: '',
	soundFileScreenshot: '',
	overlaySoundFileMessage: '',
	overlaySoundFileGeneral: '',
	overlaySoundFileAchievement: '',
	overlaySoundFileFriendOnline: '',
	overlaySoundFileFriendInGame: '',
	overlaySoundFileScreenshot: '',
	soundVolumeMessage: 100,
	soundVolumeGeneral: 100,
	soundVolumeAchievement: 100,
	soundVolumeFriendOnline: 100,
	soundVolumeFriendInGame: 100,
	soundVolumeScreenshot: 100,
	overlaySoundVolumeMessage: 100,
	overlaySoundVolumeGeneral: 100,
	overlaySoundVolumeAchievement: 100,
	overlaySoundVolumeFriendOnline: 100,
	overlaySoundVolumeFriendInGame: 100,
	overlaySoundVolumeScreenshot: 100,
};

export type Settings = typeof DEFAULTS;
export type SettingsKey = keyof Settings;

// A sound "category" is a base id (e.g. 'message') for the desktop profile, or the same id
// prefixed with 'ig_' (e.g. 'ig_message') for the in-game profile. The string is also the disk
// filename base, so the two profiles never collide.
export const soundCatForProfile = (base: string, overlay: boolean): string => (overlay ? 'ig_' : '') + base;

const SOUND_BASE_CAP: Record<string, string> = {
	[SOUND_CAT_MESSAGE]: 'Message',
	[SOUND_CAT_GENERAL]: 'General',
	[SOUND_CAT_ACHIEVEMENT]: 'Achievement',
	[SOUND_CAT_FRIEND_ONLINE]: 'FriendOnline',
	[SOUND_CAT_FRIEND_INGAME]: 'FriendInGame',
	[SOUND_CAT_SCREENSHOT]: 'Screenshot',
};

const soundCatParts = (category: string): { overlay: boolean; cap: string } => {
	const overlay = category.indexOf('ig_') === 0;
	const base = overlay ? category.slice(3) : category;
	return { overlay, cap: SOUND_BASE_CAP[base] || 'General' };
};

export const soundSettingKey = (category: string): SettingsKey => {
	const { overlay, cap } = soundCatParts(category);
	return ((overlay ? 'overlaySoundFile' : 'soundFile') + cap) as SettingsKey;
};

export const soundVolumeKey = (category: string): SettingsKey => {
	const { overlay, cap } = soundCatParts(category);
	return ((overlay ? 'overlaySoundVolume' : 'soundVolume') + cap) as SettingsKey;
};

/** Every resolved sound category (desktop and in-game). */
export const ALL_SOUND_CATEGORIES: string[] = [false, true].flatMap((ov) =>
	[SOUND_CAT_MESSAGE, SOUND_CAT_GENERAL, SOUND_CAT_ACHIEVEMENT, SOUND_CAT_SCREENSHOT, SOUND_CAT_FRIEND_ONLINE, SOUND_CAT_FRIEND_INGAME]
		.map((b) => soundCatForProfile(b, ov)));
