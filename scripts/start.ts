import { spawn } from 'node:child_process'

// Starts the API and the Expo server together. Ctrl+C stops both.
const parts = ['api', 'mobile'].map((name) => ({
  name,
  // npm is a script on Windows, so it needs a shell.
  child: spawn(`npm run ${name}`, {
    shell: true,
    stdio: name === 'mobile' ? 'inherit' : ['ignore', 'inherit', 'inherit'],
  }),
}))
for (const { name, child } of parts)
  child.on('exit', (code) => {
    if (!code) return
    console.error(`\n"npm run ${name}" stopped with code ${code}. The other one is still running.`)
    process.exitCode = 1
  })
