import fs from 'node:fs';
import { createRequire } from 'node:module';
import HavokPhysics from '@babylonjs/havok';
import * as core from '@recast-navigation/core';
import * as generators from '@recast-navigation/generators';
import type { WorldDeps } from './world';

let cached: Promise<WorldDeps> | null = null;

/** Physics and navigation libraries for Node (tests only). */
export function loadNodeDeps(): Promise<WorldDeps> {
  cached ??= (async () => {
    const require = createRequire(import.meta.url);
    const wasmPath = require.resolve('@babylonjs/havok/lib/esm/HavokPhysics.wasm');
    const havok = await HavokPhysics({ wasmBinary: fs.readFileSync(wasmPath) } as never);
    await core.init();
    return { havok, recast: { ...core, ...generators } };
  })();
  return cached;
}
