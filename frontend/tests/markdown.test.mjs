import assert from 'node:assert/strict';
import { isSafeHref, markdownPreview, parseInline, parseMarkdown } from '../src/utils/markdown.ts';

// Ordered list from a typical finance note
const plan = parseMarkdown('1. Savings: 30%\n2. Mutual Fund Investments: 10%\n3. Parents\' Allowance: 20%');
assert.equal(plan.length, 1);
assert.equal(plan[0].type, 'list');
assert.equal(plan[0].ordered, true);
assert.equal(plan[0].items.length, 3);
assert.deepEqual(plan[0].items[0].children, [{ type: 'text', text: 'Savings: 30%' }]);

// Headings, paragraphs, bullets with nesting and tasks
const doc = parseMarkdown('# Plan\n\nSome **bold** and *em* text\nnext line\n\n- a\n  - nested\n- [x] done\n- [ ] todo\n\n---\n> quote');
assert.deepEqual(doc.map(b => b.type), ['heading', 'paragraph', 'list', 'hr', 'quote']);
assert.equal(doc[0].level, 1);
assert.ok(doc[1].children.some(n => n.type === 'strong'));
assert.ok(doc[1].children.some(n => n.type === 'em'));
assert.ok(doc[1].children.some(n => n.type === 'br'));
assert.equal(doc[2].ordered, false);
assert.equal(doc[2].items[0].sublist.items.length, 1);
assert.equal(doc[2].items[1].checked, true);
assert.equal(doc[2].items[2].checked, false);

// Code fences keep raw text and ignore $ delimiters
const code = parseMarkdown('```\n**not bold** $x + y$\n```');
assert.deepEqual(code, [{ type: 'code', text: '**not bold** $x + y$' }]);

// Tables: alignments, pipe escaping, pipes inside math/code, row normalization, and adjacent paragraph
const table = parseMarkdown('Summary\n| Item | Ratio | Math | Code | Esc |\n| :--- | :---: | ---: | --- | --- |\n| Savings | 30% | $|x|$ | `a|b` | x\\|y |\n| Partial | 10% | $\\|v\\|$ |');
assert.equal(table[0].type, 'paragraph');
assert.equal(table[1].type, 'table');
assert.deepEqual(table[1].alignments, ['left', 'center', 'right', null, null]);
assert.equal(table[1].header.length, 5);
assert.equal(table[1].rows.length, 2);
assert.deepEqual(table[1].rows[0][2], [{ type: 'math', tex: '|x|', display: false }]);
assert.deepEqual(table[1].rows[0][3], [{ type: 'code', text: 'a|b' }]);
assert.deepEqual(table[1].rows[0][4], [{ type: 'text', text: 'x|y' }]);
assert.equal(table[1].rows[1].length, 5);
assert.deepEqual(table[1].rows[1][2], [{ type: 'math', tex: '\\|v\\|', display: false }]);
assert.deepEqual(table[1].rows[1][3], []);
assert.deepEqual(table[1].rows[1][4], []);

// Block display math: single-line, multi-line, and unclosed fallback
const singleMath = parseMarkdown('$$FV = PV(1+r)^n$$');
assert.deepEqual(singleMath, [{ type: 'math', tex: 'FV = PV(1+r)^n' }]);

const multiMath = parseMarkdown('$$\n\\text{NPV} = \\sum_{t=0}^{n} \\frac{CF_t}{(1+r)^t}\n$$');
assert.deepEqual(multiMath, [{ type: 'math', tex: '\\text{NPV} = \\sum_{t=0}^{n} \\frac{CF_t}{(1+r)^t}' }]);

const unclosedMath = parseMarkdown('$$\nDrafting formula');
assert.equal(unclosedMath[0].type, 'paragraph');

// Inline math: standard, subscripts, multiplication, inline display $$
assert.deepEqual(parseInline('Use $FV = PV(1+r)^n$ here'), [
    { type: 'text', text: 'Use ' },
    { type: 'math', tex: 'FV = PV(1+r)^n', display: false },
    { type: 'text', text: ' here' },
]);
assert.deepEqual(parseInline('$a_i + b_j$'), [{ type: 'math', tex: 'a_i + b_j', display: false }]);
assert.deepEqual(parseInline('$x * y$'), [{ type: 'math', tex: 'x * y', display: false }]);
assert.deepEqual(parseInline('Formula $$E=mc^2$$ inline'), [
    { type: 'text', text: 'Formula ' },
    { type: 'math', tex: 'E=mc^2', display: true },
    { type: 'text', text: ' inline' },
]);

// Finance currency strings must NOT be parsed as math
for (const currencyText of [
    'Spend $50 and save $100',
    '($50-$100)',
    '$50 + $100 = $150',
]) {
    assert.deepEqual(parseInline(currencyText), [{ type: 'text', text: currencyText }]);
}
assert.deepEqual(parseInline('Price is $50 ($x = 50$)'), [
    { type: 'text', text: 'Price is $50 (' },
    { type: 'math', tex: 'x = 50', display: false },
    { type: 'text', text: ')' },
]);
assert.deepEqual(parseInline('Escaped \\$100 and \\$200'), [
    { type: 'text', text: 'Escaped ' },
    { type: 'text', text: '$' },
    { type: 'text', text: '100 and ' },
    { type: 'text', text: '$' },
    { type: 'text', text: '200' },
]);

// Inline code keeps $ untouched; snake_case is not emphasis
assert.equal(parseInline('[site](https://example.com)')[0].type, 'link');
assert.equal(parseInline('`a*b*`')[0].type, 'code');
assert.deepEqual(parseInline('`$x$`'), [{ type: 'code', text: '$x$' }]);
assert.deepEqual(parseInline('snake_case_name'), [{ type: 'text', text: 'snake_case_name' }]);

// Unsafe links are flagged
assert.equal(isSafeHref('https://example.com'), true);
assert.equal(isSafeHref('javascript:alert(1)'), false);

// Sidebar preview strips markers and skips standalone $$
assert.equal(markdownPreview('\n## **Monthly** plan\n- x'), 'Monthly plan');
assert.equal(markdownPreview('- [ ] [Review](https://x.y) subs'), 'Review subs');
assert.equal(markdownPreview('$$\nE = mc^2\n$$'), 'E = mc^2');
assert.equal(markdownPreview('Spend $50 on $x + y$'), 'Spend $50 on x + y');

console.log('markdown tests passed');
