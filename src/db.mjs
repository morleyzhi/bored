import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import pg from 'pg'
import { InputError } from './errors.mjs'
import { checkLength } from './limits.mjs'
import { toImpact, toPriority } from './levels.mjs'
import { CONFIG, ROOT } from './config.mjs'

export { InputError }

const STATES = ['you', 'work', 'backlog', 'done']

pg.types.setTypeParser(1082, (text) => text)
pg.types.setTypeParser(1700, Number)
export const pool = new pg.Pool({ connectionString: CONFIG.databaseUrl, max: 4 })
export const query = async (text, values) => (await pool.query(text, values)).rows
export const inTransaction = async (run) => {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await run(async (text, values) => (await client.query(text, values)).rows)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}


export const migrate = async () => {
  const dir = join(ROOT, 'migrations')
  for (const file of (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort()) await pool.query(await readFile(join(dir, file), 'utf8'))
}

export const DECISION_NOTES = ['Approved', 'Declined']
export const HAS_OPEN_ASK = `exists (select 1 from board_comments q where q.item_id = b.id and q.is_ask
  and q.created > coalesce((select max(m.created) from board_comments m where m.item_id = b.id and m.author = '${CONFIG.owner.replaceAll("'", "''")}'), '-infinity'))`

const ITEM_COLUMNS = `b.id, b.state, b.priority, b.impact, b.outcome, b.area, b.title, b.why, b.ask, b.action,
  b.context, b.cmd, b.links, b.holder, b.waiting_on, b.done_at, b.updated, b.parent_id, b.created_by,
  (select count(*)::int from board_comments c where c.item_id = b.id) as comment_count,
  (select c.author from board_comments c where c.item_id = b.id order by c.created desc, c.id desc limit 1) as last_author,
  (select coalesce(json_agg(c.created order by c.created), '[]') from board_comments c where c.item_id = b.id and c.author <> '${CONFIG.owner.replaceAll("'", "''")}') as agent_reply_times,
  ${HAS_OPEN_ASK} as has_open_ask,
  greatest(b.updated, (select max(c.created) from board_comments c where c.item_id = b.id)) as last_activity`

const TIMEZONE = `'${CONFIG.timezone.replaceAll("'", "''")}'`
const DAYS = `(now() at time zone ${TIMEZONE})::date as today,
  date_trunc('week', now() at time zone ${TIMEZONE})::date as week_start`

export const listItems = async () => {
  const [days] = await query(`select ${DAYS}`)
  const items = await query(
    `select ${ITEM_COLUMNS} from board_items b
     where b.kind = 'task' and (b.state <> 'done' or b.done_at >= $1)
     order by b.priority nulls last, b.id`,
    [days.week_start],
  )
  return { ...days, items }
}

export const getItem = async (id) => {
  const [item] = await query(`select ${ITEM_COLUMNS} from board_items b where b.id = $1`, [id])
  if (!item) return null
  const comments = await query(
    `select c.id, c.author, c.body, c.created,
       (select coalesce(json_agg(i.id order by i.id), '[]') from board_images i where i.comment_id = c.id) as images
     from board_comments c where c.item_id = $1 order by c.created, c.id`,
    [id],
  )
  item.images = (await query('select id from board_images where item_id = $1 and comment_id is null order by id', [id])).map((image) => image.id)
  const children = await query(`select ${ITEM_COLUMNS} from board_items b where b.parent_id = $1 order by b.id`, [id])
  return { item, comments, children }
}


const ID_LOCK = 'board_items next id'
const nextId = async (run, parentId) => {
  await run('select pg_advisory_xact_lock(hashtext($1))', [ID_LOCK])
  if (parentId) {
    const [row] = await run(
      `select coalesce(max(substring(id from length($1) + 2)::int), 0) + 1 as n from board_items
       where left(id, length($1) + 1) = $1 || '.' and substring(id from length($1) + 2) ~ '^[0-9]+$'`,
      [parentId],
    )
    return `${parentId}.${row.n}`
  }
  const [row] = await run(`select coalesce(max(substring(id from '^M([0-9]+)$')::int), 0) + 1 as n from board_items`)
  return `M${row.n}`
}

const firstLine = (text) => text.trim().split('\n')[0].trim()

export const createItem = async ({ title, why, ask, parentId, author }) => {
  if (ask !== undefined) title = firstLine(ask ?? '')
  if (!title?.trim()) throw new InputError('A task needs a title')
  if (author !== CONFIG.owner) checkLength('title', title)
  const parent = parentId ? (await getItem(parentId))?.item : null
  if (parentId && !parent) throw new InputError(`No task ${parentId}`)
  const context = parent ? `Split from ${parent.id} by ${author}` : `Created on the board by ${author}`
  const id = await inTransaction(async (run) => {
    const newId = await nextId(run, parentId)
    await run(
      `insert into board_items (id, state, priority, area, title, why, ask, context, holder, parent_id, created_by, position)
       values ($1, 'work', $2, $3, $4, $5, $6, $7, $8, $9, $10, (select coalesce(max(position), -1) + 1 from board_items))`,
      [newId, parent?.priority ?? null, parent?.area ?? 'Inbox', title.trim(), why?.trim() || null, ask?.trim() || null, context, parent?.holder ?? null, parent?.id ?? null, author],
    )
    return newId
  })
  return (await getItem(id)).item
}

export const updateItem = async (id, changes) => {
  const before = (await getItem(id))?.item
  if (!before) throw new InputError(`No task ${id}`)
  const after = { ...before }
  if ('priority' in changes) after.priority = toPriority(changes.priority)
  if ('impact' in changes) after.impact = toImpact(changes.impact)
  if ('title' in changes) {
    if (!changes.title?.trim()) throw new InputError('A task needs a title')
    after.title = changes.title.trim()
  }
  if ('state' in changes) {
    if (!STATES.includes(changes.state)) throw new InputError(`State must be one of ${STATES.join(', ')}`)
    after.state = changes.state
  }
  if (after.state === 'done' && after.impact === null) throw new InputError('Set an impact (High, Medium or Low) before marking it done')
  const isNewlyDone = after.state === 'done' && before.state !== 'done'
  await query(
    `update board_items set priority = $2, impact = $3, state = $4, title = $6,
       done_at = case when $5 then (now() at time zone ${TIMEZONE})::date when $4 = 'done' then done_at end,
       updated = now()
     where id = $1`,
    [id, after.priority, after.impact, after.state, isNewlyDone, after.title],
  )
  const changed = ['title', 'priority', 'impact', 'state'].filter((key) => before[key] !== after[key])
  return { item: (await getItem(id)).item, changed: changed.map((key) => `${key} ${before[key] ?? 'unset'} -> ${after[key] ?? 'unset'}`) }
}

const AGENT_FIELDS = {
  title: (value) => checkLength('title', value) || null,
  why: (value) => value.trim() || null,
  action: (value) => checkLength('action', value) || null,
  state: (value) => {
    if (!STATES.includes(value)) throw new InputError(`State must be one of ${STATES.join(', ')}`)
    return value
  },
  holder: (value) => value.trim() || null,
  area: (value) => value.trim() || null,
  priority: toPriority,
  impact: toImpact,
  outcome: (value) => value.trim() || null,
  waiting_on: (value) => value.trim() || null,
  cmd: (value) => value.trim() || null,
}

export const setItemFields = async ({ itemId, fields }) => {
  const item = (await getItem(itemId))?.item
  if (!item) throw new InputError(`No task ${itemId}`)
  const values = Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, AGENT_FIELDS[name](value)]))
  const impact = 'impact' in values ? values.impact : item.impact
  if (values.state === 'done' && impact === null) throw new InputError('Set --impact (high, medium or low) before marking it done')
  const names = Object.keys(values)
  await query(
    `update board_items set ${names.map((name, index) => `${name} = $${index + 3}`).join(', ')},
       done_at = case when $2 then (now() at time zone ${TIMEZONE})::date when state = 'done' then done_at end, updated = now()
     where id = $1`,
    [itemId, values.state === 'done' && item.state !== 'done', ...Object.values(values)],
  )
  return (await getItem(itemId)).item
}

