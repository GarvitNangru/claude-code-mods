import type { Register, RenderElement } from 'claude-code'
import type { Places } from './links'
import { drawMarkdown, type Draw, type Emphasis } from './markdown'

const SHORT_NOTE_CHARS = 160

const isShortNote = (text: string): boolean =>
  !text.includes('\n') && text.length <= SHORT_NOTE_CHARS && !/^ {0,3}>/.test(text)

const ruleWidth = (columns: number | undefined): number => Math.max(24, (columns ?? 80) - 2)

const fmtDuration = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000))
  const m = Math.floor(s / 60)
  return m ? `${m}m ${s % 60}s` : `${s}s`
}

type Env = Record<'force' | 'wt' | 'program' | 'term' | 'vte', string | undefined>

// Where the terminal cannot draw a link, the engine prints its address beside the text instead.
const drawsLinks = (env: Env): boolean => {
  if (env.force !== undefined) return env.force !== '0' && env.force !== 'false'
  if (env.wt) return true
  if (/^(?:iTerm\.app|WezTerm|vscode|ghostty)$/.test(env.program ?? '')) return true
  if (/^(?:xterm-kitty|xterm-ghostty|wezterm|alacritty|foot)/.test(env.term ?? '')) return true
  return Number(env.vte ?? 0) >= 5000
}

export const register: Register = (on, options) => {
  const boxesAll = options.boxes === 'all'
  const emphasis: Emphasis = options.bold === 'highlight' || options.bold === 'off' ? options.bold : 'color'
  const places: Places = { paths: false }

  on('session.start', async ($, e, next) => {
    const [force, wt, program, term, vte, home, profile] = await Promise.all([
      $.env.get('FORCE_HYPERLINK'),
      $.env.get('WT_SESSION'),
      $.env.get('TERM_PROGRAM'),
      $.env.get('TERM'),
      $.env.get('VTE_VERSION'),
      $.env.get('HOME'),
      $.env.get('USERPROFILE'),
    ])
    places.cwd = e.cwd
    places.home = home || profile
    places.paths = drawsLinks({ force, wt, program, term, vte })
    return next(e)
  })

  on('ui.render', { component: 'UserMessage' }, ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.origin.kind !== 'composer' || !e.props.text.trim()) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const body = (
      <Box paddingLeft={2}>
        <Text>{e.props.text.trim()}</Text>
      </Box>
    )
    return framed(Box, Text, 'You', 'suggestion', e.viewport?.columns, body)
  })

  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    const text = e.props.text.trim()
    if (e.surface !== 'terminal' || e.props.isSummary || !text) return next(e)
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const draw: Draw = {
      ui,
      emphasis,
      places,
      width: ruleWidth(e.viewport?.columns),
      copy: e.viewport?.isFullscreen
        ? (copied, press) => {
            void $.ui.copy({ text: copied, surface: press.surface }).then(r => $.ui.toast(r.isCopied ? 'Copied' : "Couldn't copy"))
          }
        : undefined,
    }

    if (!boxesAll && isShortNote(text)) {
      return (
        <Box flexDirection="row" marginTop={1} paddingLeft={2}>
          <Text color="subtle">{'· '}</Text>
          {drawMarkdown({ ...draw, dim: true }, text)}
        </Box>
      )
    }
    return framed(Box, Text, 'Claude', 'claude', e.viewport?.columns, drawMarkdown(draw, text, 2))
  })

  on('ui.render', { component: 'TurnDuration' }, ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const label = ` ✻ ${e.props.word} for ${fmtDuration(e.props.durationMs)} `
    const width = ruleWidth(e.viewport?.columns)
    return (
      <Box marginTop={1}>
        <Text color="subtle" wrap="truncate-end">
          {`──${label}${'─'.repeat(Math.max(0, width - label.length - 2))}`}
        </Text>
      </Box>
    )
  })
}

type Element = (props: Record<string, unknown>, ...children: unknown[]) => RenderElement

// Rules above and below, never beside: side borders end up in text copied from the terminal.
function framed(
  Box: Element,
  Text: Element,
  title: string,
  color: string,
  columns: number | undefined,
  body: RenderElement,
): RenderElement {
  const width = ruleWidth(columns)
  const label = ` ${title} `
  return (
    <Box flexDirection="column" marginTop={1}>
      <Text color={color} wrap="truncate-end">
        {'──'}
        <Text bold>{label}</Text>
        {'─'.repeat(Math.max(0, width - label.length - 2))}
      </Text>
      {body}
      <Text color={color} wrap="truncate-end">
        {'─'.repeat(width)}
      </Text>
    </Box>
  )
}
