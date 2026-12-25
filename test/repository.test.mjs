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
    'AGENTS.md',
    'ARCHITECHTURE_GUIDE.md',
    'DECISIONS.md',
    'JOURNAL.md',
    'KNOWN_ISSUES.md',
    'MARKET_DATA.md',
    'RESEARCH.md',
    'ROADMAP.md',
    'STATUS.md',
  ]
  const ignored = git('check-ignore', '--no-index', '--', ...paths)
  assert.deepEqual(ignored.split(/\r?\n/), paths)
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
