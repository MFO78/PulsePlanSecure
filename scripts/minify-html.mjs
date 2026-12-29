#!/usr/bin/env node
/**
 * Safe zero-dependency whitespace/comment optimiser for compiled index.html.
 * - Slices index.html into prefix / main inline <script> / suffix before stripping
 *   CSS/HTML comments so embedded <script> template strings are never touched.
 * - Strips CSS block comments (preserving `/*! ...` banners) inside <style> blocks.
 * - Strips HTML comments outside <script> blocks.
 * - Tokenizes the main inline <script> block in O(N) time (strings, template literals
 *   with nested `${...}`, regex literals incl. after control-flow parens, line comments,
 *   block comments) to remove non-banner comments and leading/trailing horizontal
 *   indentation while preserving newlines so Automatic Semicolon Insertion (ASI) is safe.
 * - Verifies compiled JS syntax with vm.Script before writing index.html.
 * - Keeps sw.js CACHE_NAME synced with the optimised index.html content hash.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const REGEX_PREV_KEYWORDS = new Set([
  'return', 'case', 'throw', 'delete', 'void', 'typeof', 'yield', 'await',
  'in', 'instanceof', 'of', 'new', 'do', 'else', 'export', 'default',
]);

const CTRL_PAREN_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

function isIdentStart(ch) {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentChar(ch) {
  return /[A-Za-z0-9_$]/.test(ch);
}

function canStartRegex(prevTokenType, prevTokenVal) {
  if (!prevTokenType || prevTokenType === 'ctrl_rparen') return true;
  if (prevTokenType === 'punct') {
    return prevTokenVal !== ')' && prevTokenVal !== ']' && prevTokenVal !== '}' && prevTokenVal !== '++' && prevTokenVal !== '--';
  }
  if (prevTokenType === 'ident') {
    return REGEX_PREV_KEYWORDS.has(prevTokenVal);
  }
  return false;
}

function minifyJsSafe(src) {
  const n = src.length;
  let i = 0;
  const parts = [];
  let pendingSpace = false;
  let atLineStart = true;
  let prevType = '';
  let prevVal = '';
  // Stack of brace depths for template literal `${ ... }` expressions
  const tplBraceStack = [];
  // Stack tracking whether each open '(' belongs to if/while/for/with
  const ctrlParenStack = [];

  const WORD_LIKE = new Set(['ident', 'num']);
  const needsSpace = (pType, pVal, nType, nTok) => {
    if (!pType || !nTok) return false;
    if (pType === 'banner' || nType === 'banner') return true;
    if (WORD_LIKE.has(pType) && WORD_LIKE.has(nType)) return true;
    if (pType === 'num' && nTok === '.') return true;
    if (pType === 'ident' && nType === 'regex') return true;
    if (pType === 'regex' && (WORD_LIKE.has(nType) || nTok[0] === '/')) return true;
    const pLast = pVal[pVal.length - 1];
    const nFirst = nTok[0];
    if ((pLast === '+' && nFirst === '+') || (pLast === '-' && nFirst === '-')) return true;
    if (pLast === '/' && (nFirst === '/' || nFirst === '*')) return true;
    if (pLast === '*' && nFirst === '/') return true;
    if (pLast === '!' && nFirst === '!') return false;
    if (pVal === 'return' && nFirst === '/') return true;
    return false;
  };

  const emit = (tok, tokType = 'punct') => {
    if (!tok) return;
    if (pendingSpace && !atLineStart && needsSpace(prevType, prevVal, tokType, tok)) parts.push(' ');
    parts.push(tok);
    pendingSpace = false;
    atLineStart = false;
  };

  const emitNewline = () => {
    pendingSpace = false;
    if (parts.length > 0 && !atLineStart) {
      parts.push('\n');
      atLineStart = true;
    }
  };

  const readString = (quote) => {
    const start = i;
    i++;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      i++;
      if (ch === quote) break;
    }
    return src.slice(start, i);
  };

  const readRegex = () => {
    const start = i;
    i++; // skip '/'
    let inClass = false;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '\n' || ch === '\r') break; // malformed safety bail
      if (ch === '[') inClass = true;
      else if (ch === ']') inClass = false;
      else if (ch === '/' && !inClass) {
        i++;
        while (i < n && /[a-z]/i.test(src[i])) i++;
        break;
      }
      i++;
    }
    return src.slice(start, i);
  };

  const readTemplateChunk = (isResume) => {
    const start = i;
    if (!isResume) i++; // skip opening backtick
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') {
        i++;
        return { text: src.slice(start, i), openedExpr: false };
      }
      if (ch === '$' && src[i + 1] === '{') {
        i += 2;
        return { text: src.slice(start, i), openedExpr: true };
      }
      i++;
    }
    return { text: src.slice(start, i), openedExpr: false };
  };

  while (i < n) {
    const ch = src[i];

    // Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      if (ch === '\n') {
        emitNewline();
        i++;
        while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r')) i++;
        continue;
      }
      if (ch === '\r') { i++; continue; }
      if (!atLineStart) pendingSpace = true;
      i++;
      continue;
    }

    // Comments
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const isBanner = src[i + 2] === '!';
      const endIdx = src.indexOf('*/', i + 2);
      if (endIdx < 0) { i = n; break; }
      if (isBanner) {
        emit(src.slice(i, endIdx + 2), 'banner');
        prevType = 'banner';
        prevVal = '*/';
      } else if (!atLineStart) {
        // Preserve token separation if comment sat between identifiers
        pendingSpace = true;
      }
      i = endIdx + 2;
      continue;
    }

    // Strings
    if (ch === '\'' || ch === '"') {
      emit(readString(ch), 'str');
      prevType = 'str';
      prevVal = ch;
      continue;
    }

    // Template literal
    if (ch === '`') {
      const chunk = readTemplateChunk(false);
      emit(chunk.text, 'str');
      if (chunk.openedExpr) {
        tplBraceStack.push(1);
        prevType = 'punct';
        prevVal = '{';
      } else {
        prevType = 'str';
        prevVal = '`';
      }
      continue;
    }

    // Parens (track if/while/for/with for regex vs division after ')')
    if (ch === '(') {
      ctrlParenStack.push(prevType === 'ident' && CTRL_PAREN_KEYWORDS.has(prevVal));
      emit(ch, 'punct');
      prevType = 'punct';
      prevVal = '(';
      i++;
      continue;
    }
    if (ch === ')') {
      const isCtrl = ctrlParenStack.length > 0 ? ctrlParenStack.pop() : false;
      emit(ch, 'punct');
      prevType = isCtrl ? 'ctrl_rparen' : 'punct';
      prevVal = ')';
      i++;
      continue;
    }

    // Braces (track template `${...}` nesting)
    if (ch === '{') {
      if (tplBraceStack.length > 0) tplBraceStack[tplBraceStack.length - 1]++;
      emit(ch, 'punct');
      prevType = 'punct';
      prevVal = '{';
      i++;
      continue;
    }
    if (ch === '}') {
      if (tplBraceStack.length > 0) {
        tplBraceStack[tplBraceStack.length - 1]--;
        if (tplBraceStack[tplBraceStack.length - 1] === 0) {
          tplBraceStack.pop();
          i++; // skip '}'
          emit('}', 'punct');
          const chunk = readTemplateChunk(true);
          if (chunk.text) {
            parts.push(chunk.text);
            atLineStart = chunk.text.endsWith('\n');
          }
          if (chunk.openedExpr) {
            tplBraceStack.push(1);
            prevType = 'punct';
            prevVal = '{';
          } else {
            prevType = 'str';
            prevVal = '`';
          }
          continue;
        }
      }
      emit(ch, 'punct');
      prevType = 'punct';
      prevVal = '}';
      i++;
      continue;
    }

    // Regex literal vs division operator
    if (ch === '/' && canStartRegex(prevType, prevVal)) {
      emit(readRegex(), 'regex');
      prevType = 'regex';
      prevVal = '/';
      continue;
    }

    // Identifiers / keywords
    if (isIdentStart(ch)) {
      const start = i;
      i++;
      while (i < n && isIdentChar(src[i])) i++;
      const word = src.slice(start, i);
      emit(word, 'ident');
      prevType = 'ident';
      prevVal = word;
      continue;
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      const start = i;
      i++;
      while (i < n && /[0-9a-fA-FxXoObBn._eE]/.test(src[i])) {
        if ((src[i] === 'e' || src[i] === 'E') && (src[i + 1] === '+' || src[i + 1] === '-')) i += 2;
        else i++;
      }
      const num = src.slice(start, i);
      emit(num, 'num');
      prevType = 'num';
      prevVal = num;
      continue;
    }

    // Multi-char ++ / -- matter for regex vs division
    if ((ch === '+' && src[i + 1] === '+') || (ch === '-' && src[i + 1] === '-')) {
      const op = ch + ch;
      emit(op, 'punct');
      prevType = 'punct';
      prevVal = op;
      i += 2;
      continue;
    }

    emit(ch, 'punct');
    prevType = 'punct';
    prevVal = ch;
    i++;
  }

  return parts.join('').trim();
}

