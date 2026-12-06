export function parseSettings(value: unknown): { ask: boolean; combine: boolean } {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const settings = value as Record<string, unknown>
    if (['ask', 'combine'].every(key => !Object.hasOwn(settings, key) || typeof settings[key] === 'boolean')) {
      return { ask: settings.ask === true, combine: settings.combine !== false }
    }
  }
  return { ask: true, combine: false }
}
