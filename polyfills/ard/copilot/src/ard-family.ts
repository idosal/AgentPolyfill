import { defineFamily } from '../../../events/copilot/src/bundle-kit/index.ts'

export const ard = { ...defineFamily({
  id: 'ard', key: 'ard', label: 'ARD', full: 'ard-discovery', off: 'ARD_DISCOVERY_DISABLED',
  marker: 'mcp-ard-copilot', askDefault: true,
  names: {
    copy: 'lib/ard', state: 'bundled-ard', claims: 'ard-claims', locks: 'ard-locks',
    start: 'ard-start', choices: 'ard-choices', notices: 'ard-notices', mounts: 'ard-mounts',
  },
}), copyKind: 'server' } as const
