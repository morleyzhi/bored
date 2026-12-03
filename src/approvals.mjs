import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { InputError } from './errors.mjs'
import { DECISION_NOTES, HAS_OPEN_ASK, inTransaction, query } from './db.mjs'

export const ALLOWED = JSON.parse(readFileSync(join(import.meta.dirname, 'approvals.json'), 'utf8'))
export const COOKIE = 'board_pairing'
const CODE_MINUTES = 10
const sha256 = (text) => createHash('sha256').update(text).digest('hex')

export class ForbiddenError extends Error {}
export class ConflictError extends Error {}

export const checkRequest = ({ action, target }) => {
  const rule = Object.hasOwn(ALLOWED, action) ? ALLOWED[action] : null
  if (!rule) throw new InputError(`"${action}" is not an approvable action. Allowed: ${Object.keys(ALLOWED).join(', ')}`)
  if (typeof target !== 'string' || !new RegExp(rule.target).test(target)) throw new InputError(`The target for ${action} must look like ${rule.example}`)
  return { action, target }
}

export const createRequest = async ({ itemId, commentId, action, target, createdBy }) => {
  checkRequest({ action, target })
  const [request] = await query(
    'insert into board_approval_requests (item_id, comment_id, action, target, created_by) values ($1, $2, $3, $4, $5) returning id',
    [itemId, commentId, action, target, createdBy],
  )
  return request
}

export const isEnabled = async () => (await query("select value from board_config where key = 'approvals_enabled'"))[0]?.value === true

export const createPairCode = async () => {
  const code = randomBytes(5).toString('hex').toUpperCase()
  await query(`insert into board_pair_codes (code_hash, expires_at) values ($1, now() + interval '${CODE_MINUTES} minutes')`, [sha256(code)])
  return { code, minutes: CODE_MINUTES }
}

export const redeemPairCode = async ({ code, userAgent }) => {
  const [used] = await query(
    'update board_pair_codes set used_at = now() where code_hash = $1 and used_at is null and expires_at > now() returning code_hash',
    [sha256(String(code ?? '').trim().toUpperCase())],
  )
  if (!used) throw new ForbiddenError('That pairing code is wrong, used or expired. Run bin/board-pair for a new one.')
  const secret = randomBytes(32).toString('base64url')
  const [pairing] = await query('insert into board_pairings (secret_hash, user_agent) values ($1, $2) returning id', [sha256(secret), userAgent ?? null])
  return { cookie: `${pairing.id}.${secret}`, pairingId: pairing.id }
}

export const cookieValue = (header) => header?.split(';').map((part) => part.trim().split('=')).find(([name]) => name === COOKIE)?.[1]

export const pairingFromCookie = async (header) => {
  const [id, secret] = (cookieValue(header) ?? '').split('.')
  if (!/^\d{1,9}$/.test(id ?? '') || !secret) return null
  const [pairing] = await query('select id from board_pairings where id = $1 and secret_hash = $2 and revoked_at is null', [id, sha256(secret)])
  return pairing?.id ?? null
}

export const decide = async ({ requestId, decision, pairingId }) => {
  if (!['approve', 'decline'].includes(decision)) throw new InputError('The decision must be approve or decline')
  const status = decision === 'approve' ? 'approved' : 'declined'
  return inTransaction(async (run) => {
    const [request] = await run(
      "update board_approval_requests set status = $2 where id = $1 and status = 'open' returning id, item_id, action, target, created_by",
      [requestId, status],
    )
    if (!request) throw new ConflictError('This approval request is already decided or does not exist')
    const [approval] = await run(
      'insert into board_approvals (request_id, decision, action, target, pairing_id) values ($1, $2, $3, $4, $5) returning id',
      [request.id, decision, request.action, request.target, pairingId],
    )
    const moved = await run(
      `update board_items b set state = 'work', action = $2, waiting_on = $3, updated = now()
       where b.id = $1 and b.state = 'you' and not ${HAS_OPEN_ASK}
         and not exists (select 1 from board_approval_requests r where r.item_id = b.id and r.status = 'open')
       returning b.id`,
      [request.item_id, DECISION_NOTES[decision === 'approve' ? 0 : 1], request.created_by],
    )
    return { ...request, decision, approvalId: approval.id, isMovedToWork: moved.length > 0 }
  })
}

export const useApproval = async (id) => {
  const used = await query(
    `update board_approvals a set used_at = now() from board_pairings p
     where a.id = $1 and a.pairing_id = p.id and a.decision = 'approve' and a.used_at is null and p.revoked_at is null returning a.id`,
    [id],
  )
  const [approval] = await query(
    `select a.id, a.decision, a.action, a.target, a.created, a.pairing_id, a.used_at, r.item_id, r.created_by, p.revoked_at
     from board_approvals a join board_approval_requests r on r.id = a.request_id join board_pairings p on p.id = a.pairing_id where a.id = $1`,
    [id],
  )
  if (!approval) return null
  return { ...approval, isUsable: used.length > 0 }
}

export const listPairings = () => query('select id, created, revoked_at, user_agent from board_pairings order by id')
export const revokePairings = (id) =>
  query(`update board_pairings set revoked_at = now() where revoked_at is null ${id === 'all' ? '' : 'and id = $1'} returning id`, id === 'all' ? [] : [id])

export const requestsForItem = (itemId) =>
  query(
    `select r.id, r.comment_id, r.action, r.target, r.created_by, r.status, a.created as decided
     from board_approval_requests r left join board_approvals a on a.request_id = r.id where r.item_id = $1 order by r.id`,
    [itemId],
  )
