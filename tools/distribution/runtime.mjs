// The only handoff between build, test and publication is a Git bundle.
// The candidate is exactly one commit on top of the source revision.
import {execFileSync} from 'node:child_process'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {outputs, verifyPaths} from './outputs.mjs'

const git = (...args) => execFileSync('git', [
  '-c', 'user.name=github-actions[bot]',
  '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
  '-c', 'core.autocrlf=false', ...args,
], {encoding:'utf8', maxBuffer: 8 * 1024 * 1024}).trimEnd()
const ref = 'refs/agentpolyfill/candidate'
const revision = name => git('rev-parse', '--verify', name)
const title = sha => 'AgentPolyfill distribution for ' + sha
const [command, file] = process.argv.slice(2)
const paths = outputs()

function checkCandidate(source, candidate) {
  if (git('show', '-s', '--format=%P', candidate) !== source) throw Error('Wrong distribution source')
  const changes = git('diff-tree', '--no-commit-id', '--no-renames', '--name-status', '-r', source, candidate)
  if (changes !== paths.map(path => 'A\t' + path).sort().join('\n'))
    throw Error('Distribution must add exactly the declared files')
}

function pack() {
  const source = revision('HEAD')
  git('diff', '--quiet', 'HEAD', '--')
  verifyPaths(paths)
  const temp = mkdtempSync(join(tmpdir(), 'agentpolyfill-index-'))
  const index = process.env.GIT_INDEX_FILE
  try {
    // Never stage a developer's work, even if packaging fails.
    process.env.GIT_INDEX_FILE = join(temp, 'index')
    git('read-tree', source)
    git('add', '--force', '--', ...paths)
    const candidate = git('commit-tree', git('write-tree'), '-p', source, '-m', title(source))
    checkCandidate(source, candidate)
    git('update-ref', ref, candidate, '')
    try {
      git('bundle', 'create', resolve(file), ref, '^' + source)
    } finally {
      git('update-ref', '-d', ref, candidate)
    }
    console.log(candidate)
  } finally {
    if (index === undefined) delete process.env.GIT_INDEX_FILE
    else process.env.GIT_INDEX_FILE = index
    rmSync(temp, {recursive:true, force:true})
  }
}

function restore() {
  const source = revision('HEAD')
  git('bundle', 'verify', resolve(file))
  git('fetch', '--no-tags', resolve(file), ref)
  const candidate = revision('FETCH_HEAD')
  checkCandidate(source, candidate)
  git('checkout', '--detach', candidate)
  verifyPaths(paths)
  console.log('Testing ' + candidate)
}

function promote() {
  const source = process.env.GITHUB_SHA
  if (process.env.GITHUB_REF !== 'refs/heads/source' || !/^[0-9a-f]{40}$/.test(source))
    throw Error('Only source can publish')
  const candidate = revision('HEAD')
  checkCandidate(source, candidate)
  verifyPaths(paths)
  git('diff', '--quiet', candidate, '--')
  git('fetch', '--no-tags', 'origin', 'refs/heads/main:refs/remotes/origin/main',
    'refs/heads/source:refs/remotes/origin/source')
  if (revision('origin/source') !== source) throw Error('A newer source commit exists')
  const previous = revision('origin/main')
  execFileSync(process.execPath, ['tools/distribution/verify.mjs', '--release', '--upgrade'], {stdio:'inherit'})
  const tree = revision(candidate + '^{tree}')
  // Bootstrap only from a descendant of live main. Later promotions require
  // the previous automatic publication, never a manual change to main.
  if (git('merge-base', previous, source) !== previous) {
    const parents = git('show', '-s', '--format=%P', previous).split(' ')
    if (parents.length !== 2 || git('show', '-s', '--format=%s', previous) !== title(parents[1])
      || git('merge-base', parents[1], source) !== parents[1])
      throw Error('Unexpected changes on main. Reconcile them in source before publishing.')
    if (parents[1] === source) {
      if (revision(previous + '^{tree}') !== tree) throw Error('A different build is already published for this source')
      console.log('Already published')
      return
    }
  }
  const published = git('commit-tree', tree, '-p', previous, '-p', source, '-m', title(source))
  // A concurrent push will be rejected. No force push, partial update, or new tag.
  git('push', 'origin', published + ':refs/heads/main')
  console.log('Published ' + published)
}

if (command === 'pack' && file) pack()
else if (command === 'restore' && file) restore()
else if (command === 'promote' && !file) promote()
else throw Error('Expected pack <bundle>, restore <bundle>, or promote')
