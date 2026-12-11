// Imported first by headless.ts: imports are hoisted, so globals must be set up in their own module.
import { installLocksPolyfill } from './locks';
import { installNativeHost } from './native-host';

installNativeHost(globalThis as any);
installLocksPolyfill(globalThis as any);
