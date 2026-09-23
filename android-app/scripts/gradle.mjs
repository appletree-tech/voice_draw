import { spawnSync } from 'node:child_process';
const tasks = process.argv.slice(2);
if (!tasks.length || tasks.some(task => !/^[a-zA-Z:]+$/.test(task))) throw new Error('Specify Gradle task names.');
const result = spawnSync(process.platform === 'win32' ? 'gradlew.bat' : './gradlew', tasks.concat(['--no-daemon']), { cwd: 'android', stdio: 'inherit', shell: process.platform === 'win32' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
