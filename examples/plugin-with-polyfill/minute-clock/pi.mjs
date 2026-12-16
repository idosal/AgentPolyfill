import { fileURLToPath } from 'node:url'

export default function (pi) {
  pi.registerMcpServer('clock', {
    command: 'node',
    args: [fileURLToPath(new URL('./clock.mjs', import.meta.url))],
    exposure: 'direct'
  })
}
