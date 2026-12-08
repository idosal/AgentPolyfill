import { discoverAuthorizationServerMetadata } from '@modelcontextprotocol/client';
import { revokeGrant } from './revoke.mjs';

export function revokePublisherGrant(profile, record, transport = fetch) {
    return revokeGrant(profile, record, transport, discoverAuthorizationServerMetadata);
}
