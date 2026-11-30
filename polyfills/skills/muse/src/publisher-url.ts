import { securePublisher } from '../../../../tools/muse-grok/config.ts';

/** Preserve an explicit, credential-free login request when opening a skills publisher. */
export function secureSkillPublisher(value: string): boolean {
    if (securePublisher(value)) return true;
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.search !== '?login' || value.includes('#')) return false;
    return !url.username && !url.password;
}
