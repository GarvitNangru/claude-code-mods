import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, PromptOrigin } from 'claude-code'

const ANSWER = 'Both are done.\n\n- **Agent Monitor** is pushed\n- **Ember** is applied'
const PLAIN_ANSWER = 'Both are done.\n\n- Agent Monitor is pushed\n- Ember is applied'
const NOTE = 'Checking the config first:'
const ACCENT = { bold: true, color: 'cyan_FOR_SUBAGENTS_ONLY' }
const PLUGIN = 'readable-layout'

function engineBeneath(on: On): void {
  on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine: {e.props.text}</Text>
  })
  on('ui.render', { component: 'UserMessage' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine: {e.props.text}</Text>
  })
  on('ui.render', { component: 'TurnDuration' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine: {e.props.word}</Text>
  })
}

const mountReply = ($: Engine, surface: 'terminal' | 'desktop', text: string, isSummary?: true) =>
  $.ui.mount({
    plugin: PLUGIN,
    surface,
    component: 'AssistantMessage',
    props: { text, isFirstOfReply: true, ...(isSummary ? { isSummary } : {}) },
  })

const mountPrompt = ($: Engine, surface: 'terminal' | 'desktop', text: string, origin: PromptOrigin = { kind: 'composer' }) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'UserMessage', props: { text, origin, isExpanded: true } })

const fromEngine = { type: 'Text', text: 'engine:' } as const

const expectFramed = async (ui: Pick<Awaited<ReturnType<typeof mountPrompt>>, 'findAll'>, title: string, color: string) => {
  expect((await ui.findAll({ type: 'Box' })).some(b => b.props.borderStyle)).toBe(false)
  const rules = (await ui.findAll({ type: 'Text' })).filter(t => t.props.color === color && t.text.startsWith('──'))
  expect(rules.map(r => r.text.replace(/─+$/, ''))).toEqual([`── ${title} `, ''])
  expect((await ui.findAll({ type: 'Text', text: title })).find(t => t.props.bold)?.text).toBe(` ${title} `)
}

describe('your messages', () => {
  test('sit between rules labeled You, with nothing beside the text', async ($, on) => {
    engineBeneath(on)
    const ui = await mountPrompt($, 'terminal', '  fix the login bug  ')
    await expectFramed(ui, 'You', 'suggestion')
    expect((await ui.find({ type: 'Text', text: 'login' }))?.text).toBe('fix the login bug')
    expect(await ui.find(fromEngine)).toBeUndefined()
  })

  test('leave notifications, other senders and other surfaces to the engine', async ($, on) => {
    engineBeneath(on)
    const mounts = [
      await mountPrompt($, 'terminal', 'Build finished', { kind: 'task-notification' }),
      await mountPrompt($, 'desktop', 'fix the login bug'),
    ]
    for (const ui of mounts) expect(await ui.find(fromEngine)).toBeDefined()
  })
})

describe("Claude's text", () => {
  test('an answer sits between rules labeled Claude, rendered as markdown', async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', PLAIN_ANSWER)
    await expectFramed(ui, 'Claude', 'claude')
    expect((await ui.find({ type: 'Markdown' }))?.text).toBe(PLAIN_ANSWER)
  })

  test('a one-line note is a quiet, indented line with space above it', async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', NOTE)
    expect((await ui.find({ type: 'Box' }))?.props).toMatchObject({ marginTop: 1, paddingLeft: 2 })
    expect((await ui.find({ type: 'Markdown' }))?.props).toMatchObject({ dimColor: true, text: NOTE })
    expect((await ui.findAll({ type: 'Box' })).some(b => b.props.borderStyle)).toBe(false)
  })

  test('summaries and other surfaces are left to the engine', async ($, on) => {
    engineBeneath(on)
    for (const ui of [await mountReply($, 'terminal', ANSWER, true), await mountReply($, 'desktop', ANSWER)]) {
      expect(await ui.find(fromEngine)).toBeDefined()
    }
  })

  test('with boxes set to all, notes are boxed too', { options: { boxes: 'all' } }, async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', NOTE)
    await expectFramed(ui, 'Claude', 'claude')
  })
})

const strongTexts = async (ui: Awaited<ReturnType<typeof mountReply>>, style: Record<string, unknown> = ACCENT) =>
  (await ui.findAll({ type: 'Text' }))
    .filter(t => Object.entries(style).every(([k, v]) => t.props[k] === v))
    .map(t => t.text)