export const closeItem = async ({ itemId, message, author }) => {
  const found = await getItem(itemId)
  if (!found) throw new InputError(`No task ${itemId}`)
  const text = typeof message === 'string' ? message.trim() : ''
  const lastAgent = found.comments.findLast((comment) => comment.author !== CONFIG.owner)?.author ?? null
  await inTransaction(async (run) => {
    await run(`update board_items set state = 'done', holder = null, updated = now(),
      done_at = coalesce(done_at, (now() at time zone ${TIMEZONE})::date) where id = $1`, [itemId])
    await run('insert into board_comments (item_id, author, body) values ($1, $2, $3)', [itemId, author, `Closed by ${author}${text ? `: ${text}` : ''}`])
  })
  return { item: (await getItem(itemId)).item, message: text, notify: found.item.holder ?? lastAgent }
}

export const askOwner = async ({ itemId, action }) => {
  await query(`update board_items set state = 'you', action = $2, updated = now(),
    waiting_on = case when action = any($3) then null else waiting_on end where id = $1`, [itemId, checkLength('action', action), DECISION_NOTES])
}

export const addImage = async ({ path, type, bytes }) => {
  const [image] = await query('insert into board_images (path, type, bytes) values ($1, $2, $3) returning id', [path, type, bytes])
  return image
}

