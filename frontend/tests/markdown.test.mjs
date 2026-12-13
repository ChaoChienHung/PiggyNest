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

// Code fences keep raw text
const code = parseMarkdown('```\n**not bold**\n```');
assert.deepEqual(code, [{ type: 'code', text: '**not bold**' }]);

// Tables
const table = parseMarkdown('| Item | % |\n| --- | --- |\n| Savings | 30 |');
assert.equal(table[0].type, 'table');
assert.equal(table[0].rows.length, 1);

// Inline: links, code, snake_case is not emphasis
assert.equal(parseInline('[site](https://example.com)')[0].type, 'link');
assert.equal(parseInline('`a*b*`')[0].type, 'code');
assert.deepEqual(parseInline('snake_case_name'), [{ type: 'text', text: 'snake_case_name' }]);

// Unsafe links are flagged
assert.equal(isSafeHref('https://example.com'), true);
assert.equal(isSafeHref('javascript:alert(1)'), false);

// Sidebar preview strips markers
assert.equal(markdownPreview('\n## **Monthly** plan\n- x'), 'Monthly plan');
assert.equal(markdownPreview('- [ ] [Review](https://x.y) subs'), 'Review subs');

console.log('markdown tests passed');
