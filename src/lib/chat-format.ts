export type Inline =
  | { t: "text"; v: string }
  | { t: "b"; v: string }
  | { t: "i"; v: string }
  | { t: "code"; v: string }
  | { t: "br"; v: "" }
  | { t: "link"; v: string; href: string };

export type Block =
  | { k: "p"; lines: Inline[][] }
  | { k: "h"; text: Inline[] }
  | { k: "ul"; items: Inline[][] }
  | { k: "ol"; start: number; items: Inline[][] }
  | { k: "table"; head: Inline[][]; rows: Inline[][][] };

const INLINE =
  /(`[^`\n]+`)|\*\*(.+?)\*\*|__(.+?)__|\[([^\]\n]+)\]\(([^)\s]+)\)|(?<![\w*])\*(?![\s*])([^*\n]+?)\*(?![\w*])|(?<![\w_])_(?![\s_])([^_\n]+?)_(?![\w_])/g;

export function safeHref(href: string): string | null {
  if (/^https?:\/\//i.test(href)) return href;
  if (/^\/(?!\/)/.test(href)) return href;
  return null;
}

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  const push = (x: Inline) => {
    const prev = out[out.length - 1];
    if (x.t === "text" && prev?.t === "text") prev.v += x.v;
    else if (x.t !== "text" || x.v) out.push(x);
  };
  for (const m of s.matchAll(INLINE)) {
    const at = m.index ?? 0;
    push({ t: "text", v: s.slice(last, at) });
    if (m[1]) push({ t: "code", v: m[1].slice(1, -1) });
    else if (m[2] ?? m[3]) push({ t: "b", v: (m[2] ?? m[3]) as string });
    else if (m[4]) {
      const href = safeHref(m[5]);
      push(href ? { t: "link", v: m[4], href } : { t: "text", v: m[4] });
    } else push({ t: "i", v: (m[6] ?? m[7]) as string });
    last = at + m[0].length;
  }
  push({ t: "text", v: s.slice(last) });
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => parseInline(c.trim()));

export function parseChatText(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let para: Inline[][] = [];
  const flush = () => {
    if (para.length) blocks.push({ k: "p", lines: para });
    para = [];
  };
  const lastList = () => {
    const b = blocks[blocks.length - 1];
    return !para.length && b && (b.k === "ul" || b.k === "ol") ? b : null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      continue;
    }
    const h = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      flush();
      blocks.push({ k: "h", text: parseInline(h[1]) });
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      flush();
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      i--;
      const body = rows.filter((r) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(r) || !r.includes("-"));
      if (body.length) blocks.push({ k: "table", head: cells(body[0]), rows: body.slice(1).map(cells) });
      continue;
    }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (ul) {
      flush();
      const prev = lastList();
      if (prev?.k === "ul") prev.items.push(parseInline(ul[1]));
      else blocks.push({ k: "ul", items: [parseInline(ul[1])] });
      continue;
    }
    const ol = /^\s*(\d{1,3})[.)]\s+(.*)$/.exec(line);
    if (ol) {
      flush();
      const prev = lastList();
      if (prev?.k === "ol") prev.items.push(parseInline(ol[2]));
      else blocks.push({ k: "ol", start: Number(ol[1]), items: [parseInline(ol[2])] });
      continue;
    }
    const prev = lastList();
    if (prev && /^\s{2,}\S/.test(line)) {
      const item = prev.items[prev.items.length - 1];
      item.push({ t: "br", v: "" }, ...parseInline(line.trim()));
      continue;
    }
    para.push(parseInline(line.trim()));
  }
  flush();
  return blocks;
}
