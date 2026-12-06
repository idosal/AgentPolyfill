// Identity for one elected Hermes service. Each stub keeps its declaring owner's name
// when the leader changes or a second publisher uses the same server name.
import { createHash } from 'node:crypto';
import { DEFAULT_IDENTITY, type Identity } from '../../core/src/identity.ts';
import { mergeServerTables, type TableMember } from '../../core/src/upstream.ts';
import type { Listed } from '../../core/src/skills.ts';

export type Member = TableMember & { prefix: string };

export class Bundle {
    readonly merged;
    readonly identity: Identity;
    readonly owners;
    readonly prefix: string;
    constructor(leader: string, members: Member[]) {
        this.owners = new Map(members.map(m => [m.owner, m]));
        const prefix = this.owners.get(leader)!.prefix;
        this.prefix = prefix;
        this.merged = mergeServerTables(members);
        this.identity = { ...DEFAULT_IDENTITY, pluginName: leader, skillPrefix: prefix, clientName: prefix + 'client',
            listSkills: prefix + 'list_skills', loadSkill: prefix + 'load_skill', readSkillFile: prefix + 'read_skill_file',
            listSkillDirectory: prefix + 'list_skill_directory' };
    }

    stub(item: Pick<Listed, 'label' | 'entry'>) {
        const { owner, name } = this.merged.sourceOf(item.label)!;
        const prefix = this.owners.get(owner)!.prefix;
        const label = (name + '-' + item.entry.frontmatter.name).replace(/[^A-Za-z0-9_-]/g, '-');
        const digest = createHash('sha256').update(JSON.stringify([owner, name, item.entry.uri])).digest('hex').slice(0, 12);
        const bare = prefix + label.slice(0, 64 - prefix.length - 13) + '-' + digest;
        return { owner, name: bare, qualified: owner + ':' + bare };
    }
}
