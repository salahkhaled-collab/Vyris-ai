import { escapeHtml } from "@/lib/email";

const C = {
  page: "#f5f2ed",
  card: "#ffffff",
  ink: "#1e1a15",
  muted: "#6b645a",
  line: "#e6e0d6",
  brass: "#6e2f3a",
  late: "#b42318",
};

type Block =
  | { kind: "para"; text: string }
  | { kind: "section"; title: string; items: string[]; empty: string | null }
  | { kind: "link"; label: string; url: string }
  | { kind: "footer"; text: string };

const BULLET = /^\s*-\s+/;
const LINK = /^(Open [^:]{1,40}):\s*(https?:\/\/\S+)$/;

export function parseEmailBody(body: string): Block[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      i++;
      continue;
    }
    const link = LINK.exec(trimmed);
    if (link) {
      blocks.push({ kind: "link", label: link[1], url: link[2] });
      i++;
      continue;
    }
    if (/^Sent (by|via) /.test(trimmed)) {
      blocks.push({ kind: "footer", text: trimmed });
      i++;
      continue;
    }
    const next = lines[i + 1] ?? "";
    const startsSection = !BULLET.test(line) && (BULLET.test(next) || (/^\s{2,}\S/.test(next) && !/^\s/.test(line)) || (trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed) && next.trim() !== ""));
    if (startsSection) {
      const items: string[] = [];
      let empty: string | null = null;
      i++;
      while (i < lines.length && lines[i].trim()) {
        if (BULLET.test(lines[i])) items.push(lines[i].replace(BULLET, "").trim());
        else if (!items.length && empty === null) empty = lines[i].trim();
        else break;
        i++;
      }
      blocks.push({ kind: "section", title: trimmed, items, empty });
      continue;
    }
    blocks.push({ kind: "para", text: trimmed });
    i++;
  }
  return blocks;
}

function titleCase(s: string): string {
  return s === s.toUpperCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s;
}

function item(text: string): string {
  const late = /,\s*LATE$/.test(text);
  const clean = escapeHtml(late ? text.replace(/,\s*LATE$/, "") : text);
  const badge = late
    ? ` <span style="display:inline-block;margin-left:6px;padding:1px 8px;border-radius:999px;background:#fdecea;color:${C.late};font-size:12px;font-weight:600;">Late</span>`
    : "";
  return `<li dir="auto" style="margin:0 0 8px 0;padding:0;line-height:1.5;">${clean}${badge}</li>`;
}

const NUMBERED = /^\d+\.\s+/;

function renderList(items: string[]): string {
  const numbered = items.every((i) => NUMBERED.test(i));
  const tag = numbered ? "ol" : "ul";
  const body = (numbered ? items.map((i) => i.replace(NUMBERED, "")) : items).map(item).join("");
  return `<${tag} style="margin:0;padding:0 0 0 20px;color:${C.ink};font-size:15px;">${body}</${tag}>`;
}

export function emailHtml(subject: string, body: string): string {
  const blocks = parseEmailBody(body);
  const parts: string[] = [];
  let first = true;
  for (const b of blocks) {
    if (b.kind === "para") {
      parts.push(
        first
          ? `<p dir="auto" style="margin:0 0 20px 0;font-size:16px;line-height:1.5;color:${C.ink};">${escapeHtml(b.text)}</p>`
          : `<p dir="auto" style="margin:0 0 16px 0;font-size:15px;line-height:1.5;color:${C.ink};">${escapeHtml(b.text)}</p>`
      );
    } else if (b.kind === "section") {
      const list = b.items.length
        ? renderList(b.items)
        : `<p style="margin:0;font-size:14px;color:${C.muted};">${escapeHtml(b.empty ?? "")}</p>`;
      parts.push(
        `<div style="margin:0 0 20px 0;padding:16px 18px;border:1px solid ${C.line};border-radius:12px;background:${C.card};">` +
          `<div style="margin:0 0 10px 0;font-family:'Times New Roman',Times,serif;font-size:18px;color:${C.ink};">${escapeHtml(titleCase(b.title))}</div>` +
          list +
          `</div>`
      );
    } else if (b.kind === "link") {
      parts.push(
        `<p style="margin:8px 0 24px 0;"><a href="${escapeHtml(b.url)}" style="display:inline-block;padding:11px 22px;border-radius:999px;background:${C.brass};color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">${escapeHtml(b.label)}</a></p>`
      );
    } else {
      parts.push(`<p style="margin:16px 0 0 0;font-size:12px;color:${C.muted};">${escapeHtml(b.text)}</p>`);
    }
    first = false;
  }

  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:${C.page};">` +
    `<div style="max-width:560px;margin:0 auto;padding:28px 16px;font-family:Arial,Helvetica,sans-serif;" dir="auto">` +
    `<div style="margin:0 0 20px 0;font-family:'Times New Roman',Times,serif;font-size:22px;color:${C.brass};">Vyris</div>` +
    parts.join("") +
    `</div></body></html>`
  );
}
