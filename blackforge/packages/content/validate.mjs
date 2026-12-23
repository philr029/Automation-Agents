#!/usr/bin/env node
// Validates paths/*.json and labs/*.json against SCHEMA.md. No dependencies.
// Usage: node validate.mjs [paths|labs]   (default: both). Exits 1 on any error.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))
const only = process.argv[2]
if (only && !['paths', 'labs'].includes(only)) {
  console.error('usage: node validate.mjs [paths|labs]')
  process.exit(2)
}

const DOMAINS = ['Foundations', 'Administration', 'Certification', 'Defence', 'Governance', 'Cloud']
const LEVELS = ['beginner', 'intermediate', 'advanced']
const TOPICS = ['Identity', 'Email', 'Network', 'Endpoint', 'Cloud', 'Web', 'Response', 'Reporting']
const QUESTION_TYPES = ['single', 'multi', 'scenario']
const TASK_TYPES = ['single', 'multi', 'text', 'report']
const LANGUAGES = ['text', 'json', 'xml', 'ini', 'powershell']
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const errors = []
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const isStr = (v) => typeof v === 'string' && v.trim() !== ''

/** Error reporter bound to one file. `where` is a human-readable location. */
const reporter = (file) => (where, message) => errors.push(`${file}: ${where}: ${message}`)

function keys(err, where, obj, required, optional = []) {
  if (!isObj(obj)) return err(where, 'must be an object'), false
  for (const k of required) if (!(k in obj)) err(where, `missing field "${k}"`)
  for (const k of Object.keys(obj)) {
    if (!required.includes(k) && !optional.includes(k)) err(where, `unknown field "${k}"`)
  }
  return true
}
const str = (err, where, v) => isStr(v) || (err(where, 'must be a non-empty string'), false)
const oneOf = (err, where, v, allowed) => allowed.includes(v) || err(where, `"${v}" is not one of ${allowed.join(', ')}`)
const posInt = (err, where, v) => (Number.isInteger(v) && v > 0) || err(where, 'must be a positive integer')
function list(err, where, v, min = 1) {
  if (!Array.isArray(v)) return err(where, 'must be an array'), []
  if (v.length < min) err(where, `needs at least ${min} item(s)`)
  return v
}
const strList = (err, where, v, min = 1) => list(err, where, v, min).forEach((s, i) => str(err, `${where}[${i}]`, s))
function unique(err, where, values, label) {
  const seen = new Set()
  for (const v of values) {
    if (seen.has(v)) err(where, `duplicate ${label} "${v}"`)
    seen.add(v)
  }
}
const slug = (err, where, v) => (typeof v === 'string' && SLUG.test(v)) || err(where, `invalid slug ${JSON.stringify(v)}`)

