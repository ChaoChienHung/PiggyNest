import { useMemo, type ReactNode } from 'react';
import { isSafeHref, parseMarkdown, type Block, type Inline, type ListBlock } from '../utils/markdown';

const renderInline = (nodes: Inline[]): ReactNode[] =>
    nodes.map((node, i) => {
        switch (node.type) {
            case 'text': return node.text;
            case 'br': return <br key={i} />;
            case 'code': return <code key={i}>{node.text}</code>;
            case 'strong': return <strong key={i}>{renderInline(node.children)}</strong>;
            case 'em': return <em key={i}>{renderInline(node.children)}</em>;
            case 'del': return <del key={i}>{renderInline(node.children)}</del>;
            case 'link':
                return isSafeHref(node.href)
                    ? <a key={i} href={node.href} target="_blank" rel="noopener noreferrer">{renderInline(node.children)}</a>
                    : <span key={i}>{renderInline(node.children)}</span>;
        }
    });

const renderList = (list: ListBlock, key: number) => {
    const items = list.items.map((item, i) => (
        <li key={i} className={item.checked !== null ? 'is-task' : undefined}>
            {item.checked !== null && (
                <input type="checkbox" checked={item.checked} readOnly disabled aria-label={item.checked ? 'Done' : 'Not done'} />
            )}
            {renderInline(item.children)}
            {item.sublist && renderList(item.sublist, 0)}
        </li>
    ));
    return list.ordered
        ? <ol key={key} start={list.start}>{items}</ol>
        : <ul key={key}>{items}</ul>;
};

const renderBlocks = (blocks: Block[]): ReactNode[] =>
    blocks.map((block, i) => {
        switch (block.type) {
            case 'heading': {
                const Tag = `h${block.level}` as const;
                return <Tag key={i}>{renderInline(block.children)}</Tag>;
            }
            case 'paragraph': return <p key={i}>{renderInline(block.children)}</p>;
            case 'code': return <pre key={i}><code>{block.text}</code></pre>;
            case 'quote': return <blockquote key={i}>{renderBlocks(block.children)}</blockquote>;
            case 'hr': return <hr key={i} />;
            case 'list': return renderList(block, i);
            case 'table':
                return (
                    <div key={i} className="markdown-table-wrap">
                        <table>
                            <thead><tr>{block.header.map((cell, c) => <th key={c}>{renderInline(cell)}</th>)}</tr></thead>
                            <tbody>
                                {block.rows.map((row, r) => (
                                    <tr key={r}>{row.map((cell, c) => <td key={c}>{renderInline(cell)}</td>)}</tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                );
        }
    });

interface MarkdownViewProps {
    source: string;
    className?: string;
}

export const MarkdownView = ({ source, className }: MarkdownViewProps) => {
    const blocks = useMemo(() => parseMarkdown(source), [source]);
    return <div className={`markdown-body${className ? ` ${className}` : ''}`}>{renderBlocks(blocks)}</div>;
};
