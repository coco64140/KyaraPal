// Flags and bridges that the hosts (Android shim, desktop preload, injector) put on globalThis.
export {};

declare global {
  var __kmAndroidShimReady: boolean | undefined;
  var __kmAndroidMultiAccount: boolean | undefined;
  var __kmMobileLiveVisible: boolean | undefined;
  /** Desktop preload bridge (desktop/src/preload/kyara-preload.ts), checked in api.ts. */
  var __kmDesktopHub: unknown;
  var __kmSharedRateLimit: { getCooldownUntil?: () => number; reportCooldown?: (untilMs: number) => void } | undefined;
  var __kyaraManagerInjected: boolean | undefined;
  var __kyaraManagerRuntime: unknown;
}