export const getImage = async (id) => (await query('select path, type from board_images where id = $1', [id]))[0] ?? null

export const attachImages = async ({ itemId, commentId = null, imageIds = [] }) => {
  const ids = imageIds.map(Number).filter(Number.isInteger)
  if (!ids.length) return []
  const rows = await query(
    'update board_images set item_id = $1, comment_id = $2 where id = any($3::int[]) and item_id is null returning path',
    [itemId, commentId, ids],
  )
  return rows.map((row) => row.path)
}

export const addComment = async ({ itemId, author, body, hasImages = false, isAsk = false }) => {
  if (!body?.trim() && !hasImages) throw new InputError('A comment needs text')
  const [item] = await query('select id, title from board_items where id = $1', [itemId])
  if (!item) throw new InputError(`No task ${itemId}`)
  const [comment] = await query(
    'insert into board_comments (item_id, author, body, is_ask) values ($1, $2, $3, $4) returning id, author, body, created',
    [itemId, author, body?.trim() ?? '', isAsk],
  )
  return comment
}

export const getComment = async (id) => {
  const [comment] = await query('select id, item_id, author, body, created from board_comments where id = $1', [id])
  if (!comment) return null
  const [item] = await query('select id, title from board_items where id = $1', [comment.item_id])
  return { item, comment }
}

export const queueAlert = (itemId, message) =>
  query('insert into board_alerts (item_id, message) values ($1, $2)', [itemId, message])

export const claimAlert = async ({ leaseMs }) => {
  const [alert] = await query(
    `update board_alerts set retry_at = now() + make_interval(secs => $1::float / 1000)
     where id = (select id from board_alerts where delivered_at is null and attempts < 5 and (retry_at is null or retry_at <= now())
                 order by id limit 1 for update skip locked)
     returning id, item_id, message`,
    [leaseMs],
  )
  return alert ?? null
}

export const markAlert = ({ id, error, retryMs }) =>
  query(
    `update board_alerts set attempts = attempts + 1, last_error = $2, delivered_at = case when $2::text is null then now() end,
       retry_at = now() + make_interval(secs => $3::float / 1000) where id = $1`,
    [id, error ?? null, retryMs],
  )
