import React, { useState, memo } from 'react';
import { Copy, Check, ExternalLink } from 'lucide-react';
import { copyToClipboard, getUsernameColor } from './helpers';

const MENTION_EXTRACT_RE = /(?:^|[\s([{"'])@([a-zA-Z0-9_.-]{2,20})\b/g;
const CODE_TOKEN_RE = /(\/\/.*$|#.*$|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/gm;
const INLINE_TOKEN_RE = /(`[^`\n]+`)|(https?:\/\/[^\s<>"'`]+)|(\*\*[^*\n]+?\*\*)|(~~[^~\n]+?~~)|(\*[^*\n]+?\*)|((?:^|[\s([{"'])@[a-zA-Z0-9_.-]{2,20}\b)/g;
const BULLET_LINE_RE = /^\s*[-*]\s+(.+)$/;
const FENCE_RE = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;

const CODE_KEYWORDS = new Set([
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do', 'switch',
  'case', 'break', 'continue', 'async', 'await', 'try', 'catch', 'finally', 'throw', 'new',
  'class', 'extends', 'import', 'export', 'from', 'default', 'true', 'false', 'null', 'undefined',
  'def', 'elif', 'lambda', 'yield', 'with', 'as', 'pass', 'raise', 'None', 'True', 'False',
  'struct', 'impl', 'pub', 'fn', 'match', 'enum', 'interface', 'type', 'SELECT', 'FROM', 'WHERE',
  'INSERT', 'UPDATE', 'DELETE', 'JOIN', 'CREATE', 'TABLE'
]);

/**
 * Extract unique mentioned usernames (@user) from plaintext.
 */
export function extractMentionedUsernames(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = new Set();
  MENTION_EXTRACT_RE.lastIndex = 0;
  let m;
  while ((m = MENTION_EXTRACT_RE.exec(text)) !== null) {
    matches.add(m[1]);
  }
  return Array.from(matches);
}

/**
 * Highlight case-insensitive search term inside a plain string as React nodes.
 */
export function renderHighlightedText(text, searchQuery, keyPrefix = 'hl') {
  if (!text) return null;
  const q = (searchQuery || '').trim();
  if (!q) return text;

  const lowerText = text.toLowerCase();
  const lowerQ = q.toLowerCase();
  const parts = [];
  let idx = 0;
  let hit = lowerText.indexOf(lowerQ, idx);
  let k = 0;

  while (hit !== -1) {
    if (hit > idx) {
      parts.push(text.slice(idx, hit));
    }
    parts.push(
      <mark
        key={`${keyPrefix}-${k++}`}
        className="bg-amber-300/90 dark:bg-amber-400/80 text-gray-900 px-0.5 rounded-sm font-semibold"
      >
        {text.slice(hit, hit + q.length)}
      </mark>
    );
    idx = hit + q.length;
    hit = lowerText.indexOf(lowerQ, idx);
  }
  if (idx < text.length) {
    parts.push(text.slice(idx));
  }
  return parts;
}

/**
 * Tokenize a line of source code for safe React syntax highlighting without dangerouslySetInnerHTML.
 */
function highlightCodeLine(line, lineIdx) {
  const tokens = [];
  CODE_TOKEN_RE.lastIndex = 0;
  let lastIndex = 0;
  let match;
  let t = 0;

  while ((match = CODE_TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push(line.slice(lastIndex, match.index));
    }
    const tok = match[0];
    let cls = '';
    if (tok.startsWith('//') || tok.startsWith('#')) {
      cls = 'text-slate-400 italic';
    } else if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('`')) {
      cls = 'text-emerald-300';
    } else if (/^\d/.test(tok)) {
      cls = 'text-amber-300';
    } else if (CODE_KEYWORDS.has(tok)) {
      cls = 'text-sky-300 font-semibold';
    }

    if (cls) {
      tokens.push(
        <span key={`c-${lineIdx}-${t++}`} className={cls}>
          {tok}
        </span>
      );
    } else {
      tokens.push(tok);
    }
    lastIndex = match.index + tok.length;
  }

  if (lastIndex < line.length) {
    tokens.push(line.slice(lastIndex));
  }
  return tokens.length > 0 ? tokens : line;
}

const CodeBlock = memo(function CodeBlock({ language, code, isOwn }) {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async (e) => {
    e.stopPropagation();
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const lines = code.split('\n');

  return (
    <div
      dir="ltr"
      onClick={(e) => e.stopPropagation()}
      className={`my-1.5 rounded-xl overflow-hidden border text-left font-mono text-xs shadow-sm ${
        isOwn
          ? 'bg-slate-950/90 border-blue-400/30 text-slate-100'
          : 'bg-slate-900 border-slate-700/80 text-slate-100'
      }`}
    >
      <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800/90 border-b border-slate-700/70 text-[10px] text-slate-300">
        <span className="uppercase tracking-wider font-bold text-cyan-300">
          {language || 'code'}
        </span>
        <button
          type="button"
          onClick={handleCopyCode}
          className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-700/70 hover:bg-slate-600 text-slate-200 transition-colors active:scale-95"
          title="Copy code block"
        >
          {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto leading-relaxed scrollbar-thin max-h-80">
        <code>
          {lines.map((line, i) => (
            <div key={i} className="min-h-[1.25em]">
              {highlightCodeLine(line, i)}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
});

/**
 * Strip balanced trailing sentence punctuation from a matched URL safely.
 */
function trimTrailingUrlPunctuation(rawUrl) {
  let url = rawUrl;
  while (url.length > 0 && /[.,!?;:'"]$/.test(url)) {
    url = url.slice(0, -1);
  }
  while (url.endsWith(')') && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
    url = url.slice(0, -1);
  }
  return { url, trailing: rawUrl.slice(url.length) };
}

/**
 * Parse inline markdown tokens: inline `code`, **bold**, *italic*, ~~strike~~, safe https:// URLs, and @mentions.
 */
function renderInlineTokens(text, options, keyPrefix = 'in') {
  if (!text) return null;
  const { isOwn, currentUsername, searchQuery, onMentionClick } = options;

  // Fresh instance avoids corrupting lastIndex during recursive bold/italic/strike parsing
  const tokenRe = new RegExp(INLINE_TOKEN_RE.source, 'g');

  const nodes = [];
  let lastIndex = 0;
  let match;
  let k = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(renderHighlightedText(text.slice(lastIndex, match.index), searchQuery, `${keyPrefix}-t-${k++}`));
    }

    const [full, inlineCode, rawUrl, boldTok, strikeTok, italicTok, mentionTok] = match;

    if (inlineCode) {
      const inner = inlineCode.slice(1, -1);
      nodes.push(
        <code
          key={`${keyPrefix}-c-${k++}`}
          dir="ltr"
          className={`px-1.5 py-0.5 rounded-md font-mono text-[12px] ${
            isOwn
              ? 'bg-black/25 text-cyan-200 border border-white/10'
              : 'bg-gray-100 dark:bg-slate-800 text-pink-600 dark:text-cyan-300 border border-gray-200 dark:border-gray-700'
          }`}
        >
          {renderHighlightedText(inner, searchQuery, `${keyPrefix}-ci-${k++}`)}
        </code>
      );
    } else if (rawUrl) {
      const { url, trailing } = trimTrailingUrlPunctuation(rawUrl);
      let isValidHttpUrl = false;
      try {
        const parsed = new URL(url);
        isValidHttpUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {}

      if (isValidHttpUrl) {
        nodes.push(
          <a
            key={`${keyPrefix}-u-${k++}`}
            href={url}
            target="_blank"
            rel="noopener noreferrer nofollow"
            onClick={(e) => e.stopPropagation()}
            className={`underline underline-offset-2 inline-flex items-center gap-0.5 break-all font-medium transition-opacity hover:opacity-80 ${
              isOwn ? 'text-cyan-200' : 'text-tg-blue dark:text-sky-400'
            }`}
          >
            <span>{renderHighlightedText(url, searchQuery, `${keyPrefix}-ut-${k++}`)}</span>
            <ExternalLink className="w-3 h-3 inline shrink-0 opacity-80" />
          </a>
        );
        if (trailing) {
          nodes.push(renderHighlightedText(trailing, searchQuery, `${keyPrefix}-tr-${k++}`));
        }
      } else {
        nodes.push(renderHighlightedText(full, searchQuery, `${keyPrefix}-raw-${k++}`));
      }
    } else if (boldTok) {
      nodes.push(
        <strong key={`${keyPrefix}-b-${k++}`} className="font-bold">
          {renderInlineTokens(boldTok.slice(2, -2), options, `${keyPrefix}-bi-${k++}`)}
        </strong>
      );
    } else if (strikeTok) {
      nodes.push(
        <s key={`${keyPrefix}-s-${k++}`} className="line-through opacity-75">
          {renderInlineTokens(strikeTok.slice(2, -2), options, `${keyPrefix}-si-${k++}`)}
        </s>
      );
    } else if (italicTok) {
      nodes.push(
        <em key={`${keyPrefix}-em-${k++}`} className="italic">
          {renderInlineTokens(italicTok.slice(1, -1), options, `${keyPrefix}-ei-${k++}`)}
        </em>
      );
    } else if (mentionTok) {
      const atIdx = mentionTok.indexOf('@');
      const lead = mentionTok.slice(0, atIdx);
      const handle = mentionTok.slice(atIdx + 1);
      const isMe = currentUsername && handle.toLowerCase() === currentUsername.toLowerCase();
      const userColor = getUsernameColor(handle);
      if (lead) nodes.push(lead);
      nodes.push(
        <span
          key={`${keyPrefix}-m-${k++}`}
          onClick={(e) => {
            if (onMentionClick && !isMe) {
              e.stopPropagation();
              onMentionClick(handle);
            }
          }}
          style={!isMe && !isOwn ? { color: userColor, backgroundColor: `${userColor}18` } : undefined}
          className={`px-1.5 py-0.2 rounded-md font-bold inline-block transition-all ${
            !isMe && onMentionClick ? 'cursor-pointer hover:underline' : ''
          } ${
            isMe
              ? 'bg-amber-400 text-gray-950 shadow-xs ring-1 ring-amber-300'
              : isOwn
              ? 'bg-white/20 text-white'
              : ''
          }`}
          title={isMe ? 'You were mentioned' : `Mention @${handle}`}
        >
          @{renderHighlightedText(handle, searchQuery, `${keyPrefix}-mh-${k++}`)}
        </span>
      );
    }

    lastIndex = match.index + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(renderHighlightedText(text.slice(lastIndex), searchQuery, `${keyPrefix}-end`));
  }

  return nodes.length > 0 ? nodes : text;
}

/**
 * Render non-code block text (supporting blockquotes `>`, bullet lists `- ` / `* `, and inline formatting).
 */
function renderMarkdownBlock(blockText, options, blockKey) {
  const lines = blockText.split('\n');
  const elements = [];
  let listItems = [];
  let listKey = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      elements.push(
        <ul key={`${blockKey}-ul-${listKey++}`} className="list-disc pl-5 my-1 space-y-0.5">
          {listItems}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((line, idx) => {
    const bulletMatch = line.match(BULLET_LINE_RE);
    if (bulletMatch) {
      listItems.push(
        <li key={`${blockKey}-li-${idx}`}>
          {renderInlineTokens(bulletMatch[1], options, `${blockKey}-lib-${idx}`)}
        </li>
      );
      return;
    }

    flushList();

    if (line.startsWith('> ')) {
      elements.push(
        <blockquote
          key={`${blockKey}-bq-${idx}`}
          className={`border-l-2 pl-2.5 my-1 italic opacity-90 ${
            options.isOwn ? 'border-blue-200 text-blue-50' : 'border-tg-blue text-gray-600 dark:text-gray-300'
          }`}
        >
          {renderInlineTokens(line.slice(2), options, `${blockKey}-bqi-${idx}`)}
        </blockquote>
      );
      return;
    }

    elements.push(
      <React.Fragment key={`${blockKey}-ln-${idx}`}>
        {renderInlineTokens(line, options, `${blockKey}-lni-${idx}`)}
        {idx < lines.length - 1 ? '\n' : null}
      </React.Fragment>
    );
  });

  flushList();
  return elements;
}

/**
 * Full safe React Markdown + Linkify + Fenced Code + @Mention + Search Highlighter component.
 */
export const RichMessageContent = memo(function RichMessageContent({
  text,
  isOwn = false,
  currentUsername = '',
  searchQuery = '',
  onMentionClick
}) {
  if (!text) return null;

  const options = { isOwn, currentUsername, searchQuery, onMentionClick };
  FENCE_RE.lastIndex = 0;

  const segments = [];
  let lastIndex = 0;
  let match;
  let segIdx = 0;

  while ((match = FENCE_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const before = text.slice(lastIndex, match.index);
      segments.push(
        <span key={`txt-${segIdx++}`}>{renderMarkdownBlock(before, options, `b-${segIdx}`)}</span>
      );
    }
    const lang = (match[1] || '').trim();
    const code = match[2].replace(/\n$/, '');
    segments.push(<CodeBlock key={`code-${segIdx++}`} language={lang} code={code} isOwn={isOwn} />);
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    const rest = text.slice(lastIndex);
    segments.push(
      <span key={`txt-${segIdx++}`}>{renderMarkdownBlock(rest, options, `b-${segIdx}`)}</span>
    );
  }

  return <>{segments}</>;
});
