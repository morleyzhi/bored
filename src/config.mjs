import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const ROOT = join(import.meta.dirname, '..')
const ENV_FILE = process.env.BORED_ENV_FILE ?? join(ROOT, '.env')
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)
const env = process.env

export const CONFIG = {
  databaseUrl: env.BORED_DATABASE_URL ?? 'postgres://localhost/bored',
  port: Number(env.BORED_PORT) || 4800,
  owner: env.BORED_OWNER ?? 'owner',
  defaultAgent: env.BORED_AGENT ?? 'agent',
  notifier: env.BORED_NOTIFIER ?? 'off',
  relayCommand: env.BORED_RELAY_COMMAND ?? '',
  replyHook: env.BORED_REPLY_HOOK ?? '',
  timezone: env.BORED_TIMEZONE ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  prUrl: env.BORED_PR_URL ?? '',
  uploads: env.BORED_UPLOADS ?? join(ROOT, 'uploads'),
  isQuiet: env.BORED_ALERTS === 'log',
  isLogOnly: env.BORED_ALERTS === 'log' || !env.BORED_RELAY_COMMAND,
  path: env.PATH ?? '',
  localImageDirs: (env.BORED_LOCAL_IMAGE_DIRS ?? '').split(':').filter(Boolean).map((dir) => dir.replace(/^~(?=\/)/, homedir())),
}
