export interface FsLike {
  existsSync(p: string): boolean
  readFileSync(p: string, enc?: string): string
  writeFileSync(p: string, data: string): void
}

const EVENTS_DEFAULT_STATE: Record<string, string> = {
  UserPromptSubmit: 'busy',
  PreToolUse: 'busy',
  Stop: 'waiting-buffered',
  SessionEnd: 'completed',
}

export function buildHooksConfig(scriptPath: string): object {
  const hooks: Record<string, unknown> = {}
  for (const [event, state] of Object.entries(EVENTS_DEFAULT_STATE)) {
    hooks[event] = [
      {
        hooks: [
          { type: 'command', command: `node "${scriptPath}" ${state}` },
        ],
      },
    ]
  }
  return { hooks }
}

export function mergeSettings(existing: object, hooksConfig: object): object {
  return { ...existing, ...hooksConfig }
}

export function installHooks(
  settingsPath: string,
  scriptPath: string,
  fs: FsLike,
  now: number,
): void {
  const existing = fs.existsSync(settingsPath)
    ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
    : {}
  if (fs.existsSync(settingsPath)) {
    fs.writeFileSync(`${settingsPath}.bak-${now}`, fs.readFileSync(settingsPath, 'utf8'))
  }
  const merged = mergeSettings(existing, buildHooksConfig(scriptPath))
  fs.writeFileSync(settingsPath, JSON.stringify(merged, null, 2))
}
