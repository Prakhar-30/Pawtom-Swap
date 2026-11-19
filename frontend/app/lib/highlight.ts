// A small syntax highlighter for the docs, written for the three kinds of block they hold: TypeScript, shell
// commands and plain formulas. It runs at render time and ships no grammar files. Output is the docs' code-block
// markup: a header with the language and a copy button, then the code, coloured by class (see docs.css).

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const span = (cls: string, s: string) => `<span class="tk-${cls}">${esc(s)}</span>`;

const TS_KEYWORDS = new Set(
  "import export from const let var function return await async if else for while of in new type interface as true false null undefined throw try catch class extends default break continue typeof".split(
    " ",
  ),
);

/** TypeScript / JavaScript: comments, strings, numbers (incl. 1_000n and hex), keywords, calls. */
function highlightTs(code: string): string {
  const re =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b0x[0-9a-fA-F]+\b|\b\d[\d_]*(?:\.\d+)?n?\b)|([A-Za-z_$][\w$]*)(\s*\()?/g;
  let out = "";
  let last = 0;
  for (let m: RegExpExecArray | null; (m = re.exec(code)); ) {
    out += esc(code.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) out += span("com", m[1]);
    else if (m[2]) out += span("str", m[2]);
    else if (m[3]) out += span("num", m[3]);
    else if (m[4]) {
      const word = m[4];
      if (TS_KEYWORDS.has(word)) out += span("key", word);
      else if (m[5]) out += span("fn", word);
      else out += esc(word);
      if (m[5]) out += esc(m[5]);
    }
  }
  return out + esc(code.slice(last));
}

/** One line of shell: env assignments, the command, flags, strings, $VARS and a trailing comment. */
function highlightShLine(line: string): string {
  const re = /(#[^\n]*$)|("(?:\\.|[^"\\])*"|'[^']*')|(\$\{?\w+\}?)|(?<=^|\s)([A-Z_][A-Z0-9_]*)(?==)|(?<=^|\s)(--?[\w-]+)|(\S+)/g;
  let out = "";
  let last = 0;
  let sawCommand = false;
  for (let m: RegExpExecArray | null; (m = re.exec(line)); ) {
    out += esc(line.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) out += span("com", m[1]);
    else if (m[2]) out += span("str", m[2]);
    else if (m[3]) out += span("var", m[3]);
    else if (m[4]) out += span("var", m[4]);
    else if (m[5]) out += span("flag", m[5]);
    else if (m[6]) {
      // An assignment's value stays plain; the first bare word after the assignments is the command.
      if (m[6].startsWith("=")) out += esc(m[6]);
      else if (!sawCommand) {
        sawCommand = true;
        out += span("fn", m[6]);
      } else out += highlightInlineVars(m[6]);
    }
  }
  return out + esc(line.slice(last));
}
const highlightInlineVars = (word: string) =>
  word
    .split(/(\$\{?\w+\}?)/)
    .map((part, i) => (i % 2 ? span("var", part) : esc(part)))
    .join("");

/** Shell: each command gets a prompt (drawn by CSS, so it is never copied); continuation lines and comment-only
    lines do not. */
function highlightSh(code: string): string {
  let continued = false;
  return code
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      const isCmd = !continued && trimmed !== "" && !trimmed.startsWith("#");
      continued = /\\\s*$/.test(line);
      const body = trimmed.startsWith("#") ? span("com", line) : highlightShLine(line);
      return `<span class="ln${isCmd ? " ln-cmd" : ""}">${body}</span>`;
    })
    .join("\n");
}

/** Formulas: plain, with `# notes` set as comments. */
const highlightPlain = (code: string) =>
  code
    .split("\n")
    .map((line) => {
      const i = line.indexOf("#");
      return i < 0 ? esc(line) : esc(line.slice(0, i)) + span("com", line.slice(i));
    })
    .join("\n");

const LABELS: Record<string, string> = {
  ts: "TypeScript",
  typescript: "TypeScript",
  js: "JavaScript",
  javascript: "JavaScript",
  bash: "Terminal",
  sh: "Terminal",
  shell: "Terminal",
  console: "Terminal",
  solidity: "Solidity",
};

/** The full code block: header (language or file name, copy button) and highlighted code. */
export function codeBlockHtml(code: string, lang = "", file?: string): string {
  const l = lang.toLowerCase();
  const kind = /^(bash|sh|shell|console)$/.test(l) ? "sh" : /^(ts|typescript|js|javascript|solidity)$/.test(l) ? "ts" : "plain";
  const body = kind === "sh" ? highlightSh(code) : kind === "ts" ? highlightTs(code) : highlightPlain(code);
  const label = file ?? LABELS[l] ?? "Formula";
  return (
    `<figure class="codeblock" data-kind="${kind}">` +
    `<figcaption class="cb-head"><span class="cb-lang">${esc(label)}</span>` +
    `<button type="button" class="cb-copy" data-code="${esc(code)}">Copy</button></figcaption>` +
    `<pre tabindex="0"><code>${body}</code></pre></figure>`
  );
}
