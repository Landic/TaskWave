/** A description excerpt without Markdown symbols: links keep their text. */
export function plainSnippet(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)[-*+]\s+\[[ xX]\]\s*/g, '$1')
    .replace(/[#*_`>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
