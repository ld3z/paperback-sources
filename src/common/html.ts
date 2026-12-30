import { decodeEntities } from './http.js'

export type HtmlNode = HtmlElement | string

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

/** Tags implicitly closed when a sibling of one of these tags starts. */
const IMPLIED_CLOSERS: Record<string, Set<string>> = {
  li: new Set(['li']),
  p: new Set(['p']),
  option: new Set(['option']),
  td: new Set(['td', 'th']),
  th: new Set(['td', 'th']),
  tr: new Set(['td', 'th', 'tr']),
  tbody: new Set(['td', 'th', 'tr', 'tbody', 'thead', 'tfoot']),
  thead: new Set(['td', 'th', 'tr', 'tbody', 'thead', 'tfoot']),
  tfoot: new Set(['td', 'th', 'tr', 'tbody', 'thead', 'tfoot']),
}

type SelectorPart =
  | { kind: 'tag'; value: string }
  | { kind: 'id'; value: string }
  | { kind: 'class'; value: string }
  | { kind: 'attr'; name: string; value?: string }
  | { kind: 'pseudo'; name: string; argument?: string }

type Compound = SelectorPart[]
type SelectorStep = { combinator: ' ' | '>'; compound: Compound }

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = re.exec(raw)) !== null) {
    const name = match[1]?.toLowerCase()
    if (!name) continue
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[name] = decodeEntities(value)
  }
  return attrs
}

/** Splits a selector list on top-level commas. */
function splitSelectorList(selector: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: string | undefined
  let start = 0
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]!
    if (quote) {
      if (ch === quote) quote = undefined
      continue
    }
    if (ch === '"' || ch === "'") quote = ch
    else if (ch === '[' || ch === '(') depth++
    else if (ch === ']' || ch === ')') depth--
    else if (ch === ',' && depth === 0) {
      parts.push(selector.slice(start, i).trim())
      start = i + 1
    }
  }
  parts.push(selector.slice(start).trim())
  return parts.filter(Boolean)
}

