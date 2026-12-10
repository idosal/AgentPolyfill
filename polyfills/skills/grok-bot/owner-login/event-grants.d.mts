import type { PublisherAccess } from '../../../events/core/src/events-client.ts';
export function approvedSources(host: 'muse'|'grok', directory: string, target: string, redactor?: {add(...values: string[]):void}): Map<string,PublisherAccess>;
