export const ASSISTANT_LANGUAGE_RULE = [
  "- Language: reply in the language of the user's latest message. If they write in Arabic, reply in Arabic,",
  "  matching their register (Egyptian or Gulf Arabic if they wrote that way, Modern Standard Arabic otherwise).",
  "  If they write Arabic in Latin letters (\"3ayez a3raf\"), reply the same way. Tool inputs stay exact:",
  "  ids and status values in English, and names and titles copied as stored, in whatever language they are.",
].join("\n");

export const THREAD_LANGUAGE_RULE =
  "- Language: write summary, keyPoints, replyDraft and each commitment's text in the language of the most recent message from someone else. For Arabic, match their register: Egyptian Arabic if they wrote Egyptian, Modern Standard Arabic otherwise. Sign off the way people do in that language.";

export function sourceLanguageRule(what: string): string {
  return `- Language: write in the language of ${what}. If it is Arabic, write Arabic (same register); if it mixes languages, use the main one.`;
}
