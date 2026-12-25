const list = document.querySelector('#monitors')
const summary = document.querySelector('#summary')
const form = document.querySelector('#add')
const message = document.querySelector('#message')

// textContent only: names and URLs are user input and must never be parsed as HTML.
function el(tag, className, text) {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}

async function call(path, options = {}) {
  const token = form.elements.token.value
  const res = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
  })
  const body = res.status === 204 ? null : await res.json().catch(() => null)
  if (!res.ok) throw new Error(body?.error ?? `The server answered ${res.status}`)
  return body
}

function button(label, action) {
  const node = el('button', '', label)
  node.type = 'button'
  node.addEventListener('click', () => run(action))
  return node
}

async function run(action) {
  message.textContent = ''
  try {
    await action()
    await refresh()
  } catch (err) {
    message.textContent = err.message
  }
}

function row(m) {
  const state = m.checked_at === null ? 'waiting' : m.ok ? 'up' : 'down'
  const li = document.createElement('li')
  const actions = document.createElement('span')
  actions.append(
    button('Check now', () => call(`/api/monitors/${m.id}/check`, { method: 'POST' })),
    ' ',
    button('Remove', () => call(`/api/monitors/${m.id}`, { method: 'DELETE' })),
  )
  const facts = [m.url]
  if (m.status) facts.push(`HTTP ${m.status}`)
  if (m.error) facts.push(m.error)
  if (m.checked_at) facts.push(`${m.latency_ms} ms`, `${m.uptime_24h}% in 24 h`)
  li.append(el('span', `badge ${state}`, state), el('span', 'name', m.name), actions, el('span', 'detail', facts.join(' · ')))
  return li
}

async function refresh() {
  try {
    const { monitors } = await call('/api/monitors')
    const down = monitors.filter((m) => m.ok === false).length
    summary.textContent = monitors.length === 0 ? 'Nothing to watch yet.' : down ? `${down} of ${monitors.length} down` : 'No known problems'
    list.replaceChildren(...monitors.map(row))
  } catch (err) {
    summary.textContent = `Cannot load the status: ${err.message}`
  }
}

form.addEventListener('submit', (event) => {
  event.preventDefault()
  run(async () => {
    const { name, url } = form.elements
    await call('/api/monitors', { method: 'POST', body: JSON.stringify({ name: name.value, url: url.value }) })
    name.value = url.value = ''
  })
})

refresh()
setInterval(refresh, 5000)
