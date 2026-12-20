// Minimal i18n: English + Brazilian Portuguese, like the Decky siblings. The
// language follows Steam's UI language unless one is picked in the panel
// (stored in localStorage; it is only a display preference).

export type Lang = 'en' | 'pt-BR';
export type LangSetting = 'auto' | Lang;

const en = {
	'section.general': 'General',
	'section.overlay': 'In-game',
	'section.sounds': 'Sounds',
	'section.advanced': 'Advanced',
	'section.look': 'Background',
	'look.custom': 'Custom background',
	'look.customDesc': "Replace Steam's toast background with your own colour and transparency (desktop and in-game).",
	'look.opacity': 'Background opacity',
	'look.opacityDesc': 'Lower is more see-through.',
	'look.color': 'Background colour',
	'look.colorDesc': 'Current: {c}',
	'look.colorPick': 'Choose colour',
	'look.colorReset': 'Steam default',
	'look.blur': 'Blur behind (Kitsune Mica)',
	'look.blurDesc': 'Frosted glass behind desktop toasts, done by Kitsune Mica. In-game toasts are drawn inside the game, so they can only be see-through.',
	'look.blurMissing': 'Kitsune Mica (a version that can blur toasts) did not answer, so toasts are only see-through for now.',
	'loading': 'Loading settings…',
	'backend.down': "The plugin's backend is not running, so settings cannot be read from or saved to disk right now. Your last saved settings are in use and changes apply for this session only. Restarting Steam fixes it.",

	'pos.topRight': 'Top right',
	'pos.topLeft': 'Top left',
	'pos.bottomRight': 'Bottom right',
	'pos.bottomLeft': 'Bottom left',

	'effect.slide': 'Slide',
	'effect.slideFade': 'Slide + fade',
	'effect.fade': 'Fade',
	'effect.scale': 'Scale',
	'effect.bounce': 'Bounce',

	'dir.auto': 'Auto (from corner)',
	'dir.up': 'Up',
	'dir.down': 'Down',
	'dir.left': 'Left',
	'dir.right': 'Right',

	'general.enabled': 'Enabled',
	'general.enabledDesc': 'Move new notification toasts to the chosen corner.',
	'general.position': 'Position',
	'general.positionDesc': 'Corner where toasts appear.',
	'general.monitor': 'Monitor',
	'general.monitorDesc': 'Which screen desktop toasts appear on. Automatic uses wherever Steam places them. A monitor with a different Windows scale (%) is handled: the toast gets that monitor\'s own size.',
	'general.animation': 'Animation',
	'general.animationDesc': 'Entry/exit effect for toasts. Slide, Slide + fade and Bounce move off-screen; Fade and Scale stay in place.',
	'general.direction': 'Slide direction',
	'general.directionDesc': 'Direction toasts slide from/to. Auto follows the chosen corner. Only applies to Slide, Slide + fade and Bounce.',
	'general.duration': 'Animation duration',
	'general.durationDesc': 'Length of the entry and exit animation (desktop and in-game).',
	'margin.top': 'Top margin',
	'margin.right': 'Right margin',
	'margin.bottom': 'Bottom margin',
	'margin.left': 'Left margin',

	'test.label': 'Test',
	'test.desc': 'Shows a sample notification (a download complete toast) with the current settings.',
	'test.button': 'Send test notification',
	'test.fail': 'Steam did not accept the test notification.',

	'monitor.auto': 'Automatic (current screen)',
	'monitors.label': 'Monitor list',
	'monitors.desc': '{n} monitor(s) found. Refresh after plugging in, removing or rearranging a screen.',
	'monitors.fail': 'Could not read the monitors (backend not answering). Try again in a moment.',
	'monitors.button': 'Refresh monitors',
	'general.allMonitors': 'Show on all monitors',
	'general.allMonitorsDesc': 'Desktop toasts also appear on every other monitor, at the same corner, each at its own scale. The sound plays once. Toasts inside the game overlay stay on the game\'s screen.',
	'general.allMonitorsOne': 'Only one monitor found. Plug in another screen and press Refresh monitors.',
	'monitor.item': 'Monitor {n}{primary} - {w}x{h}',
	'monitor.primary': ' (primary)',

	'overlay.toggle': 'Use different settings while playing',
	'overlay.toggleDesc': 'When on, notifications use a separate corner and margins while a game is running.',
	'overlay.positionDesc': 'Corner used while a game is running.',
	'overlay.monitorDesc': 'Which screen toasts appear on while a game is running, when they show as desktop toasts (toasts inside the game overlay stay on the game\'s screen).',
	'overlay.animationDesc': 'Entry/exit effect used while a game is running.',
	'overlay.directionDesc': 'Direction toasts slide while a game is running. Auto follows the chosen corner. Only applies to Slide, Slide + fade and Bounce.',

	'sounds.toggle': 'Custom notification sounds',
	'sounds.toggleDesc': 'Play your own sound per notification type. Supported formats: {formats}.',
	'sounds.master': 'Master volume',
	'sounds.masterDesc': 'Scales every custom sound.',
	'sounds.desktop': 'Desktop',
	'sounds.ingame': 'In-game',
	'sounds.ingameNote': 'Used while a game is running, when "Use different settings while playing" is on (In-game tab).',
	'sounds.friendNote': "Note: the friend sounds ride on Steam's own friend events, which have a long-standing, well-known Steam bug - the sound can play with no notification, be delayed, or fire in bursts. That timing is Steam's, not the plugin's.",
	'sound.default': 'Default Steam sound',
	'sound.play': 'Play',
	'sound.choose': 'Choose',
	'sound.restore': 'Restore default',
	'sound.volume': 'Volume',
	'sound.pickTitle': 'Choose notification sound',

	'cat.message': 'Messages',
	'cat.general': 'General notifications',
	'cat.achievement': 'Achievements',
	'cat.screenshot': 'Screenshot',
	'cat.friendOnline': 'Friend came online',
	'cat.friendInGame': 'Friend started a game',

	'adv.debug': 'Debug logging',
	'adv.debugDesc': "Write diagnostic events to the plugin's log file (and the console). Useful when reporting issues.",
	'lang.label': 'Language',
	'lang.auto': 'Automatic ({lang})',

	'update.label': 'Updates',
	'update.installed': 'Installed: v{v}',
	'update.check': 'Check for updates',
	'update.checking': 'Checking...',
	'update.current': 'Up to date (v{v})',
	'update.error': 'Could not check: {e}',
	'update.available': 'Update available: v{v}',
	'update.open': 'Open release v{v}',
};

