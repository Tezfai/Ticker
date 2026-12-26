import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { test } from 'node:test'

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

test('Expo and the mobile screens use the same React runtime as the renderer', () => {
  const mobile = createRequire(new URL('../apps/mobile/package.json', import.meta.url))
  const renderer = createRequire(mobile.resolve('react-native'))
  assert.equal(mobile.resolve('react'), renderer.resolve('react'))
  assert.equal(mobile('react/package.json').version, mobile('expo/bundledNativeModules.json').react)
})

test('Git tracks the ignore rules and no excluded files', () => {
  assert.equal(git('ls-files', '--', '.gitignore'), '.gitignore')
  assert.equal(git('ls-files', '--cached', '--ignored', '--exclude-from=.gitignore'), '')
})

test('private files and generated output are excluded at all workspace depths', () => {
  const paths = [
    '.env',
    'apps/api/.env.production',
    'apps/mobile/.env.local',
    'workers/secrets/token.json',
    'apps/mobile/signing.keystore',
    'server.pem',
    'data/raw/quotes.json',
    'private-data/export.csv',
    'local.sqlite3-wal',
    'node_modules/example/index.js',
    'apps/mobile/.expo/settings.json',
    'apps/web/.next/cache/file',
    'packages/contracts/dist/index.js',
    'debug.log',
    '.envrc',
    'ticker-firebase-adminsdk-key.json',
    'apps/mobile/ios/Podfile',
    'apps/mobile/android/build.gradle',
    'login.har',
    '.vscode/settings.json',
    'PLAN.md',
    'docs/journal.md',
    'apps/api/notes.md',
    'apps/mobile/README.md',
  ]
  const ignored = git('check-ignore', '--no-index', '--', ...paths)
  assert.deepEqual(ignored.split(/\r?\n/), paths)
})

test('only the four public documents are in Git, now and in every earlier commit', () => {
  const allowed = ['ARCHITECTURE.md', 'DESIGN.md', 'README.md', 'TESTING.md']
  const documents = ['--', '*.md', '*.mdx', '*.doc', '*.docx', '*.pdf']
  assert.deepEqual(git('ls-files', ...documents).split(/\r?\n/), allowed)
  const ever = git('log', '--all', '--format=', '--name-only', ...documents).split(/\r?\n/)
  assert.deepEqual([...new Set(ever.filter(Boolean))].sort(), allowed)
})

test('files that can be committed name no personal mailbox, user folder or home address', () => {
  // Includes new files that are not ignored, so a leak is caught before it is committed.
  const search = (pattern, ...paths) => {
    try {
      return git('grep', '--untracked', '-InE', pattern, '--', ...paths)
    } catch (error) {
      // git grep exits with 1 when nothing matches.
      if (error.status === 1) return ''
      throw error
    }
  }
  const mailbox = '@(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|proton|protonmail)[.]'
  assert.equal(
    search(`[[:alnum:]]${mailbox}|[A-Za-z]:[\\/]+Users[\\/]|/(Users|home)/[a-z]`, '.'),
    '',
  )
  const home = '(^|[^0-9.])(10|192[.]168|172[.](1[6-9]|2[0-9]|3[01]))[.][0-9]+[.][0-9]+'
  assert.equal(search(home, '*.md', '*.json', '.env.example', ':!package-lock.json'), '')
})

test('templates, lockfiles and source paths remain visible to Git', () => {
  const paths = [
    '.env.example',
    'apps/api/.env.example',
    'package-lock.json',
    'README.md',
    'ARCHITECTURE.md',
    'DESIGN.md',
    'TESTING.md',
    'apps/mobile/app.config.ts',
    'supabase/migrations/0001_initial.sql',
  ]
  const required = [
    '.env.example',
    'ARCHITECTURE.md',
    'DESIGN.md',
    'README.md',
    'TESTING.md',
    'package-lock.json',
  ]
  const visible = git('ls-files', '--cached', '--others', '--exclude-standard', '--', ...required)
  assert.deepEqual(visible.split(/\r?\n/), required)
  // Include one ignored control so check-ignore returns success.
  assert.equal(git('check-ignore', '--no-index', '--', '.env', ...paths), '.env')
})
