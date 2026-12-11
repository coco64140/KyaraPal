// Imported first by headless.ts: imports are hoisted, so globals must be set up in their own module.
import { installLocksPolyfill } from './locks';
import { installNativeHost, type HostGlobals } from './native-host';

// The host replaces browser globals that the DOM typings declare differently.
installNativeHost(globalThis as unknown as HostGlobals);
installLocksPolyfill(globalThis as unknown as Parameters<typeof installLocksPolyfill>[0]);