export type Key = keyof typeof en;

const ptBR: Record<Key, string> = {
	'section.general': 'Geral',
	'section.overlay': 'Em jogo',
	'section.sounds': 'Sons',
	'section.advanced': 'Avançado',
	'section.look': 'Fundo',
	'look.custom': 'Fundo personalizado',
	'look.customDesc': 'Troca o fundo das notificações do Steam pela sua cor e transparência (desktop e em jogo).',
	'look.opacity': 'Opacidade do fundo',
	'look.opacityDesc': 'Quanto menor, mais transparente.',
	'look.color': 'Cor do fundo',
	'look.colorDesc': 'Atual: {c}',
	'look.colorPick': 'Escolher cor',
	'look.colorReset': 'Padrão do Steam',
	'look.blur': 'Desfoque atrás (Kitsune Mica)',
	'look.blurDesc': 'Vidro fosco atrás das notificações do desktop, feito pelo Kitsune Mica. Em jogo as notificações são desenhadas dentro do jogo, então só ficam transparentes.',
	'look.blurMissing': 'O Kitsune Mica (uma versão que desfoca notificações) não respondeu, então por enquanto as notificações ficam só transparentes.',
	'loading': 'Carregando configurações…',
	'backend.down': 'O backend do plugin não está rodando, então as configurações não podem ser lidas nem salvas no disco agora. As últimas configurações salvas estão em uso e as mudanças valem só nesta sessão. Reiniciar o Steam resolve.',

	'pos.topRight': 'Canto superior direito',
	'pos.topLeft': 'Canto superior esquerdo',
	'pos.bottomRight': 'Canto inferior direito',
	'pos.bottomLeft': 'Canto inferior esquerdo',

	'effect.slide': 'Deslizar',
	'effect.slideFade': 'Deslizar + esmaecer',
	'effect.fade': 'Esmaecer',
	'effect.scale': 'Zoom',
	'effect.bounce': 'Quicar',

	'dir.auto': 'Automática (pelo canto)',
	'dir.up': 'Para cima',
	'dir.down': 'Para baixo',
	'dir.left': 'Para a esquerda',
	'dir.right': 'Para a direita',

	'general.enabled': 'Ativado',
	'general.enabledDesc': 'Move as novas notificações para o canto escolhido.',
	'general.position': 'Posição',
	'general.positionDesc': 'Canto onde as notificações aparecem.',
	'general.monitor': 'Monitor',
	'general.monitorDesc': 'Em qual tela as notificações do desktop aparecem. Automático usa onde o Steam as coloca. Monitores com escala do Windows (%) diferente funcionam: a notificação fica no tamanho certo daquele monitor.',
	'general.animation': 'Animação',
	'general.animationDesc': 'Efeito de entrada/saída. Deslizar, Deslizar + esmaecer e Quicar saem da tela; Esmaecer e Zoom ficam no lugar.',
	'general.direction': 'Direção do deslize',
	'general.directionDesc': 'De onde/para onde a notificação desliza. Automática segue o canto escolhido. Vale só para Deslizar, Deslizar + esmaecer e Quicar.',
	'general.duration': 'Duração da animação',
	'general.durationDesc': 'Tempo da animação de entrada e de saída (desktop e em jogo).',
	'margin.top': 'Margem de cima',
	'margin.right': 'Margem da direita',
	'margin.bottom': 'Margem de baixo',
	'margin.left': 'Margem da esquerda',

	'test.label': 'Teste',
	'test.desc': 'Mostra uma notificação de exemplo (download concluído) com as configurações atuais.',
	'test.button': 'Enviar notificação de teste',
	'test.fail': 'O Steam não aceitou a notificação de teste.',

	'monitor.auto': 'Automático (tela atual)',
	'monitors.label': 'Lista de monitores',
	'monitors.desc': '{n} monitor(es) encontrado(s). Atualize depois de conectar, remover ou reorganizar uma tela.',
	'monitors.fail': 'Não deu para ler os monitores (o backend não respondeu). Tente de novo em instantes.',
	'monitors.button': 'Atualizar monitores',
	'general.allMonitors': 'Mostrar em todos os monitores',
	'general.allMonitorsDesc': 'As notificações do desktop aparecem também em todos os outros monitores, no mesmo canto, cada uma na escala do seu monitor. O som toca uma vez só. As que aparecem dentro do overlay do jogo ficam na tela do jogo.',
	'general.allMonitorsOne': 'Só um monitor encontrado. Conecte outra tela e aperte Atualizar monitores.',
	'monitor.item': 'Monitor {n}{primary} - {w}x{h}',
	'monitor.primary': ' (principal)',

	'overlay.toggle': 'Usar outras configurações durante o jogo',
	'overlay.toggleDesc': 'Quando ligado, as notificações usam outro canto e outras margens enquanto um jogo está aberto.',
	'overlay.positionDesc': 'Canto usado enquanto um jogo está aberto.',
	'overlay.monitorDesc': 'Em qual tela as notificações aparecem durante o jogo, quando surgem como notificações do desktop (as que aparecem dentro do overlay do jogo ficam na tela do jogo).',
	'overlay.animationDesc': 'Efeito de entrada/saída durante o jogo.',
	'overlay.directionDesc': 'Direção do deslize durante o jogo. Automática segue o canto escolhido. Vale só para Deslizar, Deslizar + esmaecer e Quicar.',

	'sounds.toggle': 'Sons de notificação personalizados',
	'sounds.toggleDesc': 'Toca o seu próprio som para cada tipo de notificação. Formatos aceitos: {formats}.',
	'sounds.master': 'Volume geral',
	'sounds.masterDesc': 'Ajusta todos os sons personalizados.',
	'sounds.desktop': 'Desktop',
	'sounds.ingame': 'Em jogo',
	'sounds.ingameNote': 'Usados enquanto um jogo está aberto, quando "Usar outras configurações durante o jogo" está ligado (aba Em jogo).',
	'sounds.friendNote': 'Obs.: os sons de amigos dependem dos eventos de amigos do próprio Steam, que têm um bug antigo e conhecido: o som pode tocar sem notificação, atrasar ou vir em rajadas. Esse tempo é do Steam, não do plugin.',
	'sound.default': 'Som padrão do Steam',
	'sound.play': 'Tocar',
	'sound.choose': 'Escolher',
	'sound.restore': 'Restaurar padrão',
	'sound.volume': 'Volume',
	'sound.pickTitle': 'Escolher som de notificação',

	'cat.message': 'Mensagens',
	'cat.general': 'Notificações gerais',
	'cat.achievement': 'Conquistas',
	'cat.screenshot': 'Captura de tela',
	'cat.friendOnline': 'Amigo ficou online',
	'cat.friendInGame': 'Amigo começou a jogar',

	'adv.debug': 'Log de depuração',
	'adv.debugDesc': 'Grava eventos de diagnóstico no log do plugin (e no console). Útil para relatar problemas.',
	'lang.label': 'Idioma',
	'lang.auto': 'Automático ({lang})',

	'update.label': 'Atualizações',
	'update.installed': 'Instalada: v{v}',
	'update.check': 'Procurar atualizações',
	'update.checking': 'Procurando...',
	'update.current': 'Atualizado (v{v})',
	'update.error': 'Não deu para verificar: {e}',
	'update.available': 'Atualização disponível: v{v}',
	'update.open': 'Abrir release v{v}',
};

