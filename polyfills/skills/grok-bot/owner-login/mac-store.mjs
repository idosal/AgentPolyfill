// Security.framework accepts binary item data on a private pipe. The command
// line contains only the fixed program, operation, Keychain path and account.
import { execFile } from 'node:child_process';
import { acquireProfile } from './profile-lock.mjs';

const unavailable = () => Error('macOS Keychain is unavailable or refused access.');
const program = `
require 'fiddle/import'
module Keychain
  extend Fiddle::Importer
  dlload '/System/Library/Frameworks/Security.framework/Security'
  extern 'int SecKeychainSetUserInteractionAllowed(unsigned char)'
  extern 'int SecKeychainOpen(char*, void*)'
  extern 'int SecKeychainGetStatus(void*, void*)'
  extern 'int SecKeychainFindGenericPassword(void*, unsigned int, char*, unsigned int, char*, void*, void*, void*)'
  extern 'int SecKeychainAddGenericPassword(void*, unsigned int, char*, unsigned int, char*, unsigned int, void*, void*)'
  extern 'int SecKeychainItemModifyAttributesAndData(void*, void*, unsigned int, void*)'
  extern 'int SecKeychainItemDelete(void*)'
end
def output_pointer
  Fiddle::Pointer.malloc(Fiddle::SIZEOF_VOIDP)
end
def checked(status)
  exit 1 unless status == 0
end
action, file, account = ARGV
service = 'org.agentpolyfill.codex.publisher.v1'
checked Keychain.SecKeychainSetUserInteractionAllowed(0)
chain = output_pointer
checked Keychain.SecKeychainOpen(file, chain)
exit 1 if chain.ptr.null?
flags = Fiddle::Pointer.malloc(4)
checked Keychain.SecKeychainGetStatus(chain.ptr, flags)
# An unlocked, readable, writable Keychain is required even to offer sign-in.
exit 1 unless (flags[0,4].unpack1('L') & 7) == 7
lookup = [chain.ptr, service.bytesize, service, account.bytesize, account]
item = output_pointer
length = Fiddle::Pointer.malloc(4)
bytes = output_pointer
status = Keychain.SecKeychainFindGenericPassword(*lookup, length, bytes, item)
if action == 'write'
  data = STDIN.binmode.read
  if status == -25300
    checked Keychain.SecKeychainAddGenericPassword(*lookup, data.bytesize, data, nil)
  else
    checked status
    checked Keychain.SecKeychainItemModifyAttributesAndData(item.ptr, nil, data.bytesize, data)
  end
elsif status == -25300
  exit 44
else
  checked status
  if action == 'read'
    STDOUT.binmode.write(bytes.ptr.to_s(length[0,4].unpack1('L')))
  elsif action == 'delete'
    checked Keychain.SecKeychainItemDelete(item.ptr)
  else
    exit 1
  end
end
`;
function run(file, args, input) {
    return new Promise((resolve, reject) => {
        const child = execFile(file, args, { timeout: 15000, maxBuffer: 512 * 1024,
            env: { PATH:'/usr/bin:/bin', HOME:process.env.HOME } }, (error, stdout) => {
            if (error?.code === 44) return resolve(undefined);
            if (error) return reject(unavailable());
            resolve(stdout);
        });
        child.stdin.on('error', () => {});
        child.stdin.end(input);
    });
}
export function macStore(key, file) {
    if (process.platform !== 'darwin' || !/^[a-f0-9]{64}$/.test(key)) throw unavailable();
    async function item(action, record) {
        const target = file ?? (await run('/usr/bin/security', ['default-keychain','-d','user'])).trim().replace(/^"|"$/g,'');
        if (!target.startsWith('/') || /[\r\n\0]/.test(target)) throw unavailable();
        return run('/usr/bin/ruby', ['--disable-gems','-e',program,'--',action,target,key], record);
    }
    async function write(record) {
        await item('write',JSON.stringify(record));
    }
    const forget = () => item('delete');
    return {
        async read() {
            const value = await item('read');
            if (value === undefined) return;
            const record = JSON.parse(value);
            if (record.pending !== true) return record;
        },
        write, forget,
        async checkWritable() { await write({pending:true}); await forget(); },
        async serializeRefresh(fn) {
            const release = await acquireProfile({key});
            try { return await fn(); } finally { release(); }
        }
    };
}
