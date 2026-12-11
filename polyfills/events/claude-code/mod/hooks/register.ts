import type { Register } from 'claude-code'
import { registerEvents } from './bundled'

export const register: Register = (on) => registerEvents(on, 'full')
