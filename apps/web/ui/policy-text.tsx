import type { ReactNode } from 'react';

type Block = {
  kind: 'heading' | 'paragraph' | 'ordered' | 'unordered';
  lines: string[];
  level?: number;
};

function blocks(content: string) {
  const result: Block[] = [];
  let block: Block | undefined;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      block = undefined;
      continue;
    }
    const heading = /^(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      result.push({
        kind: 'heading',
        lines: [heading[2]],
        level: heading[1].length,
      });
      block = undefined;
      continue;
    }
    const unordered = /^[-*+]\s+(.+)$/.exec(line);
    const ordered = /^\d+[.)]\s+(.+)$/.exec(line);
    const kind = unordered ? 'unordered' : ordered ? 'ordered' : 'paragraph';
    if (block?.kind !== kind) {
      block = { kind, lines: [] };
      result.push(block);
    }
    block.lines.push(unordered?.[1] ?? ordered?.[1] ?? line);
  }
  return result;
}

function textWithEvidence(value: string, passages: string[]): ReactNode {
  // Policy content is always React text. Link labels remain readable without activating destinations.
  const text = value.replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1');
  const parts: ReactNode[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const next = passages
      .map((passage) => ({
        passage,
        index: passage ? text.indexOf(passage, cursor) : -1,
      }))
      .filter((item) => item.index >= 0)
      .sort(
        (a, b) => a.index - b.index || b.passage.length - a.passage.length,
      )[0];
    if (!next) {
      parts.push(text.slice(cursor));
      break;
    }
    parts.push(
      text.slice(cursor, next.index),
      <mark key={next.index}>{next.passage}</mark>,
    );
    cursor = next.index + next.passage.length;
  }
  return parts;
}

export function PolicyText({
  content,
  title,
  passages,
}: {
  content: string;
  title: string;
  passages: string[];
}) {
  return (
    <div className="policy-text">
      {blocks(content).map((block, index) => {
        if (block.kind === 'heading') {
          const heading = block.lines[0];
          if (index === 0 && heading.toLowerCase() === title.toLowerCase())
            return null;
          return block.level === 1 || block.level === 2 ? (
            <h3 key={index}>{heading}</h3>
          ) : (
            <h4 key={index}>{heading}</h4>
          );
        }
        if (block.kind === 'paragraph')
          return (
            <p key={index}>
              {textWithEvidence(block.lines.join(' '), passages)}
            </p>
          );
        const List = block.kind === 'ordered' ? 'ol' : 'ul';
        return (
          <List key={index}>
            {block.lines.map((line, item) => (
              <li key={item}>{textWithEvidence(line, passages)}</li>
            ))}
          </List>
        );
      })}
    </div>
  );
}
