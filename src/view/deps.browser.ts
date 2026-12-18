import HavokPhysics from '@babylonjs/havok';
import wasmUrl from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import * as core from '@recast-navigation/core';
import * as generators from '@recast-navigation/generators';
import type { WorldDeps } from '../sim/world';

let cached: Promise<WorldDeps> | null = null;

/** Physics and navigation libraries for the browser. Loaded once per page. */
export function loadBrowserDeps(): Promise<WorldDeps> {
  cached ??= (async () => {
    const havok = await HavokPhysics({ locateFile: () => wasmUrl } as never);
    await core.init();
    return { havok, recast: { ...core, ...generators } };
  })();
  return cached;
}
