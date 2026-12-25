// Checks the data inside every <SequencePlayer> and <Quiz>, internal links, and LabLink targets.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

let problems = 0
const warn = (file, msg) => {
  problems++
  console.log(`✘ ${file}: ${msg}`)
}
const parse = (file, expr) => {
  try {
    return new Function(`return (${expr})`)()
  } catch (e) {
    warn(file, `cannot parse component data (${e.message})`)
  }
}
function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) yield* walk(p)
    else if (p.endsWith('.md') && e.name !== 'SPEC.md') yield p
  }
}
const pageExists = (link) => {
  const path = link.split('#')[0]
  if (!path) return true
  return existsSync(join('docs', path.endsWith('/') ? `${path}index.md` : `${path}.md`)) || existsSync(join('docs/public', path))
}

const answers = [0, 0, 0, 0, 0]
let players = 0
let questions = 0
for (const file of walk('docs')) {
  const raw = readFileSync(file, 'utf8')
  const text = raw.replace(/^(\s*)(`{3,}|~{3,})[\s\S]*?^\s*\2/gm, '') // ignore fenced code

  for (const [tag] of text.matchAll(/<SequencePlayer[\s\S]*?\n?\/>/g)) {
    players++
    if (/\n\s*\n/.test(tag)) warn(file, 'blank line inside <SequencePlayer>')
    const actors = parse(file, tag.match(/:actors="([^"]*)"/)?.[1])
    const steps = parse(file, tag.match(/:steps="([^"]*)"/)?.[1])
    if (!actors || !steps) continue
    const ids = new Set(actors.map((a) => a.id))
    if (actors.length < 2 || actors.length > 5) warn(file, `${actors.length} actors`)
    for (const a of actors) if (a.label.length > 14) warn(file, `actor label too long: ${a.label}`)
    for (const s of steps) {
      if (!s.say) warn(file, `step without caption: ${s.label}`)
      if (s.label?.length > 38) warn(file, `step label too long (${s.label.length}): ${s.label}`)
      for (const id of [s.from, s.to, ...[s.over ?? []].flat()]) if (id && !ids.has(id)) warn(file, `unknown actor: ${id}`)
    }
  }
  for (const [tag] of text.matchAll(/<Quiz[\s\S]*?\n?\/>/g)) {
    if (/\n\s*\n/.test(tag)) warn(file, 'blank line inside <Quiz>')
    for (const q of parse(file, tag.match(/:questions="([^"]*)"/)?.[1]) ?? []) {
      questions++
      answers[q.answer]++
      if (!(q.answer in q.options)) warn(file, `answer out of range: ${q.q}`)
      if (!q.explain) warn(file, `no explanation: ${q.q}`)
    }
  }
  for (const [, link] of text.matchAll(/\]\((\/[^)\s]*)\)/g)) if (!pageExists(link)) warn(file, `dead link: ${link}`)
  for (const [, lab] of text.matchAll(/<LabLink[^>]*\slab="([^"]+)"/g)) if (!existsSync(join('labs', lab))) warn(file, `missing lab: ${lab}`)
}
console.log(`${players} walkthroughs, ${questions} quiz questions (correct answer positions: ${answers.join('/')})`)
console.log(problems ? `${problems} problem(s)` : '✔ components and links look good')
process.exit(problems ? 1 : 0)
