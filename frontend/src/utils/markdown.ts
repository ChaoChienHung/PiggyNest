// Minimal, dependency-free Markdown parser for Finance Notes.
// Produces a small AST that `MarkdownView` renders as React elements, so no raw
// HTML from note content ever reaches the DOM.

export type TableAlign = 'left' | 'center' | 'right' | null;

export type Inline =
    | { type: 'text'; text: string }
    | { type: 'strong'; children: Inline[] }
    | { type: 'em'; children: Inline[] }
    | { type: 'del'; children: Inline[] }
    | { type: 'code'; text: string }
    | { type: 'math'; tex: string; display?: boolean }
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
    | { type: 'math'; tex: string }
    | { type: 'quote'; children: Block[] }
    | { type: 'hr' }
    | { type: 'table'; header: Inline[][]; alignments: TableAlign[]; rows: Inline[][][] }
    | ListBlock;

const SAFE_URL = /^(https?:|mailto:)/i;

export const isSafeHref = (href: string) => SAFE_URL.test(href.trim());

const INVALID_MATH_CLOSE_PREV = /[\s([{\uFF08\u300C]/;

interface MathMatch {
    index: number;
    length: number;
    tex: string;
    display: boolean;
}

const findInlineMath = (rest: string): MathMatch | null => {
    let pos = 0;
    while (pos < rest.length) {
        if (rest[pos] === '\\') {
            pos += 2;
            continue;
        }
        if (rest[pos] === '`') {
            const closeTick = rest.indexOf('`', pos + 1);
            if (closeTick !== -1) {
                pos = closeTick + 1;
                continue;
            }
        }
        if (rest.startsWith('$$', pos)) {
            let j = pos + 2;
            while (j < rest.length) {
                if (rest[j] === '\\') {
                    j += 2;
                    continue;
                }
                if (rest.startsWith('$$', j)) {
                    const tex = rest.slice(pos + 2, j).trim();
                    if (tex.length > 0) {
                        return { index: pos, length: j - pos + 2, tex, display: true };
                    }
                    break;
                }
                j++;
            }
            pos += 2;
            continue;
        }
        if (rest[pos] === '$' && rest[pos + 1] !== '$') {
            if (pos + 1 < rest.length && !/\s/.test(rest[pos + 1])) {
                let j = pos + 1;
                while (j < rest.length) {
                    if (rest[j] === '\\') {
                        j += 2;
                        continue;
                    }
                    if (rest[j] === '$') {
                        if (rest[j + 1] === '$') break;
                        const prev = rest[j - 1];
                        const next = rest[j + 1] ?? '';
                        if (j > pos + 1 && !INVALID_MATH_CLOSE_PREV.test(prev) && !/[0-9]/.test(next)) {
                            return { index: pos, length: j - pos + 1, tex: rest.slice(pos + 1, j), display: false };
                        }
                        break;
                    }
                    j++;
                }
            }
        }
        pos++;
    }
    return null;
};

const INLINE_PATTERNS: { re: RegExp; build: (m: RegExpExecArray) => Inline }[] = [
    { re: /`([^`]+)`/, build: m => ({ type: 'code', text: m[1] }) },
    { re: /\\\$/, build: () => ({ type: 'text', text: '$' }) },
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
        const mathMatch = findInlineMath(rest);
        if (mathMatch && (best === null || mathMatch.index < best.index)) {
            best = {
                index: mathMatch.index,
                length: mathMatch.length,
                node: { type: 'math', tex: mathMatch.tex, display: mathMatch.display },
            };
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

const indentOf = (line: string) => line.replace(/\t/g, '    ').match(/^ */)![0].length;

const parseMathBlock = (lines: string[], start: number): [Block, number] | null => {
    const trimmed = lines[start].trim();
    const single = /^\$\$(.+)\$\$$/.exec(trimmed);
    if (single && single[1].trim() && !single[1].includes('$$')) {
        return [{ type: 'math', tex: single[1].trim() }, start + 1];
    }
    if (!trimmed.startsWith('$$')) return null;
    const firstBody = trimmed.slice(2);
    for (let k = start + 1; k < lines.length; k++) {
        const endTrimmed = lines[k].trim();
        if (endTrimmed.endsWith('$$')) {
            const lastBody = endTrimmed.slice(0, -2);
            const tex = [firstBody, ...lines.slice(start + 1, k), lastBody].join('\n').trim();
            if (!tex) return null;
            return [{ type: 'math', tex }, k + 1];
        }
    }
    return null;
};

const splitRawCells = (line: string): string[] => {
    const trimmed = line.trim();
    const start = trimmed.startsWith('|') ? 1 : 0;
    let end = trimmed.length;
    if (end > start && trimmed[end - 1] === '|') {
        let backslashes = 0;
        for (let k = end - 2; k >= start && trimmed[k] === '\\'; k--) backslashes++;
        if (backslashes % 2 === 0) end--;
    }
    const body = trimmed.slice(start, end);
    const cells: string[] = [];
    let current = '';

    for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (ch === '\\' && i + 1 < body.length) {
            if (body[i + 1] === '|') {
                current += '|';
            } else {
                current += ch + body[i + 1];
            }
            i++;
            continue;
        }
        if (ch === '`') {
            const closeTick = body.indexOf('`', i + 1);
            if (closeTick !== -1) {
                current += body.slice(i, closeTick + 1);
                i = closeTick;
                continue;
            }
        }
        if (ch === '$') {
            const math = findInlineMath(body.slice(i));
            if (math && math.index === 0) {
                current += body.slice(i, i + math.length);
                i += math.length - 1;
                continue;
            }
        }
        if (ch === '|') {
            cells.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    cells.push(current.trim());
    return cells;
};

const parseTableDivider = (line: string): TableAlign[] | null => {
    if (!line.includes('|')) return null;
    const cells = splitRawCells(line);
    if (cells.length === 0) return null;
    const alignments: TableAlign[] = [];
    for (const cell of cells) {
        if (!/^:?-+:?$/.test(cell)) return null;
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        alignments.push(left && right ? 'center' : right ? 'right' : left ? 'left' : null);
    }
    return alignments;
};

const isTableStart = (lines: string[], idx: number): boolean => {
    if (idx + 1 >= lines.length) return false;
    if (!lines[idx].includes('|') || !lines[idx + 1].includes('|')) return false;
    const alignments = parseTableDivider(lines[idx + 1]);
    return alignments !== null && splitRawCells(lines[idx]).length === alignments.length;
};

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
        const mathBlock = parseMathBlock(lines, i);
        if (mathBlock) {
            blocks.push(mathBlock[0]);
            i = mathBlock[1];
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
        if (isTableStart(lines, i)) {
            const header = splitRawCells(line).map(parseInline);
            const alignments = parseTableDivider(lines[i + 1])!;
            const rows: Inline[][][] = [];
            i += 2;
            while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
                const rawCells = splitRawCells(lines[i++]);
                rows.push(
                    Array.from({ length: header.length }, (_, c) =>
                        c < rawCells.length ? parseInline(rawCells[c]) : [],
                    ),
                );
            }
            blocks.push({ type: 'table', header, alignments, rows });
            continue;
        }
        const para: string[] = [];
        while (
            i < lines.length &&
            lines[i].trim() &&
            !HEADING.test(lines[i]) &&
            !FENCE.test(lines[i]) &&
            !parseMathBlock(lines, i) &&
            !HR.test(lines[i]) &&
            !/^\s*>/.test(lines[i]) &&
            !LIST_ITEM.test(lines[i]) &&
            !isTableStart(lines, i)
        ) {
            para.push(lines[i++]);
        }
        blocks.push({ type: 'paragraph', children: parseLines(para) });
    }
    return blocks;
};

const stripInlineMathDelimiters = (text: string): string => {
    let out = '';
    let rest = text;
    while (rest.length > 0) {
        const m = findInlineMath(rest);
        if (!m) {
            out += rest;
            break;
        }
        out += rest.slice(0, m.index) + m.tex;
        rest = rest.slice(m.index + m.length);
    }
    return out;
};

/** Plain-text preview of the first non-empty line, with Markdown markers stripped. */
export const markdownPreview = (source: string): string => {
    const line = source
        .split('\n')
        .map(l => l.trim())
        .find(l => l && !FENCE.test(l) && !HR.test(l) && l !== '$$') ?? '';
    return stripInlineMathDelimiters(line)
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s?/, '')
        .replace(/^([-*+])\s+(\[[ xX]\]\s+)?/, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/\\\$/g, '$')
        .replace(/(\*\*|__|~~|`)/g, '')
        .replace(/(^|\W)[*_](\S.*?)[*_](?=\W|$)/g, '$1$2');
};
