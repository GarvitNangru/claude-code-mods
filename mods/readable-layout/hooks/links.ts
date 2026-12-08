export type Places = { paths: boolean; cwd?: string; home?: string }

export type Piece = string | { href: string; text: string }

const URL_START = /^https?:\/\/\S/i
const OPENERS = /^[(["'<]+/
const CLOSERS = '.,;:!?"\'>)]'
const LINE_SUFFIX = /(?::\d+){1,2}$/
const SEGMENT = /^[\w.@+~-]+$/
const EXTENSION = /\.[A-Za-z][A-Za-z0-9]{0,9}$/
const DOMAIN = /^[^.]+\.[A-Za-z]{2,}$/
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|~[\\/]|\/)/
const IN_CODE = /"([^"]+)"|'([^']+)'|(?<![^\s=])([^\s"'=]+)/g

export function linkPieces(text: string, places: Places): Piece[] {
  const out: Piece[] = []
  let last = 0
  for (const m of text.matchAll(/\S+/g)) {
    const token = m[0]
    const lead = OPENERS.exec(token)?.[0].length ?? 0
    const core = trimClosers(token.slice(lead))
    if (!core) continue
    const href = URL_START.test(core) ? core : pathHref(core, places, false)
    if (!href) continue
    const at = (m.index ?? 0) + lead
    if (at > last) out.push(text.slice(last, at))
    out.push({ href, text: core })
    last = at + core.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function hasPath(text: string, places: Places): boolean {
  return places.paths && linkPieces(text, places).some(p => typeof p !== 'string' && !URL_START.test(p.text))
}

export function codePieces(code: string, places: Places): Piece[] {
  const whole = pathHref(code, places)
  if (whole) return [{ href: whole, text: code }]
  if (!places.paths) return [code]
  const out: Piece[] = []
  let last = 0
  for (const m of code.matchAll(IN_CODE)) {
    const quoted = m[1] ?? m[2]
    const raw = quoted ?? trimClosers(m[3] ?? '')
    if (!ABSOLUTE.test(raw)) continue
    const href = pathHref(raw, places, quoted !== undefined)
    if (!href) continue
    const at = (m.index ?? 0) + (quoted === undefined ? 0 : 1)
    if (at > last) out.push(code.slice(last, at))
    out.push({ href, text: raw })
    last = at + raw.length
  }
  if (last < code.length) out.push(code.slice(last))
  return out
}

export function pathHref(raw: string, places: Places, allowSpaces = true): string | undefined {
  if (!places.paths || !/[\\/]/.test(raw)) return
  const path = raw.trim().replace(LINE_SUFFIX, '')
  if (/[*?<>|"`]/.test(path) || path.includes('://')) return
  if (/\s/.test(path) && !(allowSpaces && /^[A-Za-z]:[\\/]/.test(path))) return

  if (/^[A-Za-z]:[\\/]/.test(path)) return fileUrl(normalize(path))
  if (/^~[\\/]/.test(path)) return places.home ? fileUrl(normalize(`${places.home}/${path.slice(2)}`)) : undefined
  if (path.startsWith('/')) return path.split('/').filter(Boolean).length >= 2 ? fileUrl(normalize(path)) : undefined
  if (path.startsWith('\\')) return

  const parts = path.split(/[\\/]/)
  const named = parts.filter(p => p && p !== '.' && p !== '..')
  if (!places.cwd || named.length < 2 || !parts.every(p => p === '' || SEGMENT.test(p))) return
  if (!EXTENSION.test(path) || DOMAIN.test(named[0] ?? '')) return
  return fileUrl(normalize(`${places.cwd}/${path}`))
}

function trimClosers(token: string): string {
  let end = token.length
  while (end > 0) {
    const c = token.charAt(end - 1)
    if (!CLOSERS.includes(c)) break
    if (c === ')') {
      const body = token.slice(0, end)
      if (body.split('(').length >= body.split(')').length) break
    }
    end--
  }
  return token.slice(0, end)
}

function normalize(path: string): string {
  const out: string[] = []
  path
    .replace(/\\/g, '/')
    .split('/')
    .forEach((s, i) => {
      if (s === '.' || (s === '' && i > 0)) return
      if (s === '..') {
        if (out.length > 1) out.pop()
        return
      }
      out.push(s)
    })
  return out.join('/')
}

function fileUrl(path: string): string {
  const drive = /^[A-Za-z]:/.test(path)
  const encoded = path
    .split('/')
    .map((s, i) => (i === 0 && drive ? s : encodeURIComponent(s)))
    .join('/')
  return drive ? `file:///${encoded}` : `file://${encoded}`
}