function markdown(err, where, v) {
  if (!str(err, where, v)) return
  if ((v.match(/^```/gm) ?? []).length % 2) err(where, 'unbalanced code fence')
  const prose = v.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '')
  if (/^# /m.test(prose)) err(where, 'headings must start at ##')
  if (/<\/?(?:a|b|br|div|em|h[1-6]|i|iframe|img|li|ol|p|script|span|strong|style|table|td|th|tr|u|ul)\b[^>]*>/i.test(prose)) err(where, 'raw HTML is not allowed')
}

/** Options plus the answer array that refers to them. */
function choices(err, where, item, multi, single) {
  const options = list(err, `${where}.options`, item.options, 2)
  options.forEach((o, i) => {
    if (!keys(err, `${where}.options[${i}]`, o, ['id', 'text'])) return
    str(err, `${where}.options[${i}].id`, o.id)
    str(err, `${where}.options[${i}].text`, o.text)
  })
  const ids = options.map((o) => o?.id)
  unique(err, `${where}.options`, ids, 'option id')
  unique(err, `${where}.options`, options.map((o) => o?.text), 'option text')
  const answer = list(err, `${where}.answer`, item.answer)
  unique(err, `${where}.answer`, answer, 'answer')
  for (const a of answer) if (!ids.includes(a)) err(`${where}.answer`, `"${a}" is not an option id`)
  if (single && answer.length !== 1) err(`${where}.answer`, 'must hold exactly one id')
  if (multi && answer.length < 2) err(`${where}.answer`, 'a multi question needs two or more ids')
  if (answer.length >= options.length) err(`${where}.answer`, 'every option is correct')
}

function checkPath(err, doc, known) {
  const required = ['slug', 'title', 'summary', 'domain', 'level', 'order', 'certification', 'disclaimer', 'prerequisites', 'lessons']
  if (!keys(err, 'path', doc, required)) return
  str(err, 'title', doc.title)
  str(err, 'summary', doc.summary)
  oneOf(err, 'domain', doc.domain, DOMAINS)
  oneOf(err, 'level', doc.level, LEVELS)
  posInt(err, 'order', doc.order)
  if (doc.certification !== null) str(err, 'certification', doc.certification)
  if (doc.disclaimer !== null) str(err, 'disclaimer', doc.disclaimer)
  if (doc.domain === 'Certification' && !doc.certification) err('certification', 'required for Certification paths')
  if (doc.certification && !doc.disclaimer) err('disclaimer', 'required when certification is set')
  const prerequisites = list(err, 'prerequisites', doc.prerequisites, 0)
  unique(err, 'prerequisites', prerequisites, 'prerequisite')
  for (const p of prerequisites) {
    if (p === doc.slug) err('prerequisites', 'a path cannot require itself')
    else if (!known.has(p)) err('prerequisites', `no such path "${p}"`)
  }

  const lessons = list(err, 'lessons', doc.lessons)
  unique(err, 'lessons', lessons.map((l) => l?.slug), 'lesson slug')
  lessons.forEach((lesson, i) => {
    const at = `lessons[${lesson?.slug ?? i}]`
    if (!keys(err, at, lesson, ['slug', 'title', 'minutes', 'xp', 'objectives', 'body', 'flashcards', 'questions'])) return
    slug(err, `${at}.slug`, lesson.slug)
    str(err, `${at}.title`, lesson.title)
    posInt(err, `${at}.minutes`, lesson.minutes)
    posInt(err, `${at}.xp`, lesson.xp)
    strList(err, `${at}.objectives`, lesson.objectives)
    markdown(err, `${at}.body`, lesson.body)
    list(err, `${at}.flashcards`, lesson.flashcards).forEach((f, j) => {
      if (!keys(err, `${at}.flashcards[${j}]`, f, ['front', 'back'])) return
      str(err, `${at}.flashcards[${j}].front`, f.front)
      str(err, `${at}.flashcards[${j}].back`, f.back)
    })
    const questions = list(err, `${at}.questions`, lesson.questions)
    unique(err, `${at}.questions`, questions.map((q) => q?.slug), 'question slug')
    questions.forEach((q, j) => {
      const qat = `${at}.questions[${q?.slug ?? j}]`
      if (!keys(err, qat, q, ['slug', 'type', 'prompt', 'options', 'answer', 'explanation'])) return
      slug(err, `${qat}.slug`, q.slug)
      oneOf(err, `${qat}.type`, q.type, QUESTION_TYPES)
      markdown(err, `${qat}.prompt`, q.prompt)
      markdown(err, `${qat}.explanation`, q.explanation)
      choices(err, qat, q, q.type === 'multi', q.type === 'single')
    })
  })
}

function checkEvidence(err, at, e) {
  if (!isObj(e)) return err(at, 'must be an object')
  oneOf(err, `${at}.kind`, e.kind, ['table', 'text'])
  if (e.kind === 'table') {
    keys(err, at, e, ['id', 'title', 'kind', 'columns', 'rows'])
    strList(err, `${at}.columns`, e.columns)
    list(err, `${at}.rows`, e.rows).forEach((row, i) => {
      if (!Array.isArray(row) || row.length !== e.columns?.length) return err(`${at}.rows[${i}]`, 'cell count does not match columns')
      row.forEach((c, j) => typeof c === 'string' || err(`${at}.rows[${i}][${j}]`, 'cells must be strings'))
    })
  } else {
    keys(err, at, e, ['id', 'title', 'kind', 'language', 'content'])
    oneOf(err, `${at}.language`, e.language, LANGUAGES)
    str(err, `${at}.content`, e.content)
  }
  str(err, `${at}.id`, e.id)
  str(err, `${at}.title`, e.title)
}

function checkTask(err, at, t) {
  if (!isObj(t)) return err(at, 'must be an object')
  oneOf(err, `${at}.type`, t.type, TASK_TYPES)
  const extra = { single: ['options', 'answer'], multi: ['options', 'answer'], text: ['accept'], report: ['rubric'] }[t.type] ?? []
  keys(err, at, t, ['id', 'prompt', 'type', 'points', 'hint', 'explanation', ...extra])
  str(err, `${at}.id`, t.id)
  markdown(err, `${at}.prompt`, t.prompt)
  markdown(err, `${at}.explanation`, t.explanation)
  str(err, `${at}.hint`, t.hint)
  posInt(err, `${at}.points`, t.points)
  if (t.type === 'single' || t.type === 'multi') choices(err, at, t, t.type === 'multi', t.type === 'single')
  if (t.type === 'text') strList(err, `${at}.accept`, t.accept)
  if (t.type === 'report') {
    const rubric = list(err, `${at}.rubric`, t.rubric)
    unique(err, `${at}.rubric`, rubric.map((r) => r?.id), 'rubric id')
    rubric.forEach((r, i) => {
      const rat = `${at}.rubric[${r?.id ?? i}]`
      if (!keys(err, rat, r, ['id', 'label', 'keywords', 'points'])) return
      str(err, `${rat}.id`, r.id)
      str(err, `${rat}.label`, r.label)
      strList(err, `${rat}.keywords`, r.keywords)
      posInt(err, `${rat}.points`, r.points)
    })
    const sum = rubric.reduce((n, r) => n + (r?.points ?? 0), 0)
    if (sum !== t.points) err(`${at}.points`, `is ${t.points} but the rubric adds up to ${sum}`)
  }
}

function checkLab(err, doc, known) {
  const required = ['slug', 'title', 'summary', 'topic', 'level', 'minutes', 'xp', 'order', 'scenario', 'objectives', 'evidence', 'tasks', 'feedback', 'further']
  if (!keys(err, 'lab', doc, required)) return
  str(err, 'title', doc.title)
  str(err, 'summary', doc.summary)
  oneOf(err, 'topic', doc.topic, TOPICS)
  oneOf(err, 'level', doc.level, LEVELS)
  for (const k of ['minutes', 'xp', 'order']) posInt(err, k, doc[k])
  markdown(err, 'scenario', doc.scenario)
  strList(err, 'objectives', doc.objectives)
  const evidence = list(err, 'evidence', doc.evidence)
  unique(err, 'evidence', evidence.map((e) => e?.id), 'evidence id')
  evidence.forEach((e, i) => checkEvidence(err, `evidence[${e?.id ?? i}]`, e))
  const tasks = list(err, 'tasks', doc.tasks)
  unique(err, 'tasks', tasks.map((t) => t?.id), 'task id')
  tasks.forEach((t, i) => checkTask(err, `tasks[${t?.id ?? i}]`, t))
  if (keys(err, 'feedback', doc.feedback, ['pass', 'retry'])) {
    str(err, 'feedback.pass', doc.feedback.pass)
    str(err, 'feedback.retry', doc.feedback.retry)
  }
  list(err, 'further', doc.further, 0).forEach((f, i) => {
    if (!keys(err, `further[${i}]`, f, ['path', 'label'])) return
    str(err, `further[${i}].label`, f.label)
    if (!known.has(f.path)) err(`further[${i}].path`, `no such path "${f.path}"`)
  })
}

// --- IP addresses: only documentation, private, loopback and conceptual ones ---
const V4_ALLOWED = [
  '192.0.2.0/24', '198.51.100.0/24', '203.0.113.0/24', // RFC 5737
  '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', // RFC 1918
  '127.0.0.0/8', '169.254.0.0/16', '224.0.0.0/4', // loopback, link-local, multicast
]
const v4int = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
const inV4 = (ip, cidr) => {
  const [base, bits] = cidr.split('/')
  const size = 2 ** (32 - Number(bits))
  return Math.floor(v4int(ip) / size) === Math.floor(v4int(base) / size)
}
/** 0.0.0.0, and contiguous netmasks such as 255.255.255.0 (includes broadcast). */
const conceptualV4 = (ip) => ip === '0.0.0.0' || (ip.startsWith('255.') && /^1+0*$/.test(v4int(ip).toString(2).padStart(32, '0')))

function v6Prefix(text) {
  // Returns the first two groups as numbers, or null when this is not an IPv6 address.
  const halves = text.split('::')
  if (halves.length > 2) return null
  const groups = halves.flatMap((h) => (h ? h.split(':') : []))
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/i.test(g))) return null
  if (halves.length === 1 ? groups.length !== 8 : groups.length > 7) return null
  const head = halves[0] ? halves[0].split(':') : []
  return [parseInt(head[0] ?? '0', 16), parseInt(head[1] ?? '0', 16)]
}
const v6ok = (text) => {
  if (text === '::' || text === '::1') return true
  const [a, b] = v6Prefix(text)
  return (a === 0x2001 && b === 0xdb8) || (a & 0xffc0) === 0xfe80 || (a & 0xfe00) === 0xfc00 || (a & 0xff00) === 0xff00
}

function checkAddresses(err, value, where = '') {
  if (Array.isArray(value)) return value.forEach((v, i) => checkAddresses(err, v, `${where}[${i}]`))
  if (isObj(value)) return Object.entries(value).forEach(([k, v]) => checkAddresses(err, v, where ? `${where}.${k}` : k))
  if (typeof value !== 'string') return
  for (const [, raw, ptr] of value.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?!\d)(\.[a-z])?/gi)) {
    const ip = ptr ? raw.split('.').reverse().join('.') : raw // reverse-DNS and DNSBL names list octets backwards
    if (ip.split('.').some((o) => Number(o) > 255)) continue // not an address, e.g. an invalid example
    if (!conceptualV4(ip) && !V4_ALLOWED.some((c) => inV4(ip, c))) err(where, `address ${ip} is outside the permitted ranges`)
  }
  for (const [candidate] of value.matchAll(/(?<![\w:.])[0-9a-f:]*:[0-9a-f:]*:[0-9a-f:]*(?![\w:])/gi)) {
    if (v6Prefix(candidate) && !v6ok(candidate)) err(where, `address ${candidate} is outside the permitted ranges`)
  }
}

// --- run ---
const files = (dir) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.json')).sort() : [])
const knownPaths = new Set(files('paths').map((f) => f.slice(0, -5)))
const counts = {}
for (const [dir, check] of [['paths', checkPath], ['labs', checkLab]]) {
  if (only && only !== dir) continue
  const slugs = new Map()
  const orders = new Map()
  counts[dir] = 0
  for (const file of files(dir)) {
    const err = reporter(`${dir}/${file}`)
    let doc
    try {
      doc = JSON.parse(readFileSync(join(ROOT, dir, file), 'utf8'))
    } catch (e) {
      err('file', `invalid JSON: ${e.message}`)
      continue
    }
    counts[dir]++
    if (!isObj(doc)) {
      err('file', 'must hold a JSON object')
      continue
    }
    slug(err, 'slug', doc.slug)
    if (doc.slug !== file.slice(0, -5)) err('slug', `"${doc.slug}" does not match the file name`)
    if (slugs.has(doc.slug)) err('slug', `also used by ${slugs.get(doc.slug)}`)
    if (orders.has(doc.order)) err('order', `${doc.order} is also used by ${orders.get(doc.order)}`)
    slugs.set(doc.slug, file)
    orders.set(doc.order, file)
    check(err, doc, knownPaths)
    checkAddresses(err, doc)
  }
  if (only === dir && counts[dir] === 0) errors.push(`${dir}/: no JSON files found`)
}
if (!only && counts.paths + counts.labs === 0) errors.push('no content files found')

for (const e of errors) console.error(e)
console.log(`${counts.paths ?? 0} paths, ${counts.labs ?? 0} labs, ${errors.length} error(s)`)
process.exit(errors.length ? 1 : 0)