describe('bold text', () => {
  test('is drawn in the accent color, and parts without bold stay with the engine', async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', ANSWER)
    expect(await strongTexts(ui)).toEqual(['Agent Monitor', 'Ember'])
    expect((await ui.findAll({ type: 'Markdown' })).map(m => m.text)).toEqual(['Both are done.'])
    expect((await ui.findAll({ type: 'Text', text: /^-$/ })).length).toBe(2)
    expect(await ui.find({ type: 'Text', text: 'is pushed' })).toBeDefined()
  })

  test('keeps list numbers, inline code, italics and links', async ($, on) => {
    engineBeneath(on)
    const text = '3. **Run** `npm test` *first*\n4. See [the docs](https://example.com/docs)'
    const ui = await mountReply($, 'terminal', text)
    expect(await strongTexts(ui)).toEqual(['Run'])
    expect((await ui.findAll({ type: 'Text', text: /^\d\.$/ })).map(t => t.text)).toEqual(['3.', '4.'])
    expect((await ui.find({ type: 'Text', text: /^npm test$/ }))?.props).toMatchObject({ color: 'permission' })
    expect((await ui.find({ type: 'Text', text: /^first$/ }))?.props).toMatchObject({ italic: true })
    expect((await ui.find({ type: 'Link' }))?.props).toMatchObject({ href: 'https://example.com/docs' })
    expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  })

  test('nested lists keep their markers and indents', async ($, on) => {
    engineBeneath(on)
    const text = '1. **Install** it:\n   1. download\n   2. unzip\n\n   Then restart.\n2. Done'
    const ui = await mountReply($, 'terminal', text)
    expect((await ui.findAll({ type: 'Text', text: /^[\da-z]\.$/ })).map(t => t.text)).toEqual(['1.', 'a.', 'b.', '2.'])
    const rows = (await ui.findAll({ type: 'Box' })).filter(b => b.props.flexDirection === 'row' && b.props.paddingLeft !== undefined)
    expect(rows.map(b => b.props.paddingLeft)).toEqual([0, 3, 3, 0])
    expect((await ui.findAll({ type: 'Box' })).find(b => b.props.paddingLeft === 3 && b.props.marginTop === 1)).toBeDefined()
  })

  test('does not mistake snake_case, arithmetic or code for emphasis', async ($, on) => {
    engineBeneath(on)
    const text = '**Note:** set my_config_value to 2 * 3 * 4 and keep `**raw**` as is'
    const ui = await mountReply($, 'terminal', text)
    expect(await strongTexts(ui)).toEqual(['Note:'])
    expect((await ui.findAll({ type: 'Text' })).some(t => t.props.italic)).toBe(false)
    expect((await ui.find({ type: 'Text', text: /^\*\*raw\*\*$/ }))?.props).toMatchObject({ color: 'permission' })
    expect(await ui.find({ type: 'Text', text: 'my_config_value to 2 * 3 * 4' })).toBeDefined()
  })

  test('code blocks and tables are left to the engine, bold or not', async ($, on) => {
    engineBeneath(on)
    const fence = '```js\nconst a = "**not bold**"\n```'
    const table = '| Mod | State |\n| --- | --- |\n| **Ember** | on |'
    const ui = await mountReply($, 'terminal', `**Done.** Here it is:\n\n${fence}\n\n${table}`)
    expect(await strongTexts(ui)).toEqual(['Done.'])
    expect((await ui.findAll({ type: 'Markdown' })).map(m => m.text)).toEqual([`${fence}\n\n${table}`])
  })

  test('a one-line note keeps its dim look', async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', 'Now **reading** the theme.')
    expect(await strongTexts(ui)).toEqual(['reading'])
    expect((await ui.find({ type: 'Text', text: 'the theme' }))?.props).toMatchObject({ dimColor: true })
  })

  test('with bold set to highlight, bold text gets a background', { options: { bold: 'highlight' } }, async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', ANSWER)
    expect(await strongTexts(ui, { bold: true, backgroundColor: 'selectionBg' })).toEqual(['Agent Monitor', 'Ember'])
  })

  test('with bold set to off, the engine draws the whole answer', { options: { bold: 'off' } }, async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', ANSWER)
    expect((await ui.find({ type: 'Markdown' }))?.text).toBe(ANSWER)
    expect(await strongTexts(ui)).toEqual([])
  })
})

const QUOTED = "Here's the message:\n\n> Hey team,\n> the build is fixed.\n\nLet me know if it reads well."
const QUOTE_TEXT = 'Hey team,\nthe build is fixed.'

