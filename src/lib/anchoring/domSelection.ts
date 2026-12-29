export interface SelectionOffsets {
  start: number;
  end: number;
  fullText: string;
}

function offsetWithin(container: Node, node: Node, offset: number): number {
  const prefix = document.createRange();
  prefix.selectNodeContents(container);
  prefix.setEnd(node, offset);
  return prefix.toString().length;
}

// Ranges may be anchored on elements instead of text nodes (triple click, iOS handles), and a
// triple click on the last paragraph ends on the element that follows the container.
export function getSelectionOffsets(container: HTMLElement, range: Range): SelectionOffsets | null {
  const startsInside = container.contains(range.startContainer);
  const endsInside = container.contains(range.endContainer);
  if (!startsInside && !endsInside) return null;

  const fullText = container.textContent ?? '';
  let start = startsInside ? offsetWithin(container, range.startContainer, range.startOffset) : 0;
  let end = endsInside
    ? offsetWithin(container, range.endContainer, range.endOffset)
    : fullText.length;

  const selected = fullText.slice(start, end);
  start += selected.length - selected.trimStart().length;
  end -= selected.length - selected.trimEnd().length;

  return end > start ? { start, end, fullText } : null;
}
