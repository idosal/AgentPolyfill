const windowMs = 60 * 60 * 1000;

// Only an admitted adapter's explicit final reply can drive a submission.
// This journal remembers ordered references and outcomes, never a channel grant.
export function nativeReplyJournal(db, {seal, open, mac, now}) {
    db.exec(`CREATE TABLE IF NOT EXISTS native_replies (
        tag TEXT PRIMARY KEY, expires INTEGER NOT NULL, body BLOB NOT NULL
    ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS native_replies_expiry ON native_replies(expires)`);
    const replace = db.prepare('INSERT OR REPLACE INTO native_replies VALUES (?,?,?)');
    const lookup = db.prepare('SELECT expires,body FROM native_replies WHERE tag=?');
    const prune = () => db.prepare('DELETE FROM native_replies WHERE expires<=?').run(now());
    function get(turn) {
        const tag = mac(['native-turn',turn]);
        const row = lookup.get(tag);
        if (!row || row.expires <= now()) return;
        const {items, opening} = open(['native-reply',tag,row.expires],row.body);
        return {tag,expires:row.expires,items,opening};
    }
    function write(record) {
        const {tag,expires,items,opening} = record;
        replace.run(tag,expires,seal(['native-reply',tag,expires],{items,opening}));
    }
    return {
        get, prune, write,
        answerTag: text => mac(['native-answer',text]),
        begin(turn, operation) {
            prune();
            let record = get(turn);
            if (!record) {
                if (db.prepare('SELECT COUNT(*) AS count FROM native_replies').get().count >= 2048)
                    throw Error('Native reply capacity reached.');
                record = {tag:mac(['native-turn',turn]),expires:now()+windowMs,items:[],opening:[]};
            }
            if (record.items.length + record.opening.length >= 128) throw Error('Native reply capacity reached.');
            record.opening.push(operation);
            write(record);
        },
        settle(attempt, id) {
            if (!attempt) return;
            const record = get(attempt.turn);
            const index = record?.opening.indexOf(attempt.operation) ?? -1;
            if (index < 0) return;
            record.opening.splice(index,1);
            if (id) record.items.push({id});
            if (record.items.length || record.opening.length) write(record);
            else db.prepare('DELETE FROM native_replies WHERE tag=?').run(record.tag);
        },
        confirm(turn,id) {
            const record = get(turn);
            const item = record?.items.find(i => i.id === id);
            if (item?.state === 'submitting') {
                item.state = 'submitted';
                write(record);
            }
        },
    };
}