const mountWide = ($: Engine, text: string, isFullscreen: boolean) =>
  $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal' as 'terminal' | 'desktop',
    component: 'AssistantMessage',
    props: { text, isFirstOfReply: true },
    viewport: { columns: 60, rows: 30, isFullscreen },
  })

const indentOf = async (ui: Awaited<ReturnType<typeof mountReply>>, text: string): Promise<number> => {
  const drawn = await ui.drawn()
  let found = -1
  const walk = (node: unknown, indent: number): void => {
    if (!node || typeof node !== 'object' || found >= 0) return
    const el = node as { type?: string; props?: Record<string, unknown>; children?: unknown[] }
    const here = indent + (el.type === 'Box' && typeof el.props?.paddingLeft === 'number' ? el.props.paddingLeft : 0)
    if (el.type === 'Markdown' && el.props?.text === text) found = here
    for (const c of el.children ?? []) walk(c, here)
  }
  walk(drawn, 0)
  return found
}

describe('quoted text', () => {
  test('is drawn flush left between cornered lines, with nothing beside it', async ($, on) => {
    engineBeneath(on)
    const ui = await mountWide($, QUOTED, false)
    const markdown = (await ui.findAll({ type: 'Markdown' })).map(m => m.text)
    expect(markdown).toEqual(["Here's the message:", QUOTE_TEXT, 'Let me know if it reads well.'])
    expect(markdown.some(t => t.includes('>'))).toBe(false)
    expect(await indentOf(ui, QUOTE_TEXT)).toBe(0)
    expect(await indentOf(ui, "Here's the message:")).toBe(2)
    expect((await ui.findAll({ type: 'Box' })).some(b => b.props.backgroundColor)).toBe(false)
    expect((await ui.find({ type: 'Text', text: 'Quote' }))?.props).toMatchObject({ bold: true, color: 'text' })
    const top = (await ui.find({ type: 'Text', text: /⌉$/ }))?.text ?? ''
    const bottom = (await ui.find({ type: 'Text', text: /^⌊╌+⌋$/ }))?.text ?? ''
    expect(['⌈╌ ', 'Quote', top].join('').length).toBe(58)
    expect(bottom.length).toBe(58)
    expect(await ui.find({ type: 'Text', text: /▎/ })).toBeUndefined()
    expect(await ui.find({ type: 'Button' })).toBeUndefined()
  })

  test('bold inside a quote keeps its color', async ($, on) => {
    engineBeneath(on)
    const ui = await mountWide($, '> Ship **today**, please.', false)
    expect(await strongTexts(ui)).toEqual(['today'])
  })

  test('starts where it interrupts a line and ends at a list', async ($, on) => {
    engineBeneath(on)
    const ui = await mountWide($, 'Send this:\n> Running late\n> today\n- then this', false)
    expect((await ui.findAll({ type: 'Markdown' })).map(m => m.text)).toEqual(['Send this:', 'Running late\ntoday', '- then this'])
  })

  test('a one-line quote is boxed, not a note', async ($, on) => {
    engineBeneath(on)
    const ui = await mountWide($, '> Thanks, merged!', false)
    await expectFramed(ui, 'Claude', 'claude')
    expect((await ui.find({ type: 'Markdown' }))?.text).toBe('Thanks, merged!')
  })

  test('with bold set to off, quotes still lose the bar', { options: { bold: 'off' } }, async ($, on) => {
    engineBeneath(on)
    const ui = await mountWide($, QUOTED, false)
    expect((await ui.findAll({ type: 'Markdown' })).map(m => m.text)).toContain(QUOTE_TEXT)
  })

  test('quotes inside code blocks stay with the engine', async ($, on) => {
    engineBeneath(on)
    const text = 'Example:\n\n```md\n> not a quote\n```'
    const ui = await mountWide($, text, false)
    expect((await ui.find({ type: 'Markdown' }))?.text).toBe(text)
  })

  test('in fullscreen, a copy button puts the quote on the clipboard as written', async ($, on) => {
    engineBeneath(on)
    const copied: string[] = []
    on('ui.copy', (_, e) => {
      copied.push(e.text)
      return { value: { isCopied: true as const } }
    })
    const ui = await mountWide($, `${QUOTED}\n\n> Second one`, true)
    expect((await ui.findAll({ type: 'Button' })).map(b => b.props.label)).toEqual(['copy', 'copy'])
    const top = (await ui.findAll({ type: 'Text', text: /⌉$/ }))[0]?.text ?? ''
    expect(['⌈╌ ', 'Quote', ' · ', 'copy', top].join('').length).toBe(58)
    await ui.press({ key: 'copy:0' })
    await ui.press({ key: 'copy:1' })
    expect(copied).toEqual([QUOTE_TEXT, 'Second one'])
  })
})

