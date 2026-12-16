import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {tmpdir} from 'node:os'
import {test} from 'node:test'
import assert from 'node:assert/strict'

const runtime = 'tools/distribution/runtime.mjs'
const manifest = 'polyfills/apps/pi/bundle-manifest.json'
const entry = 'polyfills/apps/pi/extension/dist/index.js'
const claude = 'polyfills/apps/claude-code/bundle-manifest.json'
function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), 'agentpolyfill-promotion-'))
  t.after(() => rmSync(temp, {recursive:true, force:true}))
  const remote = join(temp, 'remote.git')
  const repo = join(temp, 'repo')
  const bundle = join(temp, 'runtime.bundle')
  mkdirSync(repo)
  const exec = (cmd, args, vars = {}) => execFileSync(cmd, args, {
    cwd:repo, encoding:'utf8', stdio:'pipe',
    env:{...process.env, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null', ...vars},
  }).trim()
  const git = (...args) => exec('git', args)
  const run = (...args) => exec(process.execPath, [runtime, ...args])
  const promote = revision => exec(process.execPath, [runtime, 'promote'], {
    GITHUB_REF:'refs/heads/source', GITHUB_SHA:revision,
  })
  const write = (name, data) => {
    mkdirSync(dirname(join(repo, name)), {recursive:true})
    writeFileSync(join(repo, name), typeof data === 'string' ? data : JSON.stringify(data))
  }
  git('init', '-q', '--bare', '--initial-branch=main', remote)
  git('init', '-q', '--initial-branch=main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('remote', 'add', 'origin', remote)
  write(entry, 'old')
  write('package.json', {pi:{extensions:[entry]}})
  git('add', '.')
  git('commit', '-qm', 'Last existing installation')
  git('push', 'origin', 'main')
  git('switch', '-c', 'source')
  git('rm', entry)
  for (const file of [runtime, 'tools/distribution/outputs.mjs', 'tools/distribution/verify.mjs', 'tools/bundle-manifest.mjs'])
    write(file, readFileSync(file, 'utf8'))
  write('.gitignore', '# BEGIN runtime\n/' + [entry, manifest, claude].join('\n/') + '\n# END runtime\n')
  for (const path of ['.agents/plugins', '.github/plugin', '.claude-plugin']) write(path + '/marketplace.json', {plugins:[]})
  write('polyfills/apps/claude-code/README.md', 'documentation')
  const digest = text => createHash('sha256').update(text).digest('hex')
  function candidate(value) {
    git('switch', 'source')
    write('src.js', value)
    git('add', '.')
    git('commit', '-qm', 'Change source')
    git('push', 'origin', 'source')
    const source = git('rev-parse', 'HEAD')
    write(entry, value)
    write(manifest, {extension:'apps', host:'pi', files:[{from:'extension/dist/index.js', to:'index.js', sha256:digest(value)}]})
    write(claude, {extension:'apps', host:'claude-code', files:[{from:'README.md', to:'README.md', sha256:digest('documentation')}]})
    return source
  }
  const live = () => git('--git-dir=' + remote, 'show', 'main:' + entry)
  return {git, run, write, promote, candidate, bundle, live, repo, remote}
}

test('existing Git installs advance atomically and a retry preserves the published commit', t => {
  const {git, run, promote, candidate, bundle, live, write} = fixture(t)
  for (const value of ['one','two']) {
    const source = candidate(value)
    write('unrelated.tmp', 'outside the allowlist')
    const before = live()
    const hash = run('pack', bundle)
    assert.equal(git('status', '--porcelain', '--untracked-files=no'), '')
    run('restore', bundle)
    assert.equal(git('rev-parse','HEAD'), hash)
    assert.equal(git('ls-files', 'unrelated.tmp'), '')
    git('clean','-f','--','unrelated.tmp')
    assert.equal(live(), before)
    promote(source)
    assert.equal(live(), value)
    assert.equal(git('rev-parse', 'origin/main^{tree}'), git('rev-parse', 'HEAD^{tree}'))
    const revision = git('rev-parse','origin/main')
    promote(source)
    assert.equal(git('rev-parse','origin/main'), revision)
  }
})

test('missing files, invalid hashes and a mismatched source revision leave existing users untouched', t => {
  const {run, write, promote, candidate, bundle, live, repo, git} = fixture(t)
  const source = candidate('one')
  rmSync(join(repo, entry))
  assert.throws(() => run('pack', bundle), /ENOENT/)
  write(entry, 'wrong bytes')
  run('pack', bundle)
  run('restore', bundle)
  assert.throws(() => promote(source), /Stale or missing sha256/)
  assert.equal(live(), 'old')
  git('switch', 'source')
  git('commit', '--allow-empty', '-qm', 'Another revision')
  assert.throws(() => run('restore', bundle), /Wrong distribution source/)
  assert.equal(live(), 'old')
})

test('a package with a missing Pi registration cannot replace the live installation', t => {
  const {run, write, promote, candidate, bundle, live} = fixture(t)
  write('package.json', {pi:{extensions:[]}})
  const source = candidate('one')
  run('pack', bundle)
  run('restore', bundle)
  assert.throws(() => promote(source), /Removed Git install entry/)
  assert.equal(live(), 'old')
})

test('a newer source push or an independent change on main blocks promotion', t => {
  const {run, promote, candidate, bundle, live, git} = fixture(t)
  const source = candidate('one')
  run('pack', bundle)
  run('restore', bundle)
  const pending = git('rev-parse', 'HEAD')
  git('switch','source')
  git('commit','--allow-empty','-qm','New source')
  git('push','origin','source')
  git('checkout','--detach',pending)
  assert.throws(() => promote(source), /newer source/)
  assert.equal(live(), 'old')
  const latest = candidate('two')
  run('pack', bundle)
  run('restore', bundle)
  const fresh = git('rev-parse', 'HEAD')
  git('switch','main')
  git('commit','--allow-empty','-qm','Out of band hotfix')
  git('push','origin','main')
  git('checkout','--detach',fresh)
  assert.throws(() => promote(latest), /Unexpected changes/)
  assert.equal(live(), 'old')
})
