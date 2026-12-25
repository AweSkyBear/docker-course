const $ = (id) => document.getElementById(id)

async function call(path, options) {
  const res = await fetch(`/api${path}`, options)
  const body = await res.json()
  if (!res.ok) throw new Error(body.error)
  return body
}

async function showEntries() {
  const { entries } = await call('/entries')
  $('entries').replaceChildren(
    ...entries.map((e) => {
      const li = document.createElement('li')
      li.textContent = `${e.author}: ${e.message}` // textContent, so entries cannot inject HTML
      return li
    }),
  )
}

async function showInfo() {
  const { greeting, visits } = await call('/info')
  $('info').textContent = visits === null ? `${greeting}!` : `${greeting}! This page was opened ${visits} time(s).`
}

const report = (err) => ($('info').textContent = `Something went wrong: ${err.message}`)

$('form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const form = event.target
  try {
    await call('/entries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    })
    form.reset()
    await showEntries()
  } catch (err) {
    report(err)
  }
})

Promise.all([showInfo(), showEntries()]).catch(report)