/** Parses a compound selector such as `td:nth-child(1)` or `a:not([rel='nofollow'])`. */
function parseCompound(input: string): Compound {
  const parts: SelectorPart[] = []
  let i = 0
  while (i < input.length) {
    const rest = input.slice(i)
    const attrMatch = rest.match(/^\[([^\]]+)\]/)
    if (attrMatch) {
      const body = attrMatch[1]!.trim()
      const eq = body.match(/^([^\s=~|^$*]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s\]]+)))?$/)
      if (eq) {
        parts.push({
          kind: 'attr',
          name: eq[1]!.toLowerCase(),
          value: eq[2] ?? eq[3] ?? eq[4],
        })
      }
      i += attrMatch[0].length
      continue
    }

    const pseudoMatch = rest.match(/^:([\w-]+)(?:\(([^()]*|[^)]*(?:\([^)]*\)[^)]*)*)\))?/)
    if (pseudoMatch) {
      parts.push({
        kind: 'pseudo',
        name: pseudoMatch[1]!.toLowerCase(),
        argument: pseudoMatch[2]?.trim(),
      })
      i += pseudoMatch[0].length
      continue
    }

    const tokenMatch = rest.match(/^([#.]?[\w-]+)/)
    if (!tokenMatch) {
      i++
      continue
    }
    const token = tokenMatch[1]!
    if (token.startsWith('#')) parts.push({ kind: 'id', value: token.slice(1) })
    else if (token.startsWith('.'))
      parts.push({ kind: 'class', value: token.slice(1) })
    else parts.push({ kind: 'tag', value: token.toLowerCase() })
    i += token.length
  }
  return parts
}

function parseSteps(selector: string): SelectorStep[] {
  const steps: SelectorStep[] = []
  let i = 0
  let combinator: ' ' | '>' = ' '
  while (i < selector.length) {
    while (i < selector.length && /\s/.test(selector[i]!)) i++
    if (i >= selector.length) break
    if (selector[i] === '>') {
      combinator = '>'
      i++
      continue
    }
    let depth = 0
    let quote: string | undefined
    let end = i
    while (end < selector.length) {
      const ch = selector[end]!
      if (quote) {
        if (ch === quote) quote = undefined
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '[' || ch === '(') depth++
      else if (ch === ']' || ch === ')') depth--
      else if (depth === 0 && (/\s/.test(ch) || ch === '>')) break
      end++
    }
    const compound = parseCompound(selector.slice(i, end))
    if (compound.length > 0) steps.push({ combinator, compound })
    combinator = ' '
    i = end
  }
  return steps
}

function elementSiblings(el: HtmlElement): HtmlElement[] {
  return (el.parent?.children ?? []).filter(
    (node): node is HtmlElement => typeof node !== 'string'
  )
}

function matchesCompound(el: HtmlElement, compound: Compound): boolean {
  for (const part of compound) {
    switch (part.kind) {
      case 'tag': {
        if (el.tag !== part.value) return false
        break
      }
      case 'id': {
        if (el.attrs['id'] !== part.value) return false
        break
      }
      case 'class': {
        const classes = el.attrs['class']?.split(/\s+/)
        if (!classes?.includes(part.value)) return false
        break
      }
      case 'attr': {
        const value = el.attrs[part.name]
        if (value === undefined) return false
        if (part.value !== undefined && value !== part.value) return false
        break
      }
      case 'pseudo': {
        if (!matchesPseudo(el, part.name, part.argument)) return false
        break
      }
    }
  }
  return true
}

function matchesPseudo(
  el: HtmlElement,
  name: string,
  argument?: string
): boolean {
  const siblings = elementSiblings(el)
  const index = siblings.indexOf(el)
  switch (name) {
    case 'first-child':
      return index === 0
    case 'last-child':
      return index === siblings.length - 1
    case 'nth-child': {
      const n = argument ? Number.parseInt(argument, 10) : NaN
      return Number.isFinite(n) && index === n - 1
    }
    case 'not': {
      if (!argument) return true
      return !parseSteps(argument).some((step) =>
        matchesSteps(el, [step], 0)
      )
    }
    default:
      return false
  }
}

function matchesSteps(
  el: HtmlElement,
  steps: SelectorStep[],
  index: number
): boolean {
  const step = steps[index]
  if (!step) return false
  if (!matchesCompound(el, step.compound)) return false
  if (index === 0) return true

  if (step.combinator === '>') {
    const parent = el.parent
    return parent ? matchesSteps(parent, steps, index - 1) : false
  }

  let ancestor = el.parent
  while (ancestor) {
    if (matchesSteps(ancestor, steps, index - 1)) return true
    ancestor = ancestor.parent
  }
  return false
}

export class HtmlElement {
  readonly tag: string
  readonly attrs: Record<string, string>
  readonly children: HtmlNode[] = []
  parent?: HtmlElement

  constructor(tag: string, attrs: Record<string, string> = {}) {
    this.tag = tag
    this.attrs = attrs
  }

  get textContent(): string {
    let text = ''
    for (const child of this.children) {
      text += typeof child === 'string' ? child : child.textContent
    }
    return decodeEntities(text)
  }

  getAttribute(name: string): string | undefined {
    return this.attrs[name.toLowerCase()]
  }

  hasAttribute(name: string): boolean {
    return this.attrs[name.toLowerCase()] !== undefined
  }

  matches(selector: string): boolean {
    return splitSelectorList(selector).some((part) => {
      const steps = parseSteps(part)
      return steps.length > 0 && matchesSteps(this, steps, steps.length - 1)
    })
  }

  /** Elements matching `selector` within this element's subtree (excluding self). */
  querySelectorAll(selector: string): HtmlElement[] {
    const results: HtmlElement[] = []
    const visit = (node: HtmlElement): void => {
      for (const child of node.children) {
        if (typeof child === 'string') continue
        if (child.matches(selector)) results.push(child)
        visit(child)
      }
    }
    visit(this)
    return results
  }

  /** First element matching `selector` in document order. */
  querySelector(selector: string): HtmlElement | undefined {
    return this.querySelectorAll(selector)[0]
  }

  /** Matches `selector` against this element or any descendant. */
  find(selector: string): HtmlElement[] {
    return this.matches(selector)
      ? [this, ...this.querySelectorAll(selector)]
      : this.querySelectorAll(selector)
  }
}

/** Minimal, dependency-free HTML parser for the small subset of HTML used by sources. */
export function parseHtml(html: string): HtmlElement {
  const root = new HtmlElement('#root')
  const stack: HtmlElement[] = [root]
  let i = 0

  const appendText = (text: string): void => {
    if (!text) return
    stack[stack.length - 1]!.children.push(text)
  }

  while (i < html.length) {
    const lt = html.indexOf('<', i)
    if (lt === -1) {
      appendText(html.slice(i))
      break
    }
    if (lt > i) appendText(html.slice(i, lt))

    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      i = end === -1 ? html.length : end + 3
      continue
    }
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const end = html.indexOf('>', lt + 2)
      i = end === -1 ? html.length : end + 1
      continue
    }

    const isClose = html.startsWith('</', lt)
    let j = lt + (isClose ? 2 : 1)
    let quote: string | undefined
    while (j < html.length) {
      const ch = html[j]!
      if (quote) {
        if (ch === quote) quote = undefined
      } else if (ch === '"' || ch === "'") quote = ch
      else if (ch === '>') break
      j++
    }
    const raw = html.slice(lt, j)
    i = j < html.length ? j + 1 : html.length

    if (isClose) {
      const tag = raw.slice(2).trim().split(/[\s/]/)[0]?.toLowerCase()
      if (tag) {
        for (let k = stack.length - 1; k > 0; k--) {
          if (stack[k]!.tag === tag) {
            stack.length = k
            break
          }
        }
      }
      continue
    }

    const open = raw.match(/^<([a-zA-Z][\w:-]*)/)
    if (!open) continue
    const tag = open[1]!.toLowerCase()
    const selfClose = /\/\s*$/.test(raw)
    const attrsRaw = raw.slice(
      open[0].length,
      selfClose ? -1 : undefined
    )
    const el = new HtmlElement(tag, parseAttributes(attrsRaw))
    const parent = stack[stack.length - 1]!
    parent.children.push(el)
    el.parent = parent

    const closers = IMPLIED_CLOSERS[tag]
    if (closers) {
      while (stack.length > 1 && closers.has(stack[stack.length - 1]!.tag)) {
        stack.pop()
      }
    }
    if (!selfClose && !VOID_TAGS.has(tag)) stack.push(el)
  }

  return root
}

/** Convenience helper for parsing a document and querying it. */
export function selectElements(html: string, selector: string): HtmlElement[] {
  return parseHtml(html).querySelectorAll(selector)
}

export function selectElement(
  html: string,
  selector: string
): HtmlElement | undefined {
  return parseHtml(html).querySelector(selector)
}
