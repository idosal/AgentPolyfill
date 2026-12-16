# Building AgentPolyfill for Git installs

Pi uses the default branch. OpenCode installations often specify `#main::path:…`.
Plugin marketplaces also read files straight from Git. Keep `main` installable
with no build step.

## Working on source

Use a source checkout for development. Use Node 22, npm, Python 3 and the Bun and
Muse versions in [distribution.yml](../../.github/workflows/distribution.yml).
From the repository root, run

```sh
node tools/distribution/build.mjs --install
node tools/distribution/verify.mjs
node --test tools/distribution/test.mjs
```

Omit `--install` to reuse dependencies from the same lockfiles. The build cleans
the declared outputs, runs the host builders, writes notices, stamps digests
and creates the Muse catalog. It refuses to overwrite a checkout with tracked
runtime files.

- Edit the host's source, build script and `bundle-spec.json`. The Apps and
  Cursor builders generate manifests directly from the package inputs.
- List each generated file in the runtime block of the root [.gitignore](../../.gitignore).
  The build can only add the listed paths to a release.
- Register host tests in [suites.json](suites.json) and the distribution workflow.
  Each job restores the shared artifact before running its checks.

## How an update reaches users

CI packages the generated files as one Git commit on the source revision. Every
test job verifies the parent and file list before checking out that commit.
Test selection includes changes since the last published tree, including
unshipped changes from a failed run.

The upgrade check compares the public install entries with `origin/main`. A
missing Pi registration, renamed OpenCode package, removed marketplace plugin or
missing publisher manifest stops publication. The installer tests take existing
Events plugins through an upgrade and removal on ten host names, including both Cursor and Grok Bot. During the initial
migration, both installer versions must accept the existing files unchanged.

Only a push to `source` can publish a tested tree. The publisher checks for
unreleased native helpers and fetches both branches again. A newer source
revision or an unexpected change to `main` stops publication. A single
fast-forward push advances `main` to the tested tree. The previous distribution
and the source revision are its parents. A retry with the same tree leaves the
published commit alone.

## First deployment

Keep the default branch and installation URLs unchanged. Validate on a separate
branch first. When ready to enable publication, create `source` from a reviewed
migration based on the latest `main`. Direct development pull requests to
`source`. Allow the distribution workflow to advance `main` and protect it
from direct development merges. Never merge a source-only migration directly
into `main`.

For a rollback, revert the source change on `source` and let the checks run
again. A failed build or push leaves the last distribution available.

Tag npm CLI releases on an installable `main` commit. CI packs the CLI once
with that commit as `setupRef`, tests the tarball and publishes the same
tarball. Existing tags and published CLI versions keep their original pins.
