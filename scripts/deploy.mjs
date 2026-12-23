// Builds the app and publishes dist/ as the gh-pages branch of origin.
// The branch holds only build output, so each deploy replaces it.
import { execFileSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' && command === 'npm' });
const remote = execFileSync('git', ['remote', 'get-url', 'origin']).toString().trim();

run('npm', ['run', 'build']);
writeFileSync('dist/.nojekyll', '');
run('git', ['init', '-q', '-b', 'gh-pages'], 'dist');
run('git', ['add', '-A'], 'dist');
run('git', ['commit', '-q', '-m', 'deploy: build output'], 'dist');
run('git', ['push', '-f', '-q', remote, 'gh-pages'], 'dist');
rmSync('dist/.git', { recursive: true, force: true });
