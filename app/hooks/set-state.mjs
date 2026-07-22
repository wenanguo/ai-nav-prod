#!/usr/bin/env node
// 由 Claude Code 生命周期钩子调用。用法: node set-state.mjs <defaultState>
// stdin 是 Claude Code 传入的 JSON(session_id, cwd, hook_event_name, tool_name)。
import { mkdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ASK_TOOLS = new Set(['AskUserQuestion', 'AskFollowupQuestion'])

function readStdin() {
  try {
    return require('node:fs').readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

const defaultState = process.argv[2] ?? 'busy'
let payload = {}
try { payload = JSON.parse(readStdin() || '{}') } catch { payload = {} }

let state = defaultState
if (payload.hook_event_name === 'PreToolUse' && ASK_TOOLS.has(payload.tool_name)) {
  state = 'waiting-persistent'
}

const sessionId = payload.session_id || 'unknown'
const dir = join(homedir(), '.claude-manager', 'sessions')
mkdirSync(dir, { recursive: true })
writeFileSync(
  join(dir, `${sessionId}.json`),
  JSON.stringify({
    sessionId,
    cwd: payload.cwd || '',
    name: payload.cwd ? payload.cwd.split(/[\\/]/).pop() : sessionId,
    state,
    timestamp: Date.now(),
  }),
)