const START = { cwd: 'D:\\Repos\\app', surface: 'terminal', isInteractive: true } as const

const hrefs = async (ui: Awaited<ReturnType<typeof mountReply>>) =>
  (await ui.findAll({ type: 'Link' })).map(l => l.props.href)

describe('links', () => {
  test('file paths open as file links in a terminal that draws links', async ($, on) => {
    engineBeneath(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    mock.env(on, { WT_SESSION: 'x', USERPROFILE: 'C:\\Users\\me' })
    await $.session.start(START)
    const text = [
      'Saved to `D:\\Repos\\app\\my notes.md` and hooks/register.tsx:42.',
      '',
      'Settings live in ~/.claude/settings.json, logs in (/var/log/app/run.log).',
    ].join('\n')
    const ui = await mountReply($, 'terminal', text)
    expect(await hrefs(ui)).toEqual([
      'file:///D:/Repos/app/my%20notes.md',
      'file:///D:/Repos/app/hooks/register.tsx',
      'file:///C:/Users/me/.claude/settings.json',
      'file:///var/log/app/run.log',
    ])
    expect((await ui.find({ type: 'Text', text: /my notes\.md$/ }))?.props).toMatchObject({ color: 'permission' })
    expect(await ui.find({ type: 'Text', text: /hooks\/register.tsx:42/ })).toBeDefined()
  })

  test('full paths inside a command in backticks are links, the rest of the command is not', async ($, on) => {
    engineBeneath(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    mock.env(on, { WT_SESSION: 'x', USERPROFILE: 'C:\\Users\\me' })
    await $.session.start(START)
    const text = [
      'Run `claude --plugin-dir D:\\Repos\\app\\mods\\x`.',
      '',
      'Then `cd ~/proj && type "C:\\Program Files\\a.txt" --config=/etc/app/c.json src/b.ts /model`.',
    ].join('\n')
    const ui = await mountReply($, 'terminal', text)
    expect(await hrefs(ui)).toEqual([
      'file:///D:/Repos/app/mods/x',
      'file:///C:/Users/me/proj',
      'file:///C:/Program%20Files/a.txt',
      'file:///etc/app/c.json',
    ])
    const links = await ui.findAll({ type: 'Link' })
    const shown = ['D:\\Repos\\app\\mods\\x', '~/proj', 'C:\\Program Files\\a.txt', '/etc/app/c.json']
    expect(links.map((l, i) => l.text.endsWith(shown[i] ?? '-'))).toEqual([true, true, true, true])
    expect((await ui.find({ type: 'Text', text: /^claude --plugin-dir/ }))?.props).toMatchObject({ color: 'permission' })
  })

  test('words with slashes, commands and web addresses are not file links', async ($, on) => {
    engineBeneath(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    mock.env(on, { WT_SESSION: 'x' })
    await $.session.start(START)
    const text = '**Note:** and/or 3.5/4 run /model, see github.com/a/b.md and `npm run a/b.ts --watch`'
    const ui = await mountReply($, 'terminal', text)
    expect(await hrefs(ui)).toEqual([])
  })

  test('plain web addresses stay links where the mod draws the paragraph', async ($, on) => {
    engineBeneath(on)
    const ui = await mountReply($, 'terminal', '**Docs:** https://example.com/a_(b). And [the guide](https://example.com/g)')
    expect(await hrefs(ui)).toEqual(['https://example.com/a_(b)', 'https://example.com/g'])
  })

  test('without a terminal that draws links, paths stay plain text', async ($, on) => {
    engineBeneath(on)
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    mock.env(on, { TERM_PROGRAM: 'Apple_Terminal' })
    await $.session.start(START)
    const text = 'Saved to D:\\Repos\\app\\notes.md'
    const ui = await mountReply($, 'terminal', text)
    expect(await hrefs(ui)).toEqual([])
    expect((await ui.find({ type: 'Markdown' }))?.text).toBe(text)
  })
})

describe('end of turn', () => {
  test('draws a rule across the width with the time taken', async ($, on) => {
    engineBeneath(on)
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'TurnDuration',
      props: { word: 'Baked', durationMs: 65_000 },
      viewport: { columns: 60, rows: 30 },
    })
    const rule = (await ui.find({ type: 'Text' }))?.text ?? ''
    expect(rule.startsWith('── ✻ Baked for 1m 5s ──')).toBe(true)
    expect(rule.length).toBe(58)
  })
})
