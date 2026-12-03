const now = new Date().toISOString()
const sample = { id: 'T7', state: 'work', priority: 'high', impact: 'medium', area: 'Checkout', title: 'Keep the cart when sign-in expires', why: 'Shoppers lose their cart when the session times out mid-checkout.', holder: 'web-agent', updated: now, comment_count: 2 }
const needsYou = { ...sample, id: 'T8', state: 'you', title: 'Pick the empty-cart message', action: 'Reply A or B: A is shorter, B links to deals.', cmd: 'open https://example.com/preview', last_author: 'owner', agent_reply_times: [now, now] }
const unclaimed = { ...sample, id: 'M3', holder: null, impact: null, comment_count: 0, parent_id: 'T7', updated: '2026-11-01' }
const done = [{ ...sample, state: 'done', impact: 'high', outcome: 'Carts survive a 30-minute timeout.' }, { ...sample, state: 'done', impact: null, title: 'Remove the old cart banner' }]
const comments = [{ author: 'owner', body: 'Use the shorter one.', created: now }, { author: 'agent', body: 'Done, live on the preview site.', created: now }]
const block = (title, body) => Section({ title, body })

document.getElementById('gallery').innerHTML = `${HeaderRow({ tag: 'header', isBar: true, lead: 'Bored components' })}
  ${block('Button', Meta([Button({ label: 'Plain' }), Button({ label: 'Selected', variant: 'selected' }), Button({ label: 'Primary', variant: 'primary' })]))}
  ${block('FilterBar', FilterBar({ name: 'range', options: [['today', 'Today'], ['week', 'This week']], current: 'week' }))}
  ${block('Input and Select', Input({ label: 'Title', placeholder: 'A task title' }) + Input({ label: 'Why', multiline: true }) + Select({ label: 'State', options: Object.entries(STATE_LABELS), current: 'work' }))}
  ${block('Flags, StateFlag and UnreadDot', Meta([UnreadDot(needsYou), StateFlag({ state: 'work' }), Flags(['Awaiting agent reply', 'Unclaimed'])]))}
  ${block('PriorityImpactControl', PriorityImpactControl(sample))}
  ${block('TaskCard', Grid([TaskCard(needsYou), TaskCard(sample), TaskCard(unclaimed)]))}
  ${block('DoneRow in a List', List(done.map(DoneRow)))}
  ${block('FieldList', FieldList([['Holder', 'web-agent'], ['Why', sample.why], ['Context', 'Created on the board by owner']]))}
  ${block('ShowMore', ShowMore(Array.from({ length: 16 }, (_, index) => `Line ${index + 1} of a long ask.`).join('<br>'), 'gallery:long') + ShowMore('A short ask shows no button.', 'gallery:short'))}
  ${block('Thread and Composer', Thread(comments) + Composer({ id: 'demo', name: 'body', placeholder: 'Feedback for the agent', label: 'Send', draftKey: 'gallery' }))}
  ${block('Empty and ErrorText', Empty('Nothing needs you right now.') + '<p class="c-error">Set an impact (High, Medium or Low) before marking it done</p>')}`

fitShowMore(document)
document.addEventListener('click', (event) => {
  if (event.target.dataset.moreToggle !== undefined) toggleMore(event.target)
})
