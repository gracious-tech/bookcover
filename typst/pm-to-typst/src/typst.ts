
// Typst renderer — maps the Tiptap StarterKit node/mark vocabulary onto Typst markup

import type {PmNode, PmDoc, Renderer, RenderContext} from './types.js'
import {escape_typst, escape_typst_str} from 'typst-utils'
import {render, extend_renderer} from './render.js'

// Collect the raw (unescaped) text of a node and its descendants
function collect_text(node:PmNode):string {
    if (node.type === 'text')
        return node.text ?? ''
    return (node.content ?? []).map(collect_text).join('')
}

// Emit an embedded code expression into markup. The trailing `;` ends the expression
// explicitly (Typst consumes it without printing), so text that follows — `(`, `[` or
// `.ident` — can't be read as call arguments or a field access continuing it
function embed(code:string):string {
    return `#${code};`
}

// Tiptap textAlign values that map onto a Typst #align call (left is the default and justify is
// a paragraph setting rather than an alignment, so neither is included)
const TYPST_ALIGNS = new Set(['center', 'right'])

// Wrap block content in a Typst alignment call when a supported alignment is set
function align_typst(content:string, node:PmNode):string {
    const align = node.attrs?.textAlign as string|undefined
    if (!align || !TYPST_ALIGNS.has(align))
        return content
    return embed(`align(${align})[${content}]`)
}

// Render a list node: one item per line, with wrapped/nested lines indented under the marker
function render_list(node:PmNode, ctx:RenderContext, marker:string):string {
    const items = (node.content ?? []).map(item => {
        // Each list item's block children are rendered and joined with a blank line
        const inner = (item.content ?? []).map(ctx.node).join('\n\n')
        // Indent continuation lines so they align under the marker
        return marker + inner.replace(/\n/g, '\n' + ' '.repeat(marker.length))
    })
    return items.join('\n')
}

/** The default ProseMirror -> Typst renderer (extend it via pm_to_typst's second argument) */
export const typst_renderer:Renderer = {

    // Inline code renders as Typst raw; everything else is escaped literal text
    text: node => {
        if ((node.marks ?? []).some(mark => mark.type === 'code'))
            return embed(`raw("${escape_typst_str(node.text ?? '')}")`)
        return escape_typst(node.text ?? '')
    },

    nodes: {

        // Root: block children separated by a blank line
        doc: (_node, ctx) => ctx.children('\n\n'),

        // Paragraph: its inline content, wrapped in an alignment call when set
        paragraph: (node, ctx) => align_typst(ctx.children(), node),

        // Heading: level 1 -> "=", level 2 -> "==", etc., with optional alignment
        heading: (node, ctx) => {
            const level = Number(node.attrs?.level ?? 1)
            return align_typst('='.repeat(level) + ' ' + ctx.children(), node)
        },

        // Bullet and ordered lists use Typst's "- " and "+ " markers
        bulletList: (node, ctx) => render_list(node, ctx, '- '),
        orderedList: (node, ctx) => render_list(node, ctx, '+ '),
        listItem: (_node, ctx) => ctx.children('\n\n'),

        // Blockquote wraps its blocks in a Typst quote block
        blockquote: (_node, ctx) => embed(`quote[${ctx.children('\n\n')}]`),

        // Thematic break
        horizontalRule: () => embed('line(length: 100%)'),

        // Inline hard line break. Not Typst's `\` shorthand, which needs whitespace after it: at
        // the end of the document that gets trimmed, leaving a `\` that escapes whatever the
        // caller puts next (e.g. a closing bracket). Its newline would also end a heading or list
        // item early
        hardBreak: () => embed('linebreak()'),

        // Fenced code block renders as a Typst raw block (content taken unescaped)
        codeBlock: node => embed(`raw(block: true, "${escape_typst_str(collect_text(node))}")`),
    },

    // Emphasis marks map onto Typst markup; 'code' is handled in text(), and 'link' is
    // intentionally omitted so links collapse to their plain (escaped) text content
    marks: {
        bold: (_mark, inner) => `*${inner}*`,
        italic: (_mark, inner) => `_${inner}_`,
        strike: (_mark, inner) => embed(`strike[${inner}]`),
        underline: (_mark, inner) => embed(`underline[${inner}]`),
        subscript: (_mark, inner) => embed(`sub[${inner}]`),
        superscript: (_mark, inner) => embed(`super[${inner}]`),
    },
}

/** Convert a ProseMirror document to Typst markup, optionally extending the base renderer */
export function pm_to_typst(doc:PmDoc, custom?:Partial<Renderer>):string {
    const out = render(doc, extend_renderer(typst_renderer, custom))
    // Collapse runs of blank lines and trim surrounding whitespace
    return out.replace(/\n{3,}/g, '\n\n').trim()
}
