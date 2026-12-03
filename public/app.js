const $ = (selector) => document.querySelector(selector)
const view = { range: 'week', board: null }
const ignore = () => {}
const RANGES = [['today', 'Today'], ['week', 'This week']]

const api = async (path, { method = 'GET', body } = {}) => {
  const res = await fetch(`/api${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error)
  return data
}
const itemPath = (id, suffix = '') => `/items/${encodeURIComponent(id)}${suffix}`
const IMPACT_RANK = { high: 3, medium: 2, low: 1 }
const byImpact = (a, b) => (IMPACT_RANK[b.impact] ?? 0) - (IMPACT_RANK[a.impact] ?? 0) || (b.done_at ?? '').localeCompare(a.done_at ?? '')

const RECENT_MS = 5 * 60 * 1000
const RECENT_COUNT = 3
const recentTaskIds = (open) => {
  const byActivity = [...open].sort((a, b) => new Date(b.last_activity) - new Date(a.last_activity))
  const isFresh = (item) => Date.now() - new Date(item.last_activity) < RECENT_MS
  return new Set(byActivity.filter((item, index) => index < RECENT_COUNT || isFresh(item)).map((item) => item.id))
}

const pointer = { x: -1, y: -1 }
document.addEventListener('pointermove', (event) => Object.assign(pointer, { x: event.clientX, y: event.clientY }))
const cardUnderPointer = () => document.elementFromPoint(pointer.x, pointer.y)?.closest('#board [data-open]')?.dataset.open
const MOVED_CARD_MS = 1000
const isCardJustMoved = () => Date.now() - (view.cardMovedAt ?? 0) < MOVED_CARD_MS

const renderBoard = () => {
  const { items, today } = view.board
  const you = items.filter((item) => item.state === 'you')
  const recentIds = recentTaskIds(items.filter((item) => item.state === 'work'))
  const recent = items.filter((item) => recentIds.has(item.id))
  const work = items.filter((item) => item.state === 'work' && !recentIds.has(item.id))
  const backlog = items.filter((item) => item.state === 'backlog')
  const doneThisWeek = items.filter((item) => item.state === 'done')
  const done = doneThisWeek.filter((item) => view.range === 'week' || item.done_at === today).sort(byImpact)
  const card = (options = {}) => (item) => TaskCard(item, { ...options, isSelected: item.id === openId() })
  const groups = [['Needs you', you.map(card())], ['Recent', recent.map(card({ isRecent: true }))], ['In progress', work.map(card())], ['Backlog', backlog.map(card())]]
  const sections = groups.filter(([, cards]) => cards.length).map(([label, cards]) => Section({ body: GroupHeader({ label: esc(label) }) + Grid(cards) }))
  if (doneThisWeek.length) sections.push(Section({ body: DoneHeader(done.length) + (isDoneOpen() ? List(done.map(DoneRow), 'Nothing done today.') : '') }))
  const cardBefore = cardUnderPointer()
  $('#board').innerHTML = sections.join('')
  if (cardUnderPointer() !== cardBefore) view.cardMovedAt = Date.now()
}

const DONE_OPEN_KEY = 'board:doneOpen'
const isDoneOpen = () => localStorage.getItem(DONE_OPEN_KEY) === '1'
const DoneHeader = (count) => GroupHeader({
  label: `Done ${view.range === 'today' ? 'today' : 'this week'} · ${count}`,
  trail: isDoneOpen() ? FilterBar({ name: 'range', options: RANGES, current: view.range }) : '',
  isToggle: true,
  isOpen: isDoneOpen(),
})
const toggleDone = () => {
  localStorage.setItem(DONE_OPEN_KEY, isDoneOpen() ? '0' : '1')
  renderBoard()
}

const NOTIFIED_KEY = 'board:notified'
const lastReplyAt = (item) => new Date(item.agent_reply_times.at(-1)).toISOString()
const notifyReplies = (items) => {
  const notifiedUpTo = localStorage.getItem(NOTIFIED_KEY) ?? new Date().toISOString()
  const fresh = items.filter((item) => isUnread(item) && lastReplyAt(item) > notifiedUpTo)
  if (window.Notification?.permission === 'granted') {
    for (const item of fresh) new Notification(`Bored · ${item.id} ${item.title}`, { body: 'New agent reply', tag: item.id }).onclick = () => {
      window.focus()
      location.hash = item.id
    }
  }
  localStorage.setItem(NOTIFIED_KEY, [notifiedUpTo, ...fresh.map(lastReplyAt)].sort().pop())
}

const openId = () => location.hash.slice(1)

const load = async () => {
  view.board = await api('/items')
  renderBoard()
  const open = view.board.items.find((item) => item.id === openId())
  const hasNewReply = open && view.shownReplies !== undefined && open.agent_reply_times.length !== view.shownReplies
  const isEditingPanel = document.activeElement?.closest('#detail select, #detail input')
  const hasNewFields = open && view.shownUpdated !== undefined && open.updated !== view.shownUpdated
  if (!isEditingPanel && (hasNewReply || hasNewFields)) await renderDetail(open.id, { scrollToLatest: hasNewReply })
  notifyReplies(view.board.items)
}

let runningLoad = null
let queuedLoad = null
const refresh = () => {
  if (!runningLoad) {
    runningLoad = load().finally(() => (runningLoad = null))
    return runningLoad
  }
  queuedLoad ??= runningLoad.catch(ignore).then(() => {
    queuedLoad = null
    return refresh()
  })
  return queuedLoad
}

const subtaskLine = (child) => Meta([UnreadDot(child), `<a href="#${esc(child.id)}">${TaskId(child)}</a>`, `<span class="c-text">${esc(child.title)}</span>`, StateFlag(child)])

const draftKey = (key) => `board:draft:${key}`
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const composerImages = new Map()
const liveForm = (form) => document.getElementById(form.id) ?? form
const isUploading = (form) => form.images.some((image) => image.status === 'uploading')
const syncComposer = (form) => {
  const box = form.querySelector('textarea')
  const hasContent = box.value.trim() || form.images.length
  form.querySelector('.c-composer > .c-button').disabled = !hasContent || isUploading(form)
  const strip = form.querySelector('.c-attachments')
  strip.hidden = !form.images.length
  strip.innerHTML = form.images.map(AttachmentChip).join('')
  if (box.dataset.draft) localStorage.setItem(draftKey(box.dataset.draft), box.value)
  composerImages.set(box.dataset.draft, form.images)
}
const showComposerError = (form, message) => {
  const error = form.parentElement.querySelector('.c-error')
  if (error) error.textContent = message
}
const uploadImage = async (form, file) => {
  const image = { localUrl: URL.createObjectURL(file), status: 'uploading' }
  form.images.push(image)
  syncComposer(form)
  try {
    const res = await fetch('/api/images', { method: 'POST', headers: { 'content-type': file.type }, body: file })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error)
    Object.assign(image, { id: data.id, status: 'ready' })
  } catch (error) {
    const index = form.images.indexOf(image)
    if (index !== -1) form.images.splice(index, 1)
    showComposerError(liveForm(form), error.message)
  }
  syncComposer(liveForm(form))
}
const addImages = (form, files) => {
  const images = [...files].filter((file) => file.type.startsWith('image/'))
  if (!images.length) return false
  showComposerError(form, '')
  for (const file of images) {
    if (!IMAGE_TYPES.includes(file.type)) showComposerError(form, 'Images must be PNG, JPEG, GIF or WebP')
    else if (file.size > MAX_IMAGE_BYTES) showComposerError(form, 'Images must be 10 MB or smaller')
    else uploadImage(form, file)
  }
  return true
}
const mountComposer = (form, onSend) => {
  const box = form.querySelector('textarea')
  form.images = composerImages.get(box.dataset.draft) ?? []
  box.value = localStorage.getItem(draftKey(box.dataset.draft)) ?? ''
  syncComposer(form)
  box.onpaste = (event) => {
    if (addImages(form, event.clipboardData.files)) event.preventDefault()
  }
  form.ondragover = (event) => {
    event.preventDefault()
    form.classList.add('c-composer--drop')
  }
  form.ondragleave = () => form.classList.remove('c-composer--drop')
  form.ondrop = (event) => {
    event.preventDefault()
    form.classList.remove('c-composer--drop')
    addImages(form, event.dataTransfer.files)
    box.focus()
  }
  form.onclick = (event) => {
    const remove = event.target.closest('[data-remove-image]')
    if (!remove) return
    form.images.splice(Number(remove.dataset.removeImage), 1)
    syncComposer(form)
  }
  form.onsubmit = (event) => {
    event.preventDefault()
    const text = box.value.trim()
    if ((!text && !form.images.length) || isUploading(form)) return
    const images = form.images
    box.value = ''
    form.images = []
    syncComposer(form)
    box.focus()
    onSend(text, images)
  }
}

const pending = new Map()
const scrollThread = () => {
  const body = $('.c-panel__body')
  if (body) body.scrollTop = body.scrollHeight
}

const sendComment = async (itemId, localId) => {
  const message = pending.get(localId)
  message.status = 'pending'
  const node = document.querySelector(`[data-local="${localId}"]`)
  if (node) node.outerHTML = Comment(message)
  if (!node) {
    $('.c-thread .c-empty')?.remove()
    $('.c-thread').insertAdjacentHTML('beforeend', Comment(message))
  }
  fitShowMore($('.c-thread'))
  scrollThread()
  try {
    await api(itemPath(itemId, '/comments'), { method: 'POST', body: { body: message.body, imageIds: message.imageIds } })
    pending.delete(localId)
    await renderDetail(itemId, { scrollToLatest: true, keepFocus: true })
  } catch {
    message.status = 'failed'
    const failed = document.querySelector(`[data-local="${localId}"]`)
    if (failed) failed.outerHTML = Comment(message)
  }
}

const REPLACED_TAGS = ['INPUT', 'SELECT', 'TEXTAREA']
const copyAttributes = (current, next) => {
  for (const { name } of [...current.attributes]) if (!next.hasAttribute(name)) current.removeAttribute(name)
  for (const { name, value } of [...next.attributes]) if (current.getAttribute(name) !== value) current.setAttribute(name, value)
}
const patchNode = (current, next) => {
  if (current.isEqualNode(next)) return
  const isSameElement = current.nodeType === Node.ELEMENT_NODE && current.tagName === next.tagName && !REPLACED_TAGS.includes(current.tagName)
  if (!isSameElement) return current.replaceWith(next)
  copyAttributes(current, next)
  patchChildren(current, next)
}
const patchChildren = (current, next) => {
  const template = typeof next === 'string' ? Object.assign(document.createElement('template'), { innerHTML: next }).content : next
  const [currentNodes, nextNodes] = [[...current.childNodes], [...template.childNodes]]
  nextNodes.forEach((node, index) => (currentNodes[index] ? patchNode(currentNodes[index], node) : current.append(node)))
  currentNodes.slice(nextNodes.length).forEach((node) => node.remove())
}

const renderDetail = async (id, { scrollToLatest = false, keepFocus = false } = {}) => {
  const [{ item, comments, children, requests }, approvalState] = await Promise.all([api(itemPath(id)), api('/approvals/state')])
  if (openId() !== id) return
  const unreadDot = UnreadDot(item)
  markSeen(id)
  view.shownReplies = item.agent_reply_times.length
  view.shownUpdated = item.updated
  if (view.board) renderBoard()
  const isComposerFocused = keepFocus || document.activeElement?.closest('#commentForm')
  const keptScroll = view.shownId === id ? $('.c-panel__body')?.scrollTop : undefined
  view.shownId = id
  const unsent = [...pending.values()].filter((message) => message.itemId === id)
  patchChildren($('#detail'), Panel({
    header: `${unreadDot}<input class="c-input c-input--title" aria-label="Title" data-edit="title" data-id="${esc(item.id)}" value="${esc(item.title)}">`,
    body: `
    ${Meta([TaskLead(item)])}
    ${Meta([Select({ label: 'State', options: Object.entries(STATE_LABELS), current: item.state, 'data-edit': 'state', 'data-id': item.id }), PriorityImpactControl(item), CloseTaskControl(item), itemFlags(item)])}
    ${FieldList([['Ask', item.ask], ['Waiting on', item.waiting_on], ['Why', item.why], ['Next step', item.action], ['Command', item.cmd], ['Outcome', item.outcome], ['Context', item.context], ['Done', item.done_at]], { moreKey: item.id })}
    ${Images(item.images)}
    ${Meta((item.links ?? []).map((link) => Link(link.u, link.t)))}
    ${children.length ? Section({ title: 'Subtasks', body: children.map(subtaskLine).join('') }) : ''}
    ${Section({ body: Thread([...comments, ...unsent], { after: (comment) => requests.filter((request) => request.comment_id === comment.id).map((request) => ApprovalBox(request, approvalState)).join('') }) })}`,
    footer: ErrorText('detailError') + Composer({ id: 'commentForm', name: 'body', placeholder: 'Message the agent. Enter sends, Shift+Enter adds a line.', label: 'Send', draftKey: item.id }) }))
  $('#detail').hidden = false
  fitShowMore($('#detail'))
  if (unreadDot || scrollToLatest || keptScroll === undefined) scrollThread()
  else if (keptScroll !== undefined) $('.c-panel__body').scrollTop = keptScroll
  keepDecisionRowInPlace()
  updateJumpPills($('.c-panel__body'))
  mountComposer($('#commentForm'), (body, images) => {
    const localId = `local-${Date.now()}`
    const imageIds = images.map((image) => image.id)
    pending.set(localId, { localId, itemId: id, author: SETTINGS.owner, body, imageIds, images: images.map((image) => image.localUrl), created: new Date().toISOString() })
    sendComment(id, localId)
  })
  const isDesktop = matchMedia('(min-width: 900px)').matches
  if (isComposerFocused || (isDesktop && !scrollToLatest)) $('#commentForm textarea').focus({ preventScroll: true })
}

const ANCHOR_MS = 5000
const keepDecisionRowInPlace = () => {
  const anchor = view.decisionAnchor
  if (!anchor || Date.now() > anchor.until) return
  const row = document.querySelector(`#detail [data-request="${anchor.requestId}"]`)
  if (row) $('.c-panel__body').scrollTop += row.getBoundingClientRect().top - anchor.top
}

const COPIED_MS = 1500
const copyText = async (button) => {
  const input = button.closest('.c-copy').querySelector('.c-copy__input')
  try {
    await navigator.clipboard.writeText(input.value)
  } catch {
    input.select()
    document.execCommand('copy')
  }
  button.textContent = 'Copied'
  clearTimeout(button.resetTimer)
  button.resetTimer = setTimeout(() => (button.textContent = 'Copy'), COPIED_MS)
}

const leaveNeedsYou = ({ itemId, decision, agent }) => {
  const item = view.board?.items.find((candidate) => candidate.id === itemId)
  const hasOpenRequest = document.querySelector('#detail [data-decide]')
  if (!item || item.state !== 'you' || item.has_open_ask || hasOpenRequest) return
  Object.assign(item, { state: 'work', action: decision === 'approve' ? 'Approved' : 'Declined', waiting_on: agent })
  renderBoard()
}

const decideRequest = async (button) => {
  const [requestId, decision] = button.dataset.decide.split(':')
  const itemId = openId()
  const row = button.closest('.c-approval')
  const what = row.querySelector('.c-approval__what').outerHTML
  view.decisionAnchor = { requestId, top: row.getBoundingClientRect().top, until: Date.now() + ANCHOR_MS }
  row.innerHTML = what + DecisionFlag(decision === 'approve' ? 'approved' : 'declined', new Date())
  leaveNeedsYou({ itemId, decision, agent: row.dataset.agent })
  let errorText = ''
  try {
    await api(`/approvals/${requestId}`, { method: 'POST', body: { decision } })
  } catch (error) {
    errorText = error.message
    await load()
  }
  if (!errorText || openId() !== itemId) return
  await renderDetail(itemId)
  $('#detailError').textContent = errorText
}

const openCloseForm = (button) => {
  button.outerHTML = CloseTaskControl({ id: button.dataset.closeTask }, { isOpen: true })
  $('[data-close-form] input').focus()
}

document.addEventListener('submit', async (event) => {
  const form = event.target.closest('[data-close-form]')
  if (!form) return
  event.preventDefault()
  const id = form.dataset.closeForm
  try {
    await api(itemPath(id, '/close'), { method: 'POST', body: { message: form.message.value } })
    $('#detailError').textContent = ''
  } catch (error) {
    $('#detailError').textContent = error.message
  }
  if (openId() === id) await renderDetail(id)
})

document.addEventListener('submit', async (event) => {
  if (!event.target.matches('[data-pair]')) return
  event.preventDefault()
  try {
    await api('/pair', { method: 'POST', body: { code: event.target.code.value } })
    $('#detailError').textContent = ''
    await renderDetail(openId())
  } catch (error) {
    $('#detailError').textContent = error.message
  }
})

const renderQuickAdd = () => {
  $('#topbar').outerHTML = HeaderRow({ tag: 'header', isBar: true, id: 'topbar', lead: '<div id="quickAdd"></div>' })
  $('#quickAdd').innerHTML = Composer({ id: 'quickAddForm', name: 'text', label: 'Add task', draftKey: 'new-task', placeholder: 'Enter a new task…' }) + ErrorText('quickAddError')
  const form = $('#quickAddForm')
  mountComposer(form, async (text, images) => {
    try {
      const item = await api('/items', { method: 'POST', body: { ask: text, imageIds: images.map((image) => image.id) } })
      $('#quickAddError').textContent = ''
      await load()
      location.hash = item.id
    } catch (error) {
      form.text.value = text
      form.images = images
      syncComposer(form)
      $('#quickAddError').textContent = error.message
    }
  })
}

const route = () => {
  if (!openId()) {
    $('#detail').hidden = true
    if (view.board) renderBoard()
  }
  if (openId()) renderDetail(openId()).catch((error) => alert(error.message))
}

document.addEventListener('click', (event) => {
  if (window.Notification?.permission === 'default' && !localStorage.getItem('board:asked')) {
    localStorage.setItem('board:asked', '1')
    Notification.requestPermission()
  }
  const target = event.target
  if (target.closest('[data-jump]')) return jumpTo(target.closest('[data-jump]'))
  if (target.dataset.moreToggle !== undefined) return toggleMore(target)
  if (target.dataset.closeTask) return openCloseForm(target)
  if (target.dataset.closeCancel) return (target.closest('[data-close-form]').outerHTML = CloseTaskControl({ id: target.dataset.closeCancel }))
  if (target.dataset.decide) return decideRequest(target)
  if (target.dataset.copy !== undefined) return copyText(target)
  if (target.matches('.c-copy__input')) return target.select()
  if (target.dataset.retry) return sendComment(pending.get(target.dataset.retry).itemId, target.dataset.retry)
  if (target.closest('select, input, textarea, a, .c-field') && !target.closest('[data-close]')) return
  if (target.closest('.c-composer')) return target.closest('.c-composer').querySelector('textarea').focus()
  if (target.closest('[data-close]')) location.hash = ''
  if (!target.closest('[data-range]') && target.closest('[data-toggle-done]')) return toggleDone()
  const { range } = target.dataset
  if (range) view.range = range
  if (range) renderBoard()
  const opener = target.closest('[data-open]')
  if (opener?.closest('#board') && isCardJustMoved()) return
  if (opener) location.hash = opener.dataset.open
})

document.addEventListener('change', async (event) => {
  const { edit, id } = event.target.dataset
  if (!edit) return
  try {
    await api(itemPath(id), { method: 'PATCH', body: { [edit]: event.target.value } })
  } catch (error) {
    alert(error.message)
  }
  await load()
  if (openId() === id) await renderDetail(id)
})

document.addEventListener('keydown', (event) => {
  if (event.target.matches?.('[data-toggle-done]') && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    return toggleDone()
  }
  const box = event.target.closest?.('textarea')
  if (event.key === 'Escape') {
    if (box) return box.blur()
    if (openId()) location.hash = ''
    return
  }
  if (!box || event.key !== 'Enter' || event.isComposing) return
  if (event.shiftKey && !(event.metaKey || event.ctrlKey)) return
  event.preventDefault()
  box.form?.requestSubmit()
})

document.addEventListener('input', (event) => {
  const form = event.target.closest?.('.c-composer')
  if (form) syncComposer(form)
  if (!event.target.matches('.c-textarea') || CSS.supports('field-sizing', 'content')) return
  event.target.style.height = 'auto'
  event.target.style.height = `${Math.min(event.target.scrollHeight + 2, 160)}px`
})

document.addEventListener('dragover', (event) => event.preventDefault())
document.addEventListener('drop', (event) => event.preventDefault())
window.addEventListener('hashchange', route)
document.addEventListener('error', (event) => event.target.closest?.('.c-thumb')?.classList.add('c-thumb--broken'), true)
document.addEventListener('scroll', (event) => updateJumpPills(event.target.closest?.('.c-panel__body')), true)
window.addEventListener('focus', refresh)
setInterval(refresh, 30000)
const reportRendered = (commentId) => api('/rendered', { method: 'POST', body: { commentId } }).catch(ignore)
new EventSource('/api/events').onmessage = async ({ data }) => {
  const change = JSON.parse(data)
  await refresh()
  if (change.table === 'board_comments' && change.op === 'INSERT' && change.author !== SETTINGS.owner) reportRendered(change.commentId)
}
setInterval(() => {
  refreshTimes()
  if (view.board) renderBoard()
}, 30000)
const applyLimits = async () => {
  view.limits = await api('/limits')
  Object.assign(SETTINGS, { owner: view.limits.owner, prUrl: view.limits.prUrl })
  document.documentElement.style.setProperty('--card-body-lines', view.limits.cardBodyLines)
}

renderQuickAdd()
applyLimits().then(load).then(route)
