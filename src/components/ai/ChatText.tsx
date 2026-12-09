import { Fragment } from "react";
import { parseChatText, type Inline } from "@/lib/chat-format";
import { cn } from "@/lib/utils";

function Spans({ parts }: { parts: Inline[] }) {
  return (
    <>
      {parts.map((p, i) => {
        if (p.t === "b") return <strong key={i} className="font-semibold text-ink-text">{p.v}</strong>;
        if (p.t === "i") return <em key={i}>{p.v}</em>;
        if (p.t === "br") return <br key={i} />;
        if (p.t === "code") return <code key={i} className="font-mono text-[0.85em] bg-black/[0.06] px-1 rounded">{p.v}</code>;
        if (p.t === "link")
          return (
            <a
              key={i}
              href={p.href}
              className="underline text-brass"
              {...(p.href.startsWith("/") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
            >
              {p.v}
            </a>
          );
        return <Fragment key={i}>{p.v}</Fragment>;
      })}
    </>
  );
}

export function ChatText({ text, className }: { text: string; className?: string }) {
  const blocks = parseChatText(text);
  return (
    <div className={cn("space-y-2 break-words", className)}>
      {blocks.map((b, i) => {
        if (b.k === "h")
          return (
            <p key={i} dir="auto" className="font-semibold text-ink-text">
              <Spans parts={b.text} />
            </p>
          );
        if (b.k === "ul")
          return (
            <ul key={i} dir="auto" className="list-disc ps-5 space-y-1">
              {b.items.map((it, j) => (
                <li key={j}>
                  <Spans parts={it} />
                </li>
              ))}
            </ul>
          );
        if (b.k === "ol")
          return (
            <ol key={i} dir="auto" start={b.start} className="list-decimal ps-5 space-y-1">
              {b.items.map((it, j) => (
                <li key={j}>
                  <Spans parts={it} />
                </li>
              ))}
            </ol>
          );
        if (b.k === "table")
          return (
            <div key={i} className="overflow-x-auto">
              <table dir="auto" className="text-xs border-collapse">
                <thead>
                  <tr>
                    {b.head.map((c, j) => (
                      <th key={j} className="border border-line px-2 py-1 text-start font-semibold">
                        <Spans parts={c} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((r, j) => (
                    <tr key={j}>
                      {r.map((c, k) => (
                        <td key={k} className="border border-line px-2 py-1 align-top">
                          <Spans parts={c} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        return (
          <p key={i} dir="auto">
            {b.lines.map((l, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <Spans parts={l} />
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
