import type { EngineInterface } from 'claude-code'
import { familyHost } from '../bundle-host'

/** Claude inspects each engine call at its source. Only these operations reach a service callback. */
export function bundleHost($: EngineInterface) {
  return {
    plugin: { get name() { return $.plugin.name }, get root() { return $.plugin.root } },
    clock: {
      after: (...args: Parameters<typeof $.clock.after>) => $.clock.after(...args),
      sleep: (...args: Parameters<typeof $.clock.sleep>) => $.clock.sleep(...args),
      now: () => $.clock.now(),
    },
    command: {
      register: (...args: Parameters<typeof $.command.register>) => $.command.register(...args),
      run: (...args: Parameters<typeof $.command.run>) => $.command.run(...args),
    },
    ...familyHost($),
    fs: {
      exists: (...args: Parameters<typeof $.fs.exists>) => $.fs.exists(...args),
      list: (...args: Parameters<typeof $.fs.list>) => $.fs.list(...args),
      read: (path: string) => $.fs.read(path),
      stat: (...args: Parameters<typeof $.fs.stat>) => $.fs.stat(...args),
    },
    process: {
      hookEnv: () => $.process.hookEnv(),
      run: (...args: Parameters<typeof $.process.run>) => $.process.run(...args),
    },
    session: { id: () => $.session.id() },
    store: {
      get: (key: string) => $.store.get(key),
      set: (key: string, value: Parameters<typeof $.store.set>[1]) => $.store.set(key, value),
      delete: (key: string) => $.store.delete(key),
    },
    tool: { register: (...args: Parameters<typeof $.tool.register>) => $.tool.register(...args) },
    ui: {
      ask: (...args: Parameters<typeof $.ui.ask>) => $.ui.ask(...args),
      toast: (...args: Parameters<typeof $.ui.toast>) => $.ui.toast(...args),
      log: (...args: Parameters<typeof $.ui.log>) => $.ui.log(...args),
    },
  }
}

export type BundleHost = ReturnType<typeof bundleHost>
