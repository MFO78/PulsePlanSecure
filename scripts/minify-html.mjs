#!/usr/bin/env node
/**
 * Safe zero-dependency whitespace/comment optimiser for compiled index.html.
 * Strips CSS block comments (preserving `/*! ...` banner comments) inside <style> blocks,
 * trims leading indentation without altering JavaScript string literals or template strings,
 * and keeps sw.js CACHE_NAME synced with the optimised index.html hash.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const htmlPath = path.join(process.cwd(), 'index.html');
const original = fs.readFileSync(htmlPath, 'utf8');

let optimised = original.replace(/<style([^>]*)>([\s\S]*?)<\/style>/g, (m, attrs, css, offset, str) => {
  const before = str.slice(0, offset);
  const lastScriptOpen = before.lastIndexOf('<script');
  const lastScriptClose = before.lastIndexOf('</script>');
  if (lastScriptOpen > lastScriptClose) return m;
  const cleanCss = css
    .replace(/\/\*(?!!)[\s\S]*?\*\//g, '')
    .replace(/\n\s+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
  return `<style${attrs}>${cleanCss}</style>`;
});

optimised = optimised.replace(/<!--(?!\s*\[)[\s\S]*?-->/g, (m, offset, str) => {
  const before = str.slice(0, offset);
  const lastScriptOpen = before.lastIndexOf('<script');
  const lastScriptClose = before.lastIndexOf('</script>');
  if (lastScriptOpen > lastScriptClose) return m;
  return '';
});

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
