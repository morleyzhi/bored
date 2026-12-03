const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const SETTINGS = { owner: 'owner', prUrl: '' }
const LINK_PATTERN = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]])|(?<![\w&/#])#(\d{4,})\b/g
const WEB_PROTOCOLS = ['http:', 'https:']
const isWebUrl = (href) => URL.canParse(href) && WEB_PROTOCOLS.includes(new URL(href).protocol)
const Link = (href, text) => (isWebUrl(href) ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : esc(text))
const linkify = (text, { formatText = esc } = {}) => {
  const source = String(text ?? '')
  let html = ''
  let last = 0
  for (const match of source.matchAll(LINK_PATTERN)) {
    const [whole, label, labelUrl, bareUrl, pull] = match
    html += formatText(source.slice(last, match.index))
    if (label) html += Link(labelUrl, label)
    else if (bareUrl) html += Link(bareUrl, bareUrl)
    else if (SETTINGS.prUrl) html += Link(`${SETTINGS.prUrl}${pull}`, `#${pull}`)
    else html += esc(whole)
    last = match.index + whole.length
  }
  return html + formatText(source.slice(last))
}
const formatBold = (text) => esc(text).replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
const inlineMarkdown = (text) => text.split(/(`[^`\n]+`)/)
  .map((part, index) => (index % 2 ? `<code class="c-code">${esc(part.slice(1, -1))}</code>` : linkify(part, { formatText: formatBold })))
  .join('')
const LIST_ITEM = /^\s*(?:[-*]|(\d+)[.)])\s+(.*)$/
const FENCE = /^\s*```\s*([\w-]*)\s*$/
const HEADING = /^#{1,6}\s+(.*)$/
const isBlockStart = (line) => LIST_ITEM.test(line) || FENCE.test(line) || HEADING.test(line)
const MAX_COPY_ROWS = 12
const CopyField = (text) => {
  const lines = text.split('\n')
  const field = lines.length > 1
    ? `<textarea class="c-input c-copy__input c-copy__input--multi" readonly aria-label="Text to paste" rows="${Math.min(lines.length, MAX_COPY_ROWS)}">${esc(text)}</textarea>`
    : `<input class="c-input c-copy__input" readonly aria-label="Text to paste" value="${esc(text)}">`
  return `<div class="c-copy">${field}${Button({ label: 'Copy', 'data-copy': true })}</div>`
}
const Markdown = (source) => {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').split('\n')
  const blocks = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    const fence = line.match(FENCE)
    const item = line.match(LIST_ITEM)
    const heading = line.match(HEADING)
    if (fence) {
      const body = []
      for (index += 1; index < lines.length && !FENCE.test(lines[index]); index += 1) body.push(lines[index])
      index += 1
      blocks.push(fence[1] === 'copy' ? CopyField(body.join('\n').trim()) : `<pre class="c-pre"><code>${esc(body.join('\n'))}</code></pre>`)
    } else if (item) {
      const isOrdered = Boolean(item[1])
      const items = []
      for (let next = item; next && Boolean(next[1]) === isOrdered; next = lines[index]?.match(LIST_ITEM)) {
        items.push(`<li>${inlineMarkdown(next[2])}</li>`)
        index += 1
      }
      blocks.push(isOrdered ? `<ol class="c-md-list" start="${Number(item[1])}">${items.join('')}</ol>` : `<ul class="c-md-list">${items.join('')}</ul>`)
    } else if (heading) {
      blocks.push(`<p><strong>${inlineMarkdown(heading[1])}</strong></p>`)
      index += 1
    } else if (!line.trim()) {
      index += 1
    } else {
      const paragraph = []
      for (; index < lines.length && lines[index].trim() && !isBlockStart(lines[index]); index += 1) paragraph.push(inlineMarkdown(lines[index]))
      blocks.push(`<p>${paragraph.join('<br>')}</p>`)
    }
  }
  return blocks.join('')
}
const attrs = (map = {}) => Object.entries(map).filter(([, value]) => value !== undefined && value !== false)
  .map(([key, value]) => (value === true ? key : `${key}="${esc(value)}"`)).join(' ')
const STALE_MS = 2 * 24 * 60 * 60 * 1000
const STATE_LABELS = { you: 'Needs you', work: 'In progress', backlog: 'Backlog', done: 'Done' }

const Button = ({ label, variant = 'plain', ...rest }) => `<button class="c-button c-button--${variant}" ${attrs(rest)}>${esc(label)}</button>`

const Input = ({ label, multiline = false, ...rest }) => {
  const control = multiline ? `<textarea class="c-input c-textarea" rows="1" ${attrs(rest)}></textarea>` : `<input class="c-input" ${attrs(rest)}>`
  return label ? `<label class="c-field"><span>${esc(label)}</span>${control}</label>` : control
}

const Select = ({ label, options, current, ...rest }) => {
  const list = options.map(([value, text]) => `<option value="${esc(value)}" ${String(current ?? '') === String(value) ? 'selected' : ''}>${esc(text)}</option>`)
  return `<label class="c-field c-field--inline"><span>${esc(label)}</span><select class="c-input" ${attrs(rest)}>${list.join('')}</select></label>`
}

const FilterBar = ({ name, options, current }) =>
  `<div class="c-filterbar">${options.map(([value, label]) =>
    Button({ label, variant: value === current ? 'selected' : 'plain', [`data-${name}`]: value })).join('')}</div>`


const StateFlag = ({ state }) => Flags([STATE_LABELS[state]])

const SINCE_KEY = 'board:since'
if (!localStorage.getItem(SINCE_KEY)) localStorage.setItem(SINCE_KEY, new Date().toISOString())
const seenAt = (id) => [localStorage.getItem(`board:seen:${id}`) ?? '', localStorage.getItem(SINCE_KEY)].sort().pop()
const markSeen = (id) => localStorage.setItem(`board:seen:${id}`, new Date().toISOString())
const isUnread = (item) => (item.agent_reply_times ?? []).some((time) => new Date(time).toISOString() > seenAt(item.id))
const UnreadDot = (item) => (isUnread(item) ? '<span class="c-dot" title="New agent reply"></span>' : '')

const Flags = (texts) => (texts.length ? `<span class="c-flag">${texts.map(esc).join(' · ')}</span>` : '')

const itemFlags = (item) => Flags([
  item.state !== 'done' && item.last_author === SETTINGS.owner && 'Awaiting agent reply',
  item.state === 'work' && !item.holder && 'Unclaimed',
  item.state !== 'done' && Date.now() - new Date(item.updated) > STALE_MS && 'No update in 2+ days',
].filter(Boolean))

const PRIORITY_LEVELS = [['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]
const IMPACT_LEVELS = [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']]
const levelLabel = (levels, value) => levels.find(([level]) => level === value)?.[1] ?? ''

const PriorityImpactControl = (item) => `<span class="c-controls">
  ${Select({ label: 'Priority', options: [['', '-'], ...PRIORITY_LEVELS], current: item.priority, 'data-edit': 'priority', 'data-id': item.id })}
  ${Select({ label: 'Impact', options: [['', '-'], ...IMPACT_LEVELS], current: item.impact, 'data-edit': 'impact', 'data-id': item.id })}
</span>`

const CloseTaskControl = (item, { isOpen = false } = {}) => {
  if (item.state === 'done') return ''
  if (!isOpen) return Button({ label: 'Close task', type: 'button', 'data-close-task': item.id })
  return `<form class="c-close-task" data-close-form="${esc(item.id)}"><input class="c-input" name="message" placeholder="Message to the agent (optional)" aria-label="Message to the agent" autocomplete="off">${Button({ label: 'Close task', variant: 'primary', type: 'submit' })}${Button({ label: 'Cancel', type: 'button', 'data-close-cancel': item.id })}</form>`
}

const PRIORITY_CODES = { critical: 'P0', high: 'P1', medium: 'P2', low: 'P3' }
const IMPACT_BARS = { low: 1, medium: 2, high: 3 }
const IMPACT_BAR_HEIGHTS = [4, 7, 10]
const ImpactIcon = (impact) => {
  const label = `${levelLabel(IMPACT_LEVELS, impact)} impact`
  const bars = IMPACT_BAR_HEIGHTS.map((height, index) =>
    `<rect class="c-impact__bar ${index < IMPACT_BARS[impact] ? 'c-impact__bar--on' : ''}" x="${1 + index * 4.5}" y="${12 - height}" width="3" height="${height}" rx="0.5"/>`).join('')
  return `<span class="c-impact" role="img" aria-label="${label}" title="${label}"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">${bars}</svg></span>`
}
const PriorityImpactText = (item) => [item.priority && `<span class="c-priority" title="${levelLabel(PRIORITY_LEVELS, item.priority)} priority">${PRIORITY_CODES[item.priority]}</span>`, item.impact && ImpactIcon(item.impact)]
  .filter(Boolean).join('')

const TaskLead = (item) => `<span>${[TaskId(item), esc(item.area), item.holder && esc(item.holder), item.parent_id && `part of <a href="#${esc(item.parent_id)}">${esc(item.parent_id)}</a>`].filter(Boolean).join(' · ')}</span>`

const TaskId = ({ id }) => `<span class="c-id">${esc(id)}</span>`

const Meta = (parts) => `<div class="c-meta">${parts.filter(Boolean).join('')}</div>`

const DECISION_NOTES = ['Approved', 'Declined']
const waitingText = (item) => (DECISION_NOTES.includes(item.action) ? `${item.action}; waiting on ${item.waiting_on}` : `waiting on ${item.waiting_on}`)
const TaskCard = (item, { isRecent = false, isSelected = false } = {}) => `<article class="c-card ${item.state === 'you' ? 'c-card--attention' : ''} ${item.state === 'backlog' ? 'c-card--backlog' : ''} ${isRecent ? 'c-card--recent' : ''} ${isSelected ? 'c-card--selected' : ''}" data-open="${esc(item.id)}">
  ${HeaderRow({ lead: UnreadDot(item) + TaskLead(item), trail: PriorityImpactText(item) })}
  <p class="c-title c-clamp">${esc(item.title)}</p>
  ${item.why ? `<p class="c-text c-clamp">${esc(item.why)}</p>` : ''}
  ${item.state === 'you' && item.action ? `<p class="c-text c-action">${esc(item.action)}</p>` : ''}
  ${item.state === 'you' && item.cmd ? `<p class="c-command">${esc(item.cmd)}</p>` : ''}
  ${itemFlags(item) || item.waiting_on ? Meta([item.waiting_on && `<span>${esc(waitingText(item))}</span>`, itemFlags(item)]) : ''}
</article>`

const DoneRow = (item) => `<li class="c-row" data-open="${esc(item.id)}">
  <span class="c-score">${levelLabel(IMPACT_LEVELS, item.impact)}</span>
  <div><p class="c-title">${esc(item.title)}</p>${item.outcome ? `<p class="c-text c-text--quiet">${esc(item.outcome)}</p>` : ''}</div>
</li>`

const GroupHeader = ({ label, trail = '', isToggle = false, isOpen = false }) => `<div class="c-grouphead ${isToggle ? 'c-grouphead--toggle' : ''}" ${attrs(isToggle ? { 'data-toggle-done': true, role: 'button', tabindex: 0, 'aria-expanded': String(isOpen) } : {})}><div class="c-grouphead__label">${isToggle ? CHEVRON_ICON : ''}${label}</div>${trail}</div>`
const CHEVRON_ICON = '<svg class="c-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 2.5L8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'

const Empty = (text) => `<p class="c-empty">${esc(text)}</p>`

const Section = ({ title, body }) => `<section class="c-section">${title ? `<h2 class="c-heading">${esc(title)}</h2>` : ''}${body}</section>`

const Grid = (cards, emptyText = '') => (cards.length ? `<div class="c-grid">${cards.join('')}</div>` : Empty(emptyText))

const List = (rows, emptyText) => (rows.length ? `<ol class="c-list">${rows.join('')}</ol>` : Empty(emptyText))

const ShowMore = (html, key) => `<div class="c-more" ${attrs({ 'data-more': key })}><div class="c-more__body">${html}</div><button class="c-button c-more__toggle" type="button" data-more-toggle hidden>Show more</button></div>`

const expandedText = new Set()
const setMoreOpen = (box, isOpen) => {
  box.classList.toggle('c-more--open', isOpen)
  box.querySelector('.c-more__toggle').textContent = isOpen ? 'Show less' : 'Show more'
}
const fitShowMore = (root) => root.querySelectorAll('.c-more').forEach((box) => {
  setMoreOpen(box, false)
  const body = box.querySelector('.c-more__body')
  const isOverflowing = body.scrollHeight > body.clientHeight + 1
  box.classList.toggle('c-more--overflow', isOverflowing)
  box.querySelector('.c-more__toggle').hidden = !isOverflowing
  setMoreOpen(box, isOverflowing && expandedText.has(box.dataset.more))
})
const toggleMore = (button) => {
  const box = button.closest('.c-more')
  const isOpen = !box.classList.contains('c-more--open')
  if (isOpen) expandedText.add(box.dataset.more)
  else expandedText.delete(box.dataset.more)
  const scroller = box.closest('.c-scroll') ?? document.scrollingElement
  const top = button.getBoundingClientRect().top
  setMoreOpen(box, isOpen)
  scroller.scrollTop += button.getBoundingClientRect().top - top
}

const FieldList = (pairs, { moreKey = 'fields' } = {}) => `<dl class="c-fieldlist">${pairs.filter(([, value]) => value)
  .map(([label, value]) => `<dt>${esc(label)}</dt><dd>${ShowMore(linkify(value), `${moreKey}:${label}`)}</dd>`).join('')}</dl>`

const relativeTime = (time) => {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(time)) / 1000))
  if (seconds < 5) return 'now'
  const [unit, size] = [['d', 86400], ['h', 3600], ['m', 60], ['s', 1]].find(([, size]) => seconds >= size)
  return `${Math.floor(seconds / size)}${unit}`
}
const Time = (time) => `<time data-time="${esc(time)}" title="${esc(new Date(time).toLocaleString())}">${relativeTime(time)}</time>`
const refreshTimes = () => document.querySelectorAll('time[data-time]').forEach((node) => (node.textContent = relativeTime(node.dataset.time)))

const STATUS_TEXT = { pending: 'Sending…', failed: 'Not sent' }
const GROUP_MS = 10 * 60 * 1000
const Avatar = (author) => `<span class="c-avatar c-avatar--${author === SETTINGS.owner ? 'person' : 'agent'}" aria-hidden="true">${esc(author.charAt(0).toUpperCase())}</span>`
const messageStatus = (comment) => (comment.status ? `<span class="c-message__status c-message__status--${comment.status}">${STATUS_TEXT[comment.status]}${comment.status === 'failed' ? ` ${Button({ label: 'Retry', 'data-retry': comment.localId })}` : ''}</span>` : '')

const unique = (values) => [...new Set(values)]
const IMAGE_EXTENSION = '\\.(?:png|jpe?g|gif|webp)'
const IMAGE_URL = new RegExp(`https?://[^\\s<>"'\`)\\]]+?${IMAGE_EXTENSION}(?:\\?[^\\s<>"'\`)\\]]*)?(?![\\w.])`, 'gi')
const LOCAL_IMAGE_PATH = new RegExp(`(?<![^\\s(\`'"])~?/[^\\s<>"'\`)\\]]+?${IMAGE_EXTENSION}(?![\\w.])`, 'gi')
const localImageSrc = (path) => `/api/local-image?path=${encodeURIComponent(path)}`
const linkedImages = (text) => unique([...text.matchAll(LOCAL_IMAGE_PATH)].map(([path]) => localImageSrc(path)).concat([...text.matchAll(IMAGE_URL)].map(([url]) => url)))

const MessageBody = (comment) => {
  const body = `<div class="c-message__body">${Markdown(comment.body)}</div>`
  return comment.author === SETTINGS.owner ? ShowMore(body, `comment:${comment.id ?? comment.localId}`) : body
}

const Comment = (comment, { isContinued = false } = {}) => `<div class="c-message ${isContinued ? 'c-message--continued' : ''} ${comment.status ? `c-message--${comment.status}` : ''}" ${attrs({ 'data-local': comment.localId })}>
  <div class="c-message__gutter">${isContinued ? '' : Avatar(comment.author)}</div>
  <div class="c-message__main">
    ${isContinued ? '' : `<div class="c-message__header"><span class="c-message__author">${esc(comment.author)}</span>${comment.status ? '' : Time(comment.created)}</div>`}
    ${comment.body ? MessageBody(comment) : ''}${Images(comment.images)}${Images(linkedImages(comment.body ?? ''))}${messageStatus(comment)}
  </div></div>`

const isSameGroup = (previous, comment) => previous && previous.author === comment.author && !previous.status && new Date(comment.created) - new Date(previous.created) < GROUP_MS
const Thread = (comments, { after = () => '' } = {}) => `<div class="c-thread">${comments.map((comment, index) => Comment(comment, { isContinued: isSameGroup(comments[index - 1], comment) }) + after(comment)).join('')
  || Empty('No messages yet. Ask the agent anything about this task.')}</div>`

const imageSrc = (image) => (typeof image === 'number' ? `/api/images/${image}` : image)
const Images = (images = []) => (images.length ? `<div class="c-images">${images.map((image) =>
  `<a class="c-thumb" href="${esc(imageSrc(image))}" target="_blank" rel="noopener noreferrer" aria-label="Open image"><img src="${esc(imageSrc(image))}" alt="" width="112" height="112" loading="lazy" decoding="async"></a>`).join('')}</div>` : '')

const AttachmentChip = ({ localUrl, status }, index) => `<span class="c-attachment ${status === 'uploading' ? 'c-attachment--uploading' : ''}">
  <img src="${esc(localUrl)}" alt="Attached image">${IconButton({ icon: CLOSE_ICON, label: 'Remove image', 'data-remove-image': index })}</span>`

const Composer = ({ id, name, placeholder, label, draftKey }) =>
  `<form class="c-composer" id="${esc(id)}"><div class="c-composer__box"><div class="c-attachments" hidden></div>${Input({ multiline: true, name, placeholder, 'data-draft': draftKey })}</div>${Button({ label, variant: 'primary', disabled: true })}</form>`

const DECISION_TEXT = { approved: 'Approved', declined: 'Declined' }
const ClockTime = (time) => `<time title="${esc(new Date(time).toLocaleString())}">${esc(new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }))}</time>`
const DecisionFlag = (status, time) => `<span class="c-flag">${DECISION_TEXT[status]} ${ClockTime(time)}</span>`
const ApprovalBox = (request, { isEnabled, isPaired }) => {
  const what = `<span class="c-approval__what">${esc(request.action)} <span class="c-id">${esc(request.target)}</span></span>`
  if (request.status !== 'open') return `<div class="c-approval" data-request="${request.id}">${what}${DecisionFlag(request.status, request.decided)}</div>`
  if (!isEnabled) return `<div class="c-approval">${what}<span class="c-flag">Approval requested. Approvals are turned off.</span></div>`
  if (!isPaired) return `<form class="c-approval" data-pair>${what}<input class="c-input c-approval__code" name="code" placeholder="Code from bin/board-pair" autocomplete="off">${Button({ label: 'Pair this browser' })}</form>`
  return `<div class="c-approval" data-request="${request.id}" data-agent="${esc(request.created_by)}">${what}${Button({ label: 'Approve', variant: 'primary', 'data-decide': `${request.id}:approve` })}${Button({ label: 'Decline', 'data-decide': `${request.id}:decline` })}</div>`
}

const ErrorText = (id) => `<p class="c-error" id="${esc(id)}"></p>`

const HeaderRow = ({ lead, trail = '', isBar = false, tag = 'div', id }) =>
  `<${tag} class="c-headrow ${isBar ? 'c-headrow--bar' : ''}" ${attrs({ id })}><div class="c-headrow__lead">${lead}</div>${trail ? `<div class="c-headrow__trail">${trail}</div>` : ''}</${tag}>`

const IconButton = ({ icon, label, ...rest }) => `<button class="c-icon-button" type="button" aria-label="${esc(label)}" title="${esc(label)}" ${attrs(rest)}>${icon}</button>`
const CLOSE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>'

const Panel = ({ header, body, footer }) => `${HeaderRow({ tag: 'header', isBar: true, lead: header, trail: IconButton({ icon: CLOSE_ICON, label: 'Close', 'data-close': true }) })}
  <div class="c-panel__scrollarea">${JumpPill({ end: 'top', label: 'Jump to top' })}<div class="c-panel__body c-scroll">${body}</div>${JumpPill({ end: 'bottom', label: 'Jump to latest' })}</div><div class="c-panel__footer">${footer}</div>`

const JUMP_ARROWS = { top: 'M6 10V2M2.5 5.5L6 2l3.5 3.5', bottom: 'M6 2v8M2.5 6.5L6 10l3.5-3.5' }
const JumpPill = ({ end, label }) => `<button class="c-jump c-jump--${end}" type="button" data-jump="${end}" hidden><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="${JUMP_ARROWS[end]}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>${esc(label)}</button>`
const JUMP_SHOW_PX = 300
const updateJumpPills = (scroller) => {
  const area = scroller?.closest('.c-panel__scrollarea')
  if (!area) return
  const fromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight
  area.querySelector('[data-jump="top"]').hidden = scroller.scrollTop < JUMP_SHOW_PX
  area.querySelector('[data-jump="bottom"]').hidden = fromBottom < JUMP_SHOW_PX
}
const jumpTo = (button) => {
  const scroller = button.closest('.c-panel__scrollarea').querySelector('.c-scroll')
  scroller.scrollTo({ top: button.dataset.jump === 'top' ? 0 : scroller.scrollHeight, behavior: 'smooth' })
}
