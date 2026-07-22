import { it, expect } from 'vitest'
import { buildHooksConfig, mergeSettings, installHooks } from './hooks-installer'

it('buildHooksConfig references script path and events', () => {
  const cfg = buildHooksConfig('/x/set-state.mjs') as any
  expect(JSON.stringify(cfg)).toContain('/x/set-state.mjs')
  expect(cfg.hooks.UserPromptSubmit).toBeDefined()
  expect(cfg.hooks.PreToolUse).toBeDefined()
  expect(cfg.hooks.Stop).toBeDefined()
})

it('mergeSettings preserves existing keys, replaces hooks', () => {
  const existing = { env: { A: '1' }, permissions: { allow: [] }, hooks: { old: true } }
  const merged = mergeSettings(existing, { hooks: { UserPromptSubmit: [] } }) as any
  expect(merged.env).toEqual({ A: '1' })
  expect(merged.permissions).toEqual({ allow: [] })
  expect(merged.hooks).toEqual({ UserPromptSubmit: [] })
  expect(merged.hooks.old).toBeUndefined()
})

it('installHooks backs up then writes merged', () => {
  const files: Record<string, string> = {
    '/s/settings.json': JSON.stringify({ env: { A: '1' } }),
  }
  const writes: Record<string, string> = {}
  const fs = {
    existsSync: (p: string) => p in files,
    readFileSync: (p: string) => files[p],
    writeFileSync: (p: string, c: string) => { writes[p] = c },
  }
  installHooks('/s/settings.json', '/x/set-state.mjs', fs as any, 999)
  expect(writes['/s/settings.json.bak-999']).toBe(JSON.stringify({ env: { A: '1' } }))
  const written = JSON.parse(writes['/s/settings.json'])
  expect(written.env).toEqual({ A: '1' })
  expect(written.hooks.UserPromptSubmit).toBeDefined()
})

it('installHooks with no existing file writes no backup and creates hooks', () => {
  const writes: Record<string, string> = {}
  const fs = {
    existsSync: () => false,
    readFileSync: () => { throw new Error('should not read') },
    writeFileSync: (p: string, c: string) => { writes[p] = c },
  }
  installHooks('/s/settings.json', '/x/set-state.mjs', fs as any, 111)
  expect(writes['/s/settings.json.bak-111']).toBeUndefined()  // 无备份
  const written = JSON.parse(writes['/s/settings.json'])
  expect(written.hooks.UserPromptSubmit).toBeDefined()
})
