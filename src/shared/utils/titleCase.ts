// Minor words kept lowercase in the middle of a title. The first and last
// word are always capitalized regardless.
const MINOR_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'if', 'in', 'nor',
  'of', 'on', 'or', 'so', 'the', 'to', 'up', 'yet', 'vs', 'via',
]);

function capitalizeWord(word: string): string {
  if (word.length === 0) return word;
  if (/[A-Z]/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function toTitleCase(input: string): string {
  if (!input) return input;
  const words = input.split(/(\s+)/);
  const wordIndexes: number[] = [];
  words.forEach((w, i) => {
    if (w.trim().length > 0) wordIndexes.push(i);
  });
  const firstIdx = wordIndexes[0];
  const lastIdx = wordIndexes[wordIndexes.length - 1];

  return words
    .map((segment, i) => {
      if (segment.trim().length === 0) return segment;
      const lower = segment.toLowerCase();
      const stripped = lower.replace(/[^a-z']/g, '');
      if (i !== firstIdx && i !== lastIdx && MINOR_WORDS.has(stripped)) {
        return lower;
      }
      return capitalizeWord(segment);
    })
    .join('');
}
