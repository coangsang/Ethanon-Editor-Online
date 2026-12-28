import type { CharacterObject } from '../types';

type Value = CharacterObject['properties'][string];

/** Removes comments; a line that holds only a comment goes away entirely. */
function dropComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*(?:\r?\n|$)/gm, '')
    .replace(/[ \t]*\/\/.*$/gm, '');
}

function formatValue(key: string, value: Value): string {
  if (typeof value !== 'string') return String(value);
  const text = value.trim();
  // The format has no way to escape these: they end the block or start a comment.
  if (/[{}\r\n]|\/\/|\/\*|\\$/.test(text)) {
    throw new Error(`"${key}" cannot contain { } // /* or end with \\.`);
  }
  return text.replace(/;/g, '\\;');
}

/** An empty text is saved like an unset property: no file of the game has empty values. */
const isUnset = (value: Value | undefined): value is undefined =>
  value === undefined || (typeof value === 'string' && value.trim() === '');

const formatLine = (key: string, value: Value) => `\t${key} = ${formatValue(key, value)};`;

function patchBody(body: string, before: CharacterObject['properties'], after: CharacterObject['properties'], newline: string) {
  let result = body;
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const value = after[key];
    if (value === before[key]) continue;
    // Some files repeat a property; every occurrence is changed, so it does not matter which one the game reads.
    const assignment = `(?<![a-zA-Z0-9_])${key}[ \\t]*=[ \\t]*`;
    const content = '(?:\\\\;|[^;\\r\\n])*';
    if (isUnset(value)) {
      result = result
        .replace(new RegExp(`^[ \\t]*${assignment}${content};?[ \\t]*(?:\\r?\\n|$)`, 'gm'), '')
        .replace(new RegExp(`${assignment}${content};?`, 'g'), '');
      continue;
    }
    let found = false;
    const text = formatValue(key, value);
    result = result.replace(new RegExp(`(${assignment})${content};?`, 'g'), (_match, start: string) => {
      found = true;
      return `${start}${text};`;
    });
    if (!found) result = `${result.trimEnd()}${newline}${formatLine(key, value)}${newline}`;
  }
  return result;
}

/**
 * Text of a `.character` file with the edits made between `before` and `after` applied to `source`.
 * Only changed values are rewritten, because parsing loses how a value was written (`5.0`). Text
 * outside the blocks, such as the `EOF____` that ends every file, stays. Comments are not kept.
 */
export function serializeCharacter(source: string, before: CharacterObject[], after: CharacterObject[]): string {
  const newline = source.includes('\r\n') ? '\r\n' : '\n';
  const find = (objects: CharacterObject[], name: string) => objects.find(object => object.name === name)?.properties;
  const present = new Set<string>();

  const text = dropComments(source).replace(
    /([a-zA-Z0-9_]+)(\s*\{)([^}]*)\}(\s*)/g,
    (match: string, name: string, open: string, body: string, gap: string) => {
      present.add(name);
      const original = find(before, name);
      const edited = find(after, name);
      if (original && !edited) return '';
      if (!original || !edited || original === edited) return match;
      return `${name}${open}${patchBody(body, original, edited, newline)}}${gap}`;
    },
  );

  const added = after.filter(object => !present.has(object.name)).map(object => [
    object.name,
    '{',
    ...Object.entries(object.properties).filter(([, value]) => !isUnset(value)).map(([key, value]) => formatLine(key, value)),
    '}',
  ].join(newline));
  if (added.length === 0) return text;
  const end = text.lastIndexOf('}') + 1;
  const head = text.slice(0, end);
  return [...(head ? [head] : []), ...added].join(newline + newline) + text.slice(end);
}
