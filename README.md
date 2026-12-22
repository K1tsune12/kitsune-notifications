# Kitsune Notifications

A Millennium plugin that moves Steam's notification popups to the screen corner you choose, with margins, stacking, entry/exit animations and custom per-type sounds. Settings apply instantly, no Steam restart needed.

## Features
- Pick any corner: top-right, top-left, bottom-right, bottom-left.
- Set the margin on each side.
- Stacks multiple notifications neatly instead of overlapping them.
- Entry/exit animations: slide, slide + fade, fade, scale or bounce, with a choosable slide direction and duration. The exit is timed to the toast's real end.
- Optional separate position and animation for when you are in a game.
- Choose which monitor toasts appear on (per profile), with the animation confined to that screen.
- Custom sounds per notification type (messages, general, achievements, screenshots, friend online, friend in-game), each with its own volume.
- Separate sound sets for desktop and in-game, and a master volume.
- Send test notification button.
- English and Brazilian Portuguese (follows Steam's language, or pick one).
- If the plugin's backend is not running, your last saved settings keep working (and the panel says so).

## Install
You need [Millennium](https://steambrew.app) installed first.

### Option A - from the release (recommended, no build)
1. Download `kitsune-notifications-v*.zip` from the [latest release](https://github.com/K1tsune12/kitsune-notifications/releases/latest).
2. Extract it into Steam's Millennium plugins folder, so you end up with a `kitsune-notifications` folder inside it:
   - Windows: `C:\Program Files (x86)\Steam\millennium\plugins\`
   - Use your own Steam install path if it differs.
3. Restart Steam.
4. In Steam, open the Millennium settings, go to Plugins, and turn on Kitsune Notifications.

### Option B - build from source
1. Clone this repository and build the plugin:
   ```bash
   pnpm install
   pnpm build
   ```
2. Copy the whole `kitsune-notifications` folder (including the generated `.millennium` folder) into the plugins folder above.
3. Restart Steam and enable it in Millennium > Plugins.

## Configure
Open Millennium, go to Plugins, find Kitsune Notifications and click Configure. There are four sections: General (desktop position, animation, duration, margins and a test button), In-game (optional separate profile while a game runs), Sounds (custom audio per notification type and a master volume), and Advanced (debug logging, language and a check for updates button). Changes save automatically.

## Changelog
- v0.10.2 - The custom background now applies to the first toast after Steam starts too. Before, Steam's toast style could load after the plugin looked for the card, and that toast came out solid.
- v0.10.1 - Show on all monitors: the copies now appear on the same frame as the original and move exactly like it (they follow its entry, exit and position), so both screens stay in step.
- v0.10.0 - Works with the new Steam client: custom sounds now follow Steam's notification type (with the old hooks only as fallbacks), the exit animation is timed to the toast's real end, and every window move passes Steam's DPI. Your last good settings are kept locally and used if the backend is not running, instead of the defaults. Skips toasts that Kitsune Trophy Toasts has taken over. New: Send test notification button, animation duration, Slide + fade effect (the old Slide look; Slide is now a pure slide), master volume, and pt-BR translation with a language choice. Custom toast background: colour, opacity and glass blur behind desktop toasts through Kitsune Mica. A chosen monitor now uses its own scale, so cross-scale setups no longer need a steam.exe DPI override, and the monitor list is retried until the backend answers after a cold start. New Show on all monitors option (desktop toasts mirrored on every other screen, sound once) and a Refresh monitors button. Hooks unload safely.
- v0.9.2 - When Kitsune Trophy Toasts plays its own achievement sound, the custom achievement sound here is skipped, so only one plays. If its sound fails, this one plays instead.
- v0.9.1 - Check for updates button in the Advanced section.
- v0.9.0 - Choose which monitor toasts appear on (per profile), and keep the entry/exit animation on the active screen. Cross-scale monitors need a steam.exe DPI override (see the Monitor setting's note).
- v0.8.0 - Custom sound for screenshots, for both desktop and in-game.
- v0.7.1 - Fixed the message sound playing twice (custom plus Steam's default) and a stray sound at login.
- v0.7.0 - Per-category sound volume, and separate sound sets for desktop and in-game.
- v0.6.0 - Custom sounds per notification type (messages, general, achievements, friend online, friend in-game).
- v0.5.0 - Animation effects (slide, fade, scale, bounce), slide direction, separate in-game animation.
- v0.4.0 - Separate in-game position, new three-section settings panel.
- v0.3.0 - Rewritten for smoother, crash-free repositioning. Added stacking and slide animations.
- v0.2.0 - Choose any corner, adjustable margins.
- v0.1.0 - First release. Moved notifications to the top-right corner.

## License
MIT
