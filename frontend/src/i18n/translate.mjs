// Translates the app's words with Sarvam's Mayura:  node src/i18n/translate.mjs [--check hi-IN]
//
// words.json has every phrase as the app shows it, and what to ask Mayura for: "Fat" alone comes
// back as obesity, "Dietary fat" does not. The answers are kept in one file for each language and
// ship with the app, so a screen never waits for a translation and works offline. Only phrases
// that are new are asked for; to ask again, delete them from the language's file.
// --check translates a language back into English beside the original, to look for mistakes.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const here = new URL('./', import.meta.url);
const LANGUAGES = ['hi-IN', 'bn-IN', 'gu-IN', 'kn-IN', 'ml-IN', 'mr-IN', 'od-IN', 'pa-IN', 'ta-IN', 'te-IN'];
const key = process.env.SARVAM_API_KEY ?? /^SARVAM_API_KEY=["']?([^"'\r\n]+)/m.exec(readFileSync(new URL('../../../server/.env', here), 'utf8'))?.[1];
const read = name => (existsSync(new URL(name, here)) ? JSON.parse(readFileSync(new URL(name, here), 'utf8')) : {});
const words = read('words.json');
/** Mistakes found when the translations were checked: these win over Mayura's. */
const corrections = read('corrections.json');
/** The letters each language is written in. An answer partly in another Indian script is not used. */
const SCRIPT = { hi: 'Devanagari', mr: 'Devanagari', bn: 'Bengali', gu: 'Gujarati', kn: 'Kannada', ml: 'Malayalam', od: 'Oriya', pa: 'Gurmukhi', ta: 'Tamil', te: 'Telugu' };
const wrongScript = (text, to) => [...new Set(Object.values(SCRIPT))].some(script => script !== SCRIPT[to.slice(0, 2)] && new RegExp(`\\p{L}(?<=\\p{Script=${script}})`, 'u').test(text));
/** Stand in for the numbers of a phrase ("Goal # kcal") while it is translated. */
const SAMPLES = ['41', '52', '63'];

async function mayura(input, from, to, tries = 5) {
  const response = await fetch('https://api.sarvam.ai/translate', {
    method: 'POST',
    headers: { 'api-subscription-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input, source_language_code: from, target_language_code: to, model: 'mayura:v1', mode: 'formal' }),
  });
  if (response.ok) return (await response.json()).translated_text.trim();
  if (tries > 1 && (response.status === 429 || response.status >= 500)) {
    await new Promise(resolve => setTimeout(resolve, 2000 * (6 - tries)));
    return mayura(input, from, to, tries - 1);
  }
  throw new Error(`Mayura answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
}

/** Mayura takes about 60 requests a minute. */
const EVERY_MS = 1100;
/** Runs a job for every entry, starting one a second. */
async function each(entries, job) {
  const running = [];
  for (const entry of entries) {
    running.push(job(entry).catch(err => console.log(`Failed: ${entry.join(' ')}: ${err.message}`)));
    await new Promise(resolve => setTimeout(resolve, EVERY_MS));
  }
  await Promise.all(running);
}

const check = process.argv.indexOf('--check');
if (check > 0) {
  const to = process.argv[check + 1];
  const lines = [];
  await each(Object.entries(read(`${to}.json`)), async ([phrase, translated]) => lines.push(`${phrase}  →  ${translated}  →  ${await mayura(translated, to, 'en-IN')}`));
  console.log(lines.sort().join('\n'));
} else {
  const done = Object.fromEntries(LANGUAGES.map(to => [to, read(`${to}.json`)]));
  for (const to of LANGUAGES) for (const [w, text] of Object.entries(done[to])) if (wrongScript(text, to)) delete done[to][w];
  const missing = LANGUAGES.flatMap(to => Object.keys(words).filter(w => !done[to][w]).map(w => [to, w]));
  await each(missing, async ([to, phrase]) => {
    let n = 0;
    let text = await mayura(words[phrase].replace(/#/g, () => SAMPLES[n++]), 'en-IN', to);
    // An answer that lost its number, or is partly in another script, is not used: the phrase stays in English.
    if (wrongScript(text, to)) return console.log(`Left out: ${to} ${phrase} (${text})`);
    if (SAMPLES.slice(0, n).some(sample => !text.includes(sample))) return console.log(`Left out: ${to} ${phrase} (${text})`);
    for (const sample of SAMPLES.slice(0, n)) text = text.replace(sample, '#');
    // A label has no full stop, even when Mayura makes it a sentence, and keeps its "…".
    if (!/[.!?]$/.test(phrase)) text = text.replace(/[.।]+$/, '');
    if (phrase.endsWith('…')) text += '…';
    done[to][phrase] = text;
  });
  for (const to of LANGUAGES) {
    const inOrder = Object.fromEntries(Object.keys(words).filter(w => corrections[to]?.[w] ?? done[to][w]).map(w => [w, corrections[to]?.[w] ?? done[to][w]]));
    writeFileSync(new URL(`${to}.json`, here), `${JSON.stringify(inOrder, null, 2)}\n`);
  }
  console.log(`${missing.length} phrases asked for`);
}