const htmlPath = path.join(process.cwd(), 'index.html');
const original = fs.readFileSync(htmlPath, 'utf8');

const bodyStart = original.indexOf('<body');
const mainOpenIdx = bodyStart >= 0 ? original.indexOf('<script>', bodyStart) : -1;
const bodyCloseIdx = original.lastIndexOf('</body>');
const mainCloseIdx = (mainOpenIdx >= 0 && bodyCloseIdx > mainOpenIdx)
  ? original.lastIndexOf('</script>', bodyCloseIdx)
  : -1;

let optimised;
if (mainOpenIdx >= 0 && mainCloseIdx > mainOpenIdx) {
  const mainOpenEnd = mainOpenIdx + '<script>'.length;
  const prefix = original.slice(0, mainOpenEnd);
  const rawJs = original.slice(mainOpenEnd, mainCloseIdx);
  const suffix = original.slice(mainCloseIdx);

  let cleanPrefix = prefix.replace(/<style([^>]*)>([\s\S]*?)<\/style>/g, (_m, attrs, css) => {
    const cleanCss = css
      .replace(/\/\*(?!!)[\s\S]*?\*\//g, '')
      .replace(/\n\s+/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
    return `<style${attrs}>${cleanCss}</style>`;
  });
  cleanPrefix = cleanPrefix.replace(/<!--(?!\s*\[)[\s\S]*?-->/g, '');

  const minJs = minifyJsSafe(rawJs);
  // Safety verification before emitting
  new vm.Script(minJs, { filename: 'index.html:minified-main' });
  optimised = cleanPrefix + '\n' + minJs + '\n' + suffix;
} else {
  console.error('Could not locate main inline <script> block in index.html.');
  process.exit(1);
}

fs.writeFileSync(htmlPath, optimised, 'utf8');
const swPath = path.join(process.cwd(), 'sw.js');
const swHash = createHash('sha256').update(optimised).digest('hex').slice(0, 8);
let swStamped = false;
const swRe = /const CACHE_NAME = '(pulseplan-v\d+\.\d+\.\d+-secure-icons)(?:-[a-f0-9]{8})?';/;
if (fs.existsSync(swPath)) {
  const swSrc = fs.readFileSync(swPath, 'utf8');
  if (!swRe.test(swSrc)) {
    console.error('Could not locate CACHE_NAME pattern in sw.js to stamp hash.');
    process.exit(1);
  }
  const nextSw = swSrc.replace(swRe, `const CACHE_NAME = '$1-${swHash}';`);
  if (nextSw !== swSrc) {
    fs.writeFileSync(swPath, nextSw, 'utf8');
  }
  swStamped = true;
}
const savedKb = ((original.length - optimised.length) / 1024).toFixed(1);
console.log(`Optimised index.html: ${(original.length / 1024).toFixed(1)} KB -> ${(optimised.length / 1024).toFixed(1)} KB (saved ${savedKb} KB)${swStamped ? ` [SW #${swHash}]` : ''}.`);
