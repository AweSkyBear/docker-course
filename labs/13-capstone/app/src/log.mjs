// One JSON object per line on stdout. Docker collects it; the app never touches log files.
export function log(level, msg, fields = {}) {
  process.stdout.write(JSON.stringify({ time: new Date().toISOString(), level, msg, ...fields }) + '\n')
}
