// Safe method patching shared by every hook in the plugin.
//
// Each patch keeps a `live` flag: unloading only flips it off and restores the
// original when our wrapper is still the top of the chain. If another plugin
// wrapped on top of us, putting the original back would also tear that plugin's
// hook out, so the wrapper stays in place and just passes calls through.
//
// Every restore function is collected in one teardown list that is also published
// on window, so a reloaded copy of the plugin can undo the old copy's hooks before
// installing its own (no double wrapping).

type Teardown = () => void;

const teardowns: Teardown[] = [];
let isAlive = true;

/** False once this copy of the plugin was torn down: pending retries must stop. */
export const alive = (): boolean => isAlive;

export function onTeardown(fn: Teardown): void {
	teardowns.push(fn);
}

export function teardownAll(): void {
	isAlive = false;
	for (const fn of teardowns.splice(0).reverse()) {
		try { fn(); } catch (_e) { /* keep going */ }
	}
}

/** Walk the prototype chain to the object that owns `prop`. */
export function findOwner(obj: any, prop: string): any {
	let o = obj;
	while (o) {
		if (Object.prototype.hasOwnProperty.call(o, prop)) return o;
		o = Object.getPrototypeOf(o);
	}
	return null;
}

export type Wrapper = (orig: (...args: any[]) => any, live: () => boolean) => (...args: any[]) => any;

/**
 * Replace `owner[prop]` with `make(orig, live)`. Returns a restore function (also
 * registered for teardown), or null when the property is missing or read-only.
 * `register: false` leaves the restore to the caller (per-popup hooks).
 */
export function patchMethod(owner: any, prop: string, make: Wrapper, register = true): Teardown | null {
	if (!owner) return null;
	const orig = owner[prop];
	if (typeof orig !== 'function') return null;
	let live = true;
	const patched = make(orig, () => live);
	try { (patched as any).toString = () => orig.toString(); } catch (_e) { /* cosmetic */ }

	const desc = Object.getOwnPropertyDescriptor(owner, prop);
	let restore: Teardown;
	try {
		if (!desc || desc.writable || typeof desc.set === 'function') {
			owner[prop] = patched;
			if (owner[prop] !== patched) return null;
			restore = () => {
				live = false;
				if (owner[prop] !== patched) return;
				if (desc) owner[prop] = orig;
				else delete owner[prop];
			};
		} else if (desc.configurable) {
			Object.defineProperty(owner, prop, { value: patched, writable: true, configurable: true, enumerable: desc.enumerable });
			restore = () => {
				live = false;
				if (owner[prop] === patched) Object.defineProperty(owner, prop, desc);
			};
		} else {
			return null;
		}
	} catch (_e) {
		return null;
	}
	if (register) onTeardown(restore);
	return restore;
}
