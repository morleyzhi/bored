import { migrate, pool } from '../src/db.mjs'
import { CONFIG } from '../src/config.mjs'

await migrate()
await pool.end()
console.log(`migrations applied to ${CONFIG.databaseUrl.replace(/\/\/[^@/]*@/, '//')}`)
