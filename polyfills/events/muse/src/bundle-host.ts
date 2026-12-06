import { serve } from '../../codex/src/mcp-server.ts';
import { runMuseBundle as run, type BundleOptions } from './bundle-kit/index.ts';
import { declaration, inspectPlugins, museProfileEnvironment } from './plugin-servers.ts';
import { findMuse, museConfigDir, museManaged, parseMuseServer, projectOverrides, sameTarget, serverChoice } from './muse-config.ts';
import type { Family } from '../../core/src/bundle/family.ts';

export { defineFamily } from '../../core/src/bundle/family.ts';
export type { BundleOptions, Member, OwnerScope, Registration, Service, Tool } from './bundle-kit/index.ts';

export const museHost = {
    findMuse, museConfigDir, museManaged, parseMuseServer, projectOverrides, sameTarget, serverChoice,
    declaration, inspectPlugins, museProfileEnvironment
};

export function runMuseBundle(family: Family, options: BundleOptions) {
    return run(family, options, museHost, serve);
}
