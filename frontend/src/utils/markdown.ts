// Minimal, dependency-free Markdown parser for Finance Notes.
// Produces a small AST that `MarkdownView` renders as React elements, so no raw
// HTML from note content ever reaches the DOM.

export type Inline =
    | { type: 'text'; text: string }
    | { type: 'strong'; children: Inline[] }
    | { type: 'em'; children: Inline[] }
    | { type: 'del'; children: Inline[] }
    | { type: 'code'; text: string }
    | { type: 'link'; href: string; children: Inline[] }
    | { type: 'br' };

export interface ListItem {
    checked: boolean | null;
    children: Inline[];
    sublist: ListBlock | null;
}

export interface ListBlock {
    type: 'list';
    ordered: boolean;
    start: number;
    items: ListItem[];
}

export type Block =
    | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: Inline[] }
    | { type: 'paragraph'; children: Inline[] }
    | { type: 'code'; text: string }
    | { type: 'quote'; children: Block[] }
    | { type: 'hr' }
    | { type: 'table'; header: Inline[][]; rows: Inline[][][] }
    | ListBlock;

const SAFE_URL = /^(https?:|mailto:)/i;

export const isSafeHref = (href: string) => SAFE_URL.test(href.trim());

const INLINE_PATTERNS: { re: RegExp; build: (m: RegExpExecArray) => Inline }[] = [
    { re: /`([^`]+)`/, build: m => ({ type: 'code', text: m[1] }) },
    { re: /\[([^\]]+)\]\(([^)\s]+)\)/, build: m => ({ type: 'link', href: m[2], children: parseInline(m[1]) }) },
    { re: /<(https?:\/\/[^>\s]+)>/, build: m => ({ type: 'link', href: m[1], children: [{ type: 'text', text: m[1] }] }) },
    { re: /\*\*(.+?)\*\*|__(.+?)__/, build: m => ({ type: 'strong', children: parseInline(m[1] ?? m[2]) }) },
    { re: /~~(.+?)~~/, build: m => ({ type: 'del', children: parseInline(m[1]) }) },
    { re: /\*([^*\s][^*]*?)\*|(?<![\w])_([^_\s][^_]*?)_(?![\w])/, build: m => ({ type: 'em', children: parseInline(m[1] ?? m[2]) }) },
];

export const parseInline = (source: string): Inline[] => {
    const out: Inline[] = [];
    let rest = source;
    while (rest.length > 0) {
        let best: { index: number; length: number; node: Inline } | null = null;
        for (const { re, build } of INLINE_PATTERNS) {
            const m = re.exec(rest);
            if (m && (best === null || m.index < best.index)) {
                best = { index: m.index, length: m[0].length, node: build(m) };
            }
        }
        if (!best) {
            out.push({ type: 'text', text: rest });
            break;
        }
        if (best.index > 0) out.push({ type: 'text', text: rest.slice(0, best.index) });
        out.push(best.node);
        rest = rest.slice(best.index + best.length);
    }
    return out;
};

const parseLines = (lines: string[]): Inline[] => {
    const out: Inline[] = [];
    lines.forEach((line, i) => {
        if (i > 0) out.push({ type: 'br' });
        out.push(...parseInline(line.trim()));
    });
    return out;
};

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*(```|~~~)/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

const indentOf = (line: string) => line.replace(/\t/g, '    ').match(/^ */)![0].length;

const splitRow = (line: string) =>
    line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => parseInline(cell.trim()));

const parseList = (lines: string[], start: number): [ListBlock, number] => {
    const first = LIST_ITEM.exec(lines[start])!;
    const baseIndent = indentOf(first[1]);
    const ordered = /\d/.test(first[2]);
    const list: ListBlock = { type: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items: [] };
    let i = start;
    while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (!m) {
            // Lazy continuation of the previous item's text.
            const last = list.items[list.items.length - 1];
            if (last && lines[i].trim() && indentOf(lines[i]) > baseIndent) {
                last.children.push({ type: 'br' }, ...parseInline(lines[i].trim()));
                i++;
                continue;
            }
            break;
        }
        const indent = indentOf(m[1]);
        if (indent < baseIndent) break;
        if (indent > baseIndent) {
            const last = list.items[list.items.length - 1];
            if (!last) break;
            const [sub, next] = parseList(lines, i);
            last.sublist = sub;
            i = next;
            continue;
        }
        if (/\d/.test(m[2]) !== ordered) break;
        let text = m[3];
        let checked: boolean | null = null;
        const task = /^\[([ xX])\]\s+(.*)$/.exec(text);
        if (task) {
            checked = task[1] !== ' ';
            text = task[2];
        }
        list.items.push({ checked, children: parseInline(text), sublist: null });
        i++;
    }
    return [list, i];
};

export const parseMarkdown = (source: string): Block[] => {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const blocks: Block[] = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
            i++;
            continue;
        }
        const fence = FENCE.exec(line);
        if (fence) {
            const body: string[] = [];
            i++;
            while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
            i++;
            blocks.push({ type: 'code', text: body.join('\n') });
            continue;
        }
        const heading = HEADING.exec(line);
        if (heading) {
            blocks.push({
                type: 'heading',
                level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
                children: parseInline(heading[2]),
            });
            i++;
            continue;
        }
        if (HR.test(line)) {
            blocks.push({ type: 'hr' });
            i++;
            continue;
        }
        if (/^\s*>/.test(line)) {
            const body: string[] = [];
            while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
            blocks.push({ type: 'quote', children: parseMarkdown(body.join('\n')) });
            continue;
        }
        if (LIST_ITEM.test(line)) {
            const [list, next] = parseList(lines, i);
            blocks.push(list);
            i = next;
            continue;
        }
        if (line.includes('|') && i + 1 < lines.length && TABLE_DIVIDER.test(lines[i + 1])) {
            const header = splitRow(line);
            const rows: Inline[][][] = [];
            i += 2;
            while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
            blocks.push({ type: 'table', header, rows });
            continue;
        }
        const para: string[] = [];
        while (
            i < lines.length &&
            lines[i].trim() &&
            !HEADING.test(lines[i]) &&
            !FENCE.test(lines[i]) &&
            !HR.test(lines[i]) &&
            !/^\s*>/.test(lines[i]) &&
            !LIST_ITEM.test(lines[i])
        ) {
            para.push(lines[i++]);
        }
        blocks.push({ type: 'paragraph', children: parseLines(para) });
    }
    return blocks;
};

/** Plain-text preview of the first non-empty line, with Markdown markers stripped. */
export const markdownPreview = (source: string): string => {
    const line = source.split('\n').map(l => l.trim()).find(l => l && !FENCE.test(l) && !HR.test(l)) ?? '';
    return line
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s?/, '')
        .replace(/^([-*+])\s+(\[[ xX]\]\s+)?/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/(^|\W)[*_](\S.*?)[*_](?=\W|$)/g, '$1$2');
};
