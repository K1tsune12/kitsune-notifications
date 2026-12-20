import {
	ColorPickerModal,
	DialogButton,
	DialogControlsSection,
	Dropdown,
	DropdownItem,
	Field,
	type SingleDropdownOption,
	SliderField,
	showModal,
	ToggleField,
} from '@steambrew/client';
import {
	ANIM_DURATION_MAX,
	ANIM_DURATION_MIN,
	DEFAULTS,
	EFFECT_BOUNCE,
	EFFECT_FADE,
	EFFECT_SCALE,
	EFFECT_SLIDE,
	EFFECT_SLIDE_FADE,
	POSITION_BOTTOM_LEFT,
	POSITION_BOTTOM_RIGHT,
	POSITION_TOP_LEFT,
	POSITION_TOP_RIGHT,
	type Settings,
	type SettingsKey,
	SLIDE_AUTO,
	SLIDE_DOWN,
	SLIDE_LEFT,
	SLIDE_RIGHT,
	SLIDE_UP,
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
import { getLangSetting, type Key, LANGUAGE_NAMES, type Lang, type LangSetting, setLangSetting, steamLanguage, t, useLanguage } from './i18n';
import {
	clearSoundRaw,
	currentMonitors,
	getSoundDataUri,
	importSoundRaw,
	isBackendOk,
	loadSettings,
	refreshMonitorList,
	saveSettings,
	subscribeBackend,
	subscribeMonitors,
	subscribeSettings,
	SUPPORTED_SOUND_FORMATS,
} from './store';
import { micaStatus, probeMica, subscribeMica } from './mica';
import { invalidateSound } from './sound';
import { sendTestNotification } from './testToast';
import { UpdateCheckField } from './UpdateCheck';

declare global {
	interface Window {
		SP_REACT: {
			useState: <T>(initial: T | (() => T)) => [T, (value: T | ((prev: T) => T)) => void];
			useEffect: (cb: () => void | (() => void), deps?: unknown[]) => void;
			createElement: unknown;
			Fragment: unknown;
		};
	}
	// We compile JSX with `jsxFactory: window.SP_REACT.createElement`, so raw
	// host elements (`<div>`, `<>`) need this stub to satisfy the type-checker.
	namespace JSX {
		// eslint-disable-next-line @typescript-eslint/no-empty-interface
		interface IntrinsicElements { [elem: string]: any; }
	}
}
const { useState, useEffect } = window.SP_REACT;

const opts = <T,>(list: { data: T; label: Key }[]) => list.map((o) => ({ data: o.data, label: t(o.label) }));

const POSITION_OPTIONS: { data: number; label: Key }[] = [
	{ data: POSITION_TOP_RIGHT, label: 'pos.topRight' },
	{ data: POSITION_TOP_LEFT, label: 'pos.topLeft' },
	{ data: POSITION_BOTTOM_RIGHT, label: 'pos.bottomRight' },
	{ data: POSITION_BOTTOM_LEFT, label: 'pos.bottomLeft' },
];

const EFFECT_OPTIONS: { data: string; label: Key }[] = [
	{ data: EFFECT_SLIDE_FADE, label: 'effect.slideFade' },
	{ data: EFFECT_SLIDE, label: 'effect.slide' },
	{ data: EFFECT_FADE, label: 'effect.fade' },
	{ data: EFFECT_SCALE, label: 'effect.scale' },
	{ data: EFFECT_BOUNCE, label: 'effect.bounce' },
];

const SLIDE_DIRECTION_OPTIONS: { data: string; label: Key }[] = [
	{ data: SLIDE_AUTO, label: 'dir.auto' },
	{ data: SLIDE_UP, label: 'dir.up' },
	{ data: SLIDE_DOWN, label: 'dir.down' },
	{ data: SLIDE_LEFT, label: 'dir.left' },
	{ data: SLIDE_RIGHT, label: 'dir.right' },
];

// Slide direction only affects effects that travel.
const effectTravels = (effect: string): boolean =>
	effect === EFFECT_SLIDE || effect === EFFECT_SLIDE_FADE || effect === EFFECT_BOUNCE;

const SECTION_GENERAL = 'general';
const SECTION_OVERLAY = 'overlay';
const SECTION_LOOK = 'look';
const SECTION_SOUNDS = 'sounds';
const SECTION_ADVANCED = 'advanced';
const SECTION_OPTIONS: { data: string; label: Key }[] = [
	{ data: SECTION_GENERAL, label: 'section.general' },
	{ data: SECTION_OVERLAY, label: 'section.overlay' },
	{ data: SECTION_LOOK, label: 'section.look' },
	{ data: SECTION_SOUNDS, label: 'section.sounds' },
	{ data: SECTION_ADVANCED, label: 'section.advanced' },
];

type MarginKey =
	| 'marginTopPx' | 'marginRightPx' | 'marginBottomPx' | 'marginLeftPx'
	| 'overlayMarginTopPx' | 'overlayMarginRightPx' | 'overlayMarginBottomPx' | 'overlayMarginLeftPx';

const soundBtn = { padding: '6px 14px', borderRadius: '2px', background: 'rgba(255,255,255,0.1)', cursor: 'pointer', fontSize: '13px' };

const TestField = () => {
	const [failed, setFailed] = useState(false);
	return (
		<Field label={t('test.label')} description={failed ? t('test.fail') : t('test.desc')}>
			<DialogButton style={{ minWidth: '200px' }} onClick={() => setFailed(!sendTestNotification())}>
				{t('test.button')}
			</DialogButton>
		</Field>
	);
};

const RefreshMonitorsField = ({ count }: { count: number }) => {
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const refresh = () => {
		setBusy(true);
		setFailed(false);
		refreshMonitorList().then((mons) => setFailed(mons.length === 0), () => setFailed(true)).finally(() => setBusy(false));
	};
	return (
		<Field label={t('monitors.label')} description={failed ? t('monitors.fail') : t('monitors.desc', { n: count })}>
			<DialogButton style={{ minWidth: '200px' }} disabled={busy} onClick={refresh}>
				{t('monitors.button')}
			</DialogButton>
		</Field>
	);
};

const LanguageField = () => {
	const [setting, setSetting] = useState<LangSetting>(getLangSetting);
	const [steamLang, setSteamLang] = useState<Lang>('en');
	useEffect(() => { void steamLanguage().then(setSteamLang); }, []);
	return (
		<DropdownItem
			label={t('lang.label')}
			rgOptions={[
				{ data: 'auto', label: t('lang.auto', { lang: LANGUAGE_NAMES[steamLang as Lang] }) },
				{ data: 'en', label: LANGUAGE_NAMES.en },
				{ data: 'pt-BR', label: LANGUAGE_NAMES['pt-BR'] },
			]}
			selectedOption={setting}
			onChange={(o: SingleDropdownOption) => {
				setSetting(o.data as LangSetting);
				void setLangSetting(o.data as LangSetting);
			}}
		/>
	);
};

export const SettingsPanel = () => {
	useLanguage();
	const [settings, setSettings] = useState<Settings | null>(null);
	const [section, setSection] = useState<string>(SECTION_GENERAL);
	const [monitors, setMonitors] = useState<any[]>(currentMonitors());
	const [backendOk, setBackendOk] = useState<boolean>(isBackendOk());
	const [micaOk, setMicaOk] = useState<boolean | null>(micaStatus());

	useEffect(() => {
		loadSettings().then(setSettings);
		const offMonitors = subscribeMonitors(setMonitors);
		if (!currentMonitors().length) void refreshMonitorList();
		const offBackend = subscribeBackend(setBackendOk);
		const offMica = subscribeMica(setMicaOk);
		probeMica();
		// Settings reloaded once the backend answers again.
		const offSettings = subscribeSettings(setSettings);
		return () => { offBackend(); offSettings(); offMica(); offMonitors(); };
	}, []);

	const monitorOptions = [
		{ data: -1, label: t('monitor.auto') },
		...monitors.map((m: any, i: number) => ({
			data: i,
			label: t('monitor.item', { n: i + 1, primary: m.primary ? t('monitor.primary') : '', w: m.right - m.left, h: m.bottom - m.top }),
		})),
	];

	if (!settings) {
		return <DialogControlsSection>{t('loading')}</DialogControlsSection>;
	}

	const update = <K extends SettingsKey>(key: K, value: Settings[K]) => {
		const next: Settings = { ...settings, [key]: value };
		setSettings(next);
		void saveSettings(next);
	};

	const marginSlider = (key: MarginKey, label: Key, disabled: boolean) => (
		<SliderField
			label={t(label)}
			value={settings[key]}
			min={0}
			max={100}
			step={1}
			showValue={true}
			valueSuffix=" px"
			resetValue={DEFAULTS[key]}
			disabled={disabled}
			onChange={(v: number) => update(key, v)}
		/>
	);

	// Steam's HTML file input is blocked in CEF, so use the native picker which returns a path.
	const onPickSound = async (category: string) => {
		try {
			const sc: any = (window as any).SteamClient;
			const path = await sc?.System?.OpenFileDialog?.({
				strTitle: t('sound.pickTitle'),
				rgFilters: [{ strFileTypeName: 'Audio', rFilePatterns: ['*.mp3', '*.wav', '*.ogg', '*.m4a', '*.flac', '*.opus'] }],
			});
			if (!path || typeof path !== 'string') return;
			const res = JSON.parse(await importSoundRaw({ payload: JSON.stringify({ category, path }) }));
			if (res.success) {
				update(soundSettingKey(category) as any, res.file as any);
				invalidateSound(category);
			}
		} catch (_e) { /* backend down or dialog cancelled */ }
	};

	// Removing the custom file makes Steam's original sound play again.
	const onRestoreDefault = async (category: string) => {
		try { await clearSoundRaw({ payload: JSON.stringify({ category }) }); } catch (_e) { /* ignore */ }
		update(soundSettingKey(category) as any, '' as any);
		invalidateSound(category);
	};

	const onPreviewSound = async (category: string) => {
		try {
			const uri = await getSoundDataUri(category);
			if (!uri) return;
			const a = new Audio(uri);
			const own = (settings[soundVolumeKey(category)] as number) / 100;
			a.volume = Math.max(0, Math.min(1, own * (settings.masterVolume / 100)));
			a.play().catch(() => {});
		} catch (_e) { /* ignore */ }
	};

	const percentSlider = (key: SettingsKey, label: string, disabled: boolean, description?: string) => (
		<SliderField
			label={label}
			description={description}
			value={settings[key] as number}
			min={0}
			max={100}
			step={1}
			showValue={true}
			valueSuffix=" %"
			resetValue={100}
			disabled={disabled}
			onChange={(v: number) => update(key as any, v as any)}
		/>
	);

	const soundRow = (category: string, label: Key) => {
		const fileName = settings[soundSettingKey(category)] as string;
		const off = !settings.customSoundsEnabled;
		const btn = (text: Key, onClick: () => void) => (
			<span style={{ ...soundBtn, pointerEvents: off ? 'none' : 'auto' }} onClick={() => { if (!off) onClick(); }}>{t(text)}</span>
		);
		return (
			<>
				<div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '8px 0', opacity: off ? 0.4 : 1 }}>
					<div style={{ display: 'flex', flexDirection: 'column' }}>
						<span>{t(label)}</span>
						<span style={{ opacity: 0.6, fontSize: '12px' }}>{fileName || t('sound.default')}</span>
					</div>
					<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
						{fileName ? btn('sound.play', () => onPreviewSound(category)) : null}
						{btn('sound.choose', () => onPickSound(category))}
						{fileName ? btn('sound.restore', () => onRestoreDefault(category)) : null}
					</div>
				</div>
				{fileName ? percentSlider(soundVolumeKey(category), t('sound.volume'), off) : null}
			</>
		);
	};

	const soundRows = (overlay: boolean) => (
		<>
			{soundRow(soundCatForProfile(SOUND_CAT_MESSAGE, overlay), 'cat.message')}
			{soundRow(soundCatForProfile(SOUND_CAT_GENERAL, overlay), 'cat.general')}
			{soundRow(soundCatForProfile(SOUND_CAT_ACHIEVEMENT, overlay), 'cat.achievement')}
			{soundRow(soundCatForProfile(SOUND_CAT_SCREENSHOT, overlay), 'cat.screenshot')}
			{soundRow(soundCatForProfile(SOUND_CAT_FRIEND_ONLINE, overlay), 'cat.friendOnline')}
			{soundRow(soundCatForProfile(SOUND_CAT_FRIEND_INGAME, overlay), 'cat.friendInGame')}
		</>
	);

	const soundsSection = (
		<DialogControlsSection>
			<ToggleField
				label={t('sounds.toggle')}
				description={t('sounds.toggleDesc', { formats: SUPPORTED_SOUND_FORMATS })}
				checked={settings.customSoundsEnabled}
				onChange={(checked: boolean) => update('customSoundsEnabled', checked)}
			/>
			{percentSlider('masterVolume', t('sounds.master'), !settings.customSoundsEnabled, t('sounds.masterDesc'))}
			<div style={{ fontWeight: 'bold', paddingTop: '12px', paddingBottom: '2px' }}>{t('sounds.desktop')}</div>
			{soundRows(false)}

			<div style={{ fontWeight: 'bold', paddingTop: '14px', paddingBottom: '2px' }}>{t('sounds.ingame')}</div>
			<div style={{ opacity: 0.6, fontSize: '12px', paddingBottom: '2px' }}>{t('sounds.ingameNote')}</div>
			{soundRows(true)}

			<div style={{ opacity: 0.6, fontSize: '12px', paddingTop: '8px' }}>{t('sounds.friendNote')}</div>
		</DialogControlsSection>
	);

	const generalSection = (
		<DialogControlsSection>
			<ToggleField
				label={t('general.enabled')}
				description={t('general.enabledDesc')}
				checked={settings.enabled}
				onChange={(checked: boolean) => update('enabled', checked)}
			/>
			<DropdownItem
				label={t('general.position')}
				description={t('general.positionDesc')}
				rgOptions={opts(POSITION_OPTIONS)}
				selectedOption={settings.position}
				disabled={!settings.enabled}
				onChange={(opt: SingleDropdownOption) => update('position', opt.data as number)}
			/>
			<DropdownItem
				label={t('general.monitor')}
				description={t('general.monitorDesc')}
				rgOptions={monitorOptions}
				selectedOption={settings.monitorIndex}
				disabled={!settings.enabled}
				onChange={(opt: SingleDropdownOption) => update('monitorIndex', opt.data as number)}
			/>
			<RefreshMonitorsField count={monitors.length} />
			<ToggleField
				label={t('general.allMonitors')}
				description={monitors.length > 1 ? t('general.allMonitorsDesc') : t('general.allMonitorsOne')}
				checked={settings.allMonitors}
				disabled={!settings.enabled}
				onChange={(checked: boolean) => update('allMonitors', checked)}
			/>
			<DropdownItem
				label={t('general.animation')}
				description={t('general.animationDesc')}
				rgOptions={opts(EFFECT_OPTIONS)}
				selectedOption={settings.effect}
				disabled={!settings.enabled}
				onChange={(opt: SingleDropdownOption) => update('effect', opt.data as string)}
			/>
			<DropdownItem
				label={t('general.direction')}
				description={t('general.directionDesc')}
				rgOptions={opts(SLIDE_DIRECTION_OPTIONS)}
				selectedOption={settings.slideDirection}
				disabled={!settings.enabled || !effectTravels(settings.effect)}
				onChange={(opt: SingleDropdownOption) => update('slideDirection', opt.data as string)}
			/>
			<SliderField
				label={t('general.duration')}
				description={t('general.durationDesc')}
				value={settings.animDurationMs}
				min={ANIM_DURATION_MIN}
				max={ANIM_DURATION_MAX}
				step={20}
				showValue={true}
				valueSuffix=" ms"
				resetValue={DEFAULTS.animDurationMs}
				disabled={!settings.enabled}
				onChange={(v: number) => update('animDurationMs', v)}
			/>
			{marginSlider('marginTopPx', 'margin.top', !settings.enabled)}
			{marginSlider('marginRightPx', 'margin.right', !settings.enabled)}
			{marginSlider('marginBottomPx', 'margin.bottom', !settings.enabled)}
			{marginSlider('marginLeftPx', 'margin.left', !settings.enabled)}
			<TestField />
		</DialogControlsSection>
	);

	const overlaySection = (
		<DialogControlsSection>
			<ToggleField
				label={t('overlay.toggle')}
				description={t('overlay.toggleDesc')}
				checked={settings.overlayEnabled}
				onChange={(checked: boolean) => update('overlayEnabled', checked)}
			/>
			<DropdownItem
				label={t('general.position')}
				description={t('overlay.positionDesc')}
				rgOptions={opts(POSITION_OPTIONS)}
				selectedOption={settings.overlayPosition}
				disabled={!settings.overlayEnabled}
				onChange={(opt: SingleDropdownOption) => update('overlayPosition', opt.data as number)}
			/>
			<DropdownItem
				label={t('general.monitor')}
				description={t('overlay.monitorDesc')}
				rgOptions={monitorOptions}
				selectedOption={settings.overlayMonitorIndex}
				disabled={!settings.overlayEnabled}
				onChange={(opt: SingleDropdownOption) => update('overlayMonitorIndex', opt.data as number)}
			/>
			<DropdownItem
				label={t('general.animation')}
				description={t('overlay.animationDesc')}
				rgOptions={opts(EFFECT_OPTIONS)}
				selectedOption={settings.overlayEffect}
				disabled={!settings.overlayEnabled}
				onChange={(opt: SingleDropdownOption) => update('overlayEffect', opt.data as string)}
			/>
			<DropdownItem
				label={t('general.direction')}
				description={t('overlay.directionDesc')}
				rgOptions={opts(SLIDE_DIRECTION_OPTIONS)}
				selectedOption={settings.overlaySlideDirection}
				disabled={!settings.overlayEnabled || !effectTravels(settings.overlayEffect)}
				onChange={(opt: SingleDropdownOption) => update('overlaySlideDirection', opt.data as string)}
			/>
			{marginSlider('overlayMarginTopPx', 'margin.top', !settings.overlayEnabled)}
			{marginSlider('overlayMarginRightPx', 'margin.right', !settings.overlayEnabled)}
			{marginSlider('overlayMarginBottomPx', 'margin.bottom', !settings.overlayEnabled)}
			{marginSlider('overlayMarginLeftPx', 'margin.left', !settings.overlayEnabled)}
		</DialogControlsSection>
	);

	const micaCanBlur = micaOk !== false;
	const bgColorText = `hsl(${settings.bgH}, ${settings.bgS}%, ${settings.bgL}%)`;
	const pickColor = () => {
		try {
			showModal(
				<ColorPickerModal
					title={t('look.color')}
					defaultH={settings.bgH}
					defaultS={settings.bgS}
					defaultL={settings.bgL}
					defaultA={settings.bgOpacity / 100}
					onConfirm={(hsla: string) => {
						const m = /hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*(?:,\s*([\d.]+))?/.exec(hsla || '');
						if (!m) return;
						const next: Settings = {
							...settings,
							bgH: Math.round(Number(m[1])),
							bgS: Math.round(Number(m[2])),
							bgL: Math.round(Number(m[3])),
							bgOpacity: m[4] !== undefined ? Math.round(Number(m[4]) * 100) : settings.bgOpacity,
						};
						setSettings(next);
						void saveSettings(next);
					}}
				/> as any,
				window,
			);
		} catch (_e) { /* picker unavailable */ }
	};
	const resetColor = () => {
		const next: Settings = { ...settings, bgH: DEFAULTS.bgH, bgS: DEFAULTS.bgS, bgL: DEFAULTS.bgL };
		setSettings(next);
		void saveSettings(next);
	};

	const lookSection = (
		<DialogControlsSection>
			<ToggleField
				label={t('look.custom')}
				description={t('look.customDesc')}
				checked={settings.bgCustom}
				onChange={(checked: boolean) => update('bgCustom', checked)}
			/>
			{percentSlider('bgOpacity', t('look.opacity'), !settings.bgCustom, t('look.opacityDesc'))}
			<Field label={t('look.color')} description={t('look.colorDesc', { c: bgColorText })}>
				<div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
					<div style={{ width: '28px', height: '28px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.3)', background: `hsla(${settings.bgH}, ${settings.bgS}%, ${settings.bgL}%, ${settings.bgOpacity / 100})` }} />
					<DialogButton style={{ minWidth: '120px' }} disabled={!settings.bgCustom} onClick={pickColor}>{t('look.colorPick')}</DialogButton>
					<DialogButton style={{ minWidth: '120px' }} disabled={!settings.bgCustom} onClick={resetColor}>{t('look.colorReset')}</DialogButton>
				</div>
			</Field>
			<ToggleField
				label={t('look.blur')}
				description={micaCanBlur ? t('look.blurDesc') : `${t('look.blurDesc')} ${t('look.blurMissing')}`}
				checked={settings.bgBlur}
				disabled={!settings.bgCustom}
				onChange={(checked: boolean) => update('bgBlur', checked)}
			/>
			<TestField />
		</DialogControlsSection>
	);

	const advancedSection = (
		<DialogControlsSection>
			<ToggleField
				label={t('adv.debug')}
				description={t('adv.debugDesc')}
				checked={settings.debugMode}
				onChange={(checked: boolean) => update('debugMode', checked)}
			/>
			<LanguageField />
			<UpdateCheckField />
		</DialogControlsSection>
	);

	const sectionContent =
		section === SECTION_OVERLAY ? overlaySection :
		section === SECTION_LOOK ? lookSection :
		section === SECTION_SOUNDS ? soundsSection :
		section === SECTION_ADVANCED ? advancedSection :
		generalSection;

	return (
		<>
			{backendOk ? null : (
				<div style={{ padding: '10px 12px', marginBottom: '10px', borderRadius: '3px', background: 'rgba(255, 170, 0, 0.15)', border: '1px solid rgba(255, 170, 0, 0.5)', fontSize: '13px' }}>
					{t('backend.down')}
				</div>
			)}
			<div style={{ padding: '0 0 8px 0' }}>
				<Dropdown
					rgOptions={opts(SECTION_OPTIONS)}
					selectedOption={section}
					onChange={(opt: SingleDropdownOption) => setSection(opt.data as string)}
				/>
			</div>
			{sectionContent}
		</>
	);
};
