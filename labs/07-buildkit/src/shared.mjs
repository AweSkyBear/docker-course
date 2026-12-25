import { nanoid } from 'nanoid'

// Linux platform names as Docker writes them: x64 -> amd64.
const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch] ?? process.arch

export const describe = (service) => ({ service, id: nanoid(8), platform: `${process.platform}/${arch}` })

export function onStop(fn) {
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, fn)
}