const TABLES: Record<Lang, Record<Key, string>> = { en, 'pt-BR': ptBR };

/** Language names are always shown in their own language. */
export const LANGUAGE_NAMES: Record<Lang, string> = { en: 'English', 'pt-BR': 'Português (Brasil)' };

const SETTING_KEY = 'kitsune-notifications:lang';

let current: Lang = 'en';
const listeners = new Set<() => void>();

export function t(key: Key, vars?: Record<string, string | number>): string {
	let s = TABLES[current][key] ?? en[key] ?? key;
	if (vars) for (const k of Object.keys(vars)) s = s.split(`{${k}}`).join(String(vars[k]));
	return s;
}

/** The language Steam itself uses (for "Automatic"). */
export async function steamLanguage(): Promise<Lang> {
	try {
		const lang: string = await (window as any).SteamClient.Settings.GetCurrentLanguage();
		return lang === 'brazilian' || lang === 'portuguese' ? 'pt-BR' : 'en';
	} catch (_e) {
		return 'en';
	}
}

export function getLangSetting(): LangSetting {
	try {
		const v = localStorage.getItem(SETTING_KEY);
		return v === 'en' || v === 'pt-BR' ? v : 'auto';
	} catch (_e) {
		return 'auto';
	}
}

async function apply(setting: LangSetting): Promise<void> {
	current = setting === 'auto' ? await steamLanguage() : setting;
	listeners.forEach((l) => { try { l(); } catch (_e) { /* ignore */ } });
}

export function initLanguage(): Promise<void> {
	return apply(getLangSetting());
}

export function setLangSetting(setting: LangSetting): Promise<void> {
	try {
		if (setting === 'auto') localStorage.removeItem(SETTING_KEY);
		else localStorage.setItem(SETTING_KEY, setting);
	} catch (_e) { /* the language still changes for this session */ }
	return apply(setting);
}

/** Re-render the calling component when the language changes. */
export function useLanguage(): Lang {
	const { useState, useEffect } = window.SP_REACT;
	const [, setTick] = useState(0);
	useEffect(() => {
		const l = () => setTick((x: number) => x + 1);
		listeners.add(l);
		return () => { listeners.delete(l); };
	}, []);
	return current;
}
