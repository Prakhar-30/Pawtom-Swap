import { Marked, type Tokens } from "marked";
import { codeBlockHtml } from "./highlight";

import mechanismMd from "../../../MECHANISM.md?raw";
import integratingMd from "../../../INTEGRATING.md?raw";
import auditMd from "../../../audit/2026-11-internal-review.md?raw";
import deploymentsMd from "../../../deployments/unichain-sepolia/README.md?raw";

// The docs render the repository's own Markdown at build time, so the site and the repo never disagree.

export const REPO = "https://github.com/Prakhar-30/Pawtom-Swap";

export type DocPage = {
  slug: string; // "" = introduction
  title: string;
  group: "Start" | "Mechanism" | "Build" | "Trust";
  /** Repository path of the Markdown source, or null for a page written in TSX. */
  source: string | null;
  md?: string;
};

export const DOCS: DocPage[] = [
  { slug: "", title: "Introduction", group: "Start", source: null },
  { slug: "faq", title: "FAQ", group: "Start", source: null },
  { slug: "mechanism", title: "The mechanism", group: "Mechanism", source: "MECHANISM.md", md: mechanismMd },
  { slug: "integrating", title: "Integrating", group: "Build", source: "INTEGRATING.md", md: integratingMd },
  { slug: "developer-tools", title: "Developer tools", group: "Build", source: null },
  { slug: "contracts", title: "Contracts", group: "Build", source: null },
  { slug: "strategies", title: "Strategy examples", group: "Build", source: null },
  { slug: "audit", title: "Internal review", group: "Trust", source: "audit/2026-11-internal-review.md", md: auditMd },
  {
    slug: "deployments",
    title: "Deployments",
    group: "Trust",
    source: "deployments/unichain-sepolia/README.md",
    md: deploymentsMd,
  },
];

const internal = new Map(DOCS.filter((d) => d.source).map((d) => [d.source!, `/docs/${d.slug}`]));

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

/** Resolve a repository-relative link: another doc → its /docs page; a file → GitHub; an anchor stays. */
function resolveHref(href: string, source: string): string {
  if (/^(https?:|mailto:|#)/.test(href)) return href;
  const base = source.includes("/") ? source.slice(0, source.lastIndexOf("/") + 1) : "";
  const [pathPart, hash] = href.split("#");
  const parts: string[] = [];
  for (const seg of (base + pathPart).split("/")) {
    if (seg === "..") parts.pop();
    else if (seg && seg !== ".") parts.push(seg);
  }
  const path = parts.join("/");
  const doc = internal.get(path);
  if (doc) return doc + (hash ? `#${hash}` : "");
  return `${REPO}/blob/main/${path}${hash ? `#${hash}` : ""}`;
}

export type TocItem = { id: string; text: string; depth: number };

export function renderDoc(md: string, source: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = [];
  const seen = new Map<string, number>();
  let section = ""; // the last heading, to name tables after it
  let tables = 0;
  const m = new Marked({ gfm: true });
  m.use({
    renderer: {
      heading(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, { tokens, depth }: Tokens.Heading) {
        const text = this.parser.parseInline(tokens);
        let id = slugify(text);
        const n = seen.get(id) ?? 0;
        seen.set(id, n + 1);
        if (n) id = `${id}-${n}`;
        if (depth === 2 || depth === 3) toc.push({ id, text: text.replace(/<[^>]+>/g, ""), depth });
        section = text.replace(/<[^>]+>/g, "").replace(/"/g, "&quot;");
        if (depth === 1) return ""; // the page title comes from the docs shell
        return `<h${depth} id="${id}"><a class="anchor" href="#${id}" aria-label="Link to this section">#</a>${text}</h${depth}>`;
      },
      link(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, { href, title, tokens }: Tokens.Link) {
        const url = resolveHref(href, source);
        const ext = /^https?:/.test(url) && !url.startsWith("/");
        const t = title ? ` title="${title}"` : "";
        return `<a href="${url}"${t}${ext ? ' target="_blank" rel="noreferrer"' : ""}>${this.parser.parseInline(tokens)}</a>`;
      },
      code({ text, lang }: Tokens.Code) {
        // Editor-style block: language header, copy button, highlighted code (focusable, as it can scroll sideways).
        return codeBlockHtml(text, lang ?? "");
      },
      table(this: { parser: unknown }, token: Tokens.Table) {
        // Wrap tables so wide ones scroll inside the column instead of the page; the wrapper is focusable so the
        // table can be scrolled from the keyboard.
        const self = this as unknown as { parser: { parseInline: (t: Tokens.Generic[]) => string } };
        // An empty header cell still gets a name for screen readers (the first column names the row).
        const head = token.header
          .map((c) => {
            const inner = self.parser.parseInline(c.tokens);
            return `<th${c.align ? ` style="text-align:${c.align}"` : ""}>${inner.trim() ? inner : '<span class="visually-hidden">Name</span>'}</th>`;
          })
          .join("");
        tables += 1;
        const label = `Table ${tables}${section ? `, ${section}` : ""}`;
        const rows = token.rows
          .map((r) => `<tr>${r.map((c) => `<td${c.align ? ` style="text-align:${c.align}"` : ""}>${self.parser.parseInline(c.tokens)}</td>`).join("")}</tr>`)
          .join("");
        return `<div class="doc-table scroll-mask" tabindex="0" role="region" aria-label="${label}"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
      },
    },
  });
  // GitHub-only <picture> blocks reference repo images: drop them (the site draws its own charts).
  const cleaned = md.replace(/<picture>[\s\S]*?<\/picture>/g, "");
  const html = m.parse(cleaned) as string;
  return { html, toc };
}
