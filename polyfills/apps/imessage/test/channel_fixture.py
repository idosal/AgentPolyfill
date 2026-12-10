"""Isolate the official iMessage channel in a synthetic database with a local send shim."""
import json
import shutil
import shlex
import sqlite3


def prepare_channel(root, work, server_script, bun, socket, chat, peer):
    official = work / "official"
    official.mkdir()
    shutil.copyfile(server_script, official / "server.ts")
    (official / "node_modules").symlink_to(root / "node_modules", target_is_directory=True)
    (official / "access.json").write_text(json.dumps({"dmPolicy":"allowlist","allowFrom":[peer],"groups":{}}))
    db = official / "test.sqlite"
    with sqlite3.connect(db) as conn:
        conn.executescript("""
            CREATE TABLE message(guid,text,attributedBody,date,is_from_me,cache_has_attachments,service,handle_id,account);
            CREATE TABLE handle(id); CREATE TABLE chat(guid,display_name,style);
            CREATE TABLE chat_message_join(chat_id,message_id); CREATE TABLE chat_handle_join(chat_id,handle_id);
            CREATE TABLE attachment(filename,mime_type,transfer_name); CREATE TABLE message_attachment_join(message_id,attachment_id);
            INSERT INTO chat_handle_join VALUES(1,1);
        """)
        conn.execute("INSERT INTO handle VALUES(?)", (peer,))
        conn.execute("INSERT INTO chat VALUES(?,?,45)", (chat, "fixture"))
    # Record the outgoing AppleScript argument locally. No personal iMessage database or recipient participates.
    bin_dir = official / "bin"
    bin_dir.mkdir()
    shim = bin_dir / "osascript"
    shim.write_text('#!/bin/sh\ncat >/dev/null\nprintf "%s\\n" "$2" >> ' + shlex.quote(str(work / 'outgoing')) + '\n')
    shim.chmod(0o700)
    channel = work / "claude.json"
    channel.write_text(json.dumps({"socket": socket, "channel": {"command": bun, "args": [str(official / "server.ts")],
                   "env": {"PATH": str(bin_dir) + ":/usr/bin:/bin", "IMESSAGE_DB_PATH": str(db), "IMESSAGE_STATE_DIR": str(official),
                           "IMESSAGE_ACCESS_MODE": "static"}}}))
    return channel, db
