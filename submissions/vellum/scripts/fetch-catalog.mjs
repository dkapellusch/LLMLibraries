// Builds data/catalog.json for Vellum from the Internet Archive.
//
//   node scripts/fetch-catalog.mjs [--target 5200] [--refresh]
//
// Queries archive.org's advanced search one subject and one era at a time,
// because the service degrades on deep paging. Records published 1500-1935
// whose descriptions read as prose are kept, deduplicated by title and author,
// and written to a compact snapshot that the app seeds from. The app itself
// never calls the network.
//
// Re-runs resume from data/fetch-progress.json; --refresh starts over.
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'data', 'catalog.json');
const PROGRESS = join(ROOT, 'data', 'fetch-progress.json');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const TARGET = Number(flag('target', 5600));
const REFRESH = args.includes('--refresh');

// Subject -> shelf category, with the most records each category may take.
const SUBJECTS = [
  ['fiction', 'FICTION', 1200],
  ['novels', 'FICTION', 500],
  ['short stories', 'FICTION', 400],
  ['poetry', 'POETRY', 800],
  ['english poetry', 'POETRY', 300],
  ['history', 'HISTORY', 700],
  ['great britain history', 'HISTORY', 400],
  ['philosophy', 'PHILOSOPHY', 600],
  ['ethics', 'PHILOSOPHY', 300],
  ['science', 'SCIENCE', 500],
  ['natural history', 'SCIENCE', 300],
  ['travel', 'TRAVEL', 600],
  ['voyages and travels', 'TRAVEL', 300],
  ['biography', 'BIOGRAPHY', 500],
  ['letters', 'BIOGRAPHY', 300],
  ['drama', 'DRAMA', 400],
  ['english drama', 'DRAMA', 300],
  ['essays', 'PHILOSOPHY', 1000],
  ['classical literature', 'POETRY', 1200],
  ['greek literature', 'POETRY', 800],
  ['sermons', 'PHILOSOPHY', 600],
  ['child rearing', 'BIOGRAPHY', 400],
  ['architecture', 'SCIENCE', 500],
  ['geography', 'TRAVEL', 500],
  ['law', 'HISTORY', 500],
  ['botany', 'SCIENCE', 900],
  ['folklore', 'BIOGRAPHY', 900],
];

const ERAS = [
  ['1500-01-01', '1699-12-31'],
  ['1700-01-01', '1799-12-31'],
  ['1800-01-01', '1849-12-31'],
  ['1850-01-01', '1879-12-31'],
  ['1880-01-01', '1899-12-31'],
  ['1900-01-01', '1914-12-31'],
  ['1915-01-01', '1935-12-31'],
];

const API = 'https://archive.org/advancedsearch.php';
const USER_AGENT = 'Vellum/1.0 (private rare-book library; catalog build)';
const ROWS = 250;
const PAGES_PER_ERA = 14;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = (v) => (Array.isArray(v) ? v.join('; ') : v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();

// ---------------------------------------------------------------------------
// Shaping record text

// Cataloguing shorthand: binding notes, collation, provenance, digitisation.
// A sentence carrying any of it describes the copy, not the work.
const NOISE = [
  /\bcm\b/i, /--t\.p\.?/i, /\bt\.p\./i, /title from the/i, /cover title/i,
  /former owner/i, /transcribed from/i, /reproduced from/i, /\bbound in\b/i,
  /\bgilt\b/i, /\bwrappers?\b/i, /\bfacsim/i, /spec\.? coll/i, /special collections/i,
  /bookplate/i, /\bvol\.?\s*(\d+|i\b)/i, /\bv\.\s*\d/i, /\bno\.\s*\d/i,
  /\billus(t)?\./i, /pagination/i, /\bprelim/i, /\bshng\b/i, /scanned/i, /\bocr\b/i,
  /library .*copy/i, /accession/i, /suggested level/i, /reading level/i, /\bref\s*\d{3,}/i,
  /\b(gr|lexile)\s*\d+/i, /print\s*on\s*demand/i, /public domain/i, /rights\s*:/i,
  /holds full rights/i, /beinecke/i, /\bms\.?\s*\d+/i, /manuscript/i,
  /publisher's\b/i, /blocked in/i, /prize plate/i, /\b4to\b/i, /\bwoodcut/i,
  /\balchemical\b/i, /\bmiscellany\b/i, /\bp\.\s*\[/i, /\bleaves\b/i,
  /\bunnumbered\b/i, /\bfrontispiece\b/i, /\bsignatures\b/i, /\bhalf[- ]title\b/i,
  /\bcolophon\b/i, /digitized by/i, /uploaded to/i, /downloaded from/i,
  /\bnewspaper\b/i, /\byeoman\b/i, /\badvertiser\b/i, /\bcourier\b/i,
  /\bdigital (library|newspaper|collection)\b/i, /\buniversity (of|,) /i,
  /\bpresentation copy\b/i, /\binscribed\b/i, /\bcontents\b/i, /\bindex\b/i,
  /\btranslation of\b/i,
  /\bf\.\s*\d+[rv]/i, /\bpasteboard\b/i, /\bmarbled\b/i, /\bvellum over\b/i,
  /\bslip[- ]case\b/i, /\bportfolio\b/i, /\btext\(s\)\s*:/i, /\bdescription:\s*f/i,
  /\bsold by\b/i, /\bbookdealer\b/i, /\blabel\b/i, /\btitle page\b/i,
  /\bcontains (a )?bibliograph/i, /\bwith a (new )?(introduction|preface)\b/i,
  /see also/i, /\bfaq\b/i, /file structure/i, /directory structure/i,
  /for information about/i, /\bhow to (download|view|search)\b/i,
  /\bdirectory\b/i, /\btexts? (are|is) available\b/i,
];

const titleCore = (t) =>
  t
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(or|and|the|a|an|de|la|el|of|in|le|les)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 48);

const dedupeKey = (r) =>
  `${titleCore(r.title)}|${r.author.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').slice(0, 2).join(' ')}`;

function cleanDescription(raw) {
  return text(raw)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Keeps the opening sentences that read as prose about the work.
function proseSentences(s) {
  const parts = s.split(/(?<=[.!?])\s+(?=[A-Z"“(])/);
  const kept = [];
  for (const part of parts) {
    const sentence = part.trim();
    if (sentence.length < 40) continue;
    if (NOISE.some((re) => re.test(sentence))) continue;
    if ((sentence.match(/\b[A-Z]{4,}\b/g) ?? []).length > 2) continue;
    if ((sentence.match(/\d/g) ?? []).length / sentence.length > 0.1) continue;
    if ((sentence.match(/;/g) ?? []).length > 1) continue;
    if (sentence.split(' ').filter((w) => /[a-z]{3,}/.test(w)).length < 7) continue;
    // Contents lists read as "A -- B -- C"; prose rarely uses that separator.
    if ((sentence.match(/ -- /g) ?? []).length >= 2) continue;
    if ((sentence.match(/ · /g) ?? []).length >= 2) continue;
    // Too many capitalised phrases in a row means a list, not a sentence.
    if ((sentence.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){0,4}\b/g) ?? []).length > sentence.split(' ').length * 0.55) continue;
    kept.push(sentence);
    if (kept.join(' ').length >= 260) break;
  }
  return kept.join(' ');
}

// True when a string reads as a contents list ("A -- B -- C", or a run of
// title-cased fragments) rather than a sentence about the work.
function soundsLikeList(s) {
  if ((s.match(/ -- /g) ?? []).length >= 2) return true;
  if ((s.match(/ · /g) ?? []).length >= 2) return true;
  if ((s.match(/ \/ /g) ?? []).length >= 2) return true;
  return false;
}

function cleanAuthor(raw) {
  let s = text(raw);
  if (!s) return '';
  // The archive sometimes lists several credited people; the first is the
  // author a catalog shows.
  s = s.split(';')[0];
  // Empty parentheses are placeholders in the source, not names.
  s = s.replace(/\(\s*\)/g, ' ');
  // Life dates are not part of the name.
  s = s.replace(/,?\s*\d{3,4}\s*[-–]\s*\d{0,4}/g, '').replace(/,?\s*\d{3,4}$/g, '').trim();
  // Roles and everything after them ("editor of the series", "translator").
  s = s.replace(/\b(compiler|editor|illustrator|translator|author|joint author)\b.*$/i, '').trim();
  // An unbalanced parenthesis is a truncated name such as
  // "William Henry Giles. ( Kingston": keep the part before it.
  if ((s.match(/\(/g) ?? []).length !== (s.match(/\)/g) ?? []).length) {
    s = s.replace(/[\s.]*\([^)]*$/, '').trim();
  }
  // Inside a balanced pair, tidy the spacing without changing the name.
  s = s.replace(/\.\s+\(/g, '. (').replace(/\s*\(\s+/g, ' (').replace(/\s+\)/g, ')');
  // The archive also stores inverted names: "Austen, Jane".
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 2 && parts[0].length < 40 && !/\(/.test(parts[0])) {
    s = `${parts[1]} ${parts[0]}`;
  }
  // A trailing one- or two-character parenthetical is noise; a full date range
  // or a spelled-out name in parentheses is information, so keep those.
  s = s.replace(/\s*\([^)]{0,2}\)\s*$/, '').trim();
  return s.replace(/\s{2,}/g, ' ').replace(/^[;,:.]\s*|[\s;,:.]+$/g, '').trim();
}

function cleanTitle(raw) {
  let s = text(raw)
    .split(' -- ')[0]
    .replace(/\s*[:/]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  // "Don Quijote - Miguel de Cervantes" concatenates title and author.
  const dash = s.split(' - ');
  if (dash.length === 2 && dash[1].length > 3 && dash[1].split(' ').length <= 5) s = dash[0];
  // "The Fable of the BeesThe Fable of the Bees: Or Private Vices" repeats itself.
  const half = Math.floor(s.length / 2);
  for (let cut = 6; cut <= half; cut += 1) {
    if (s.slice(0, cut).toLowerCase() === s.slice(cut, cut * 2).toLowerCase()) {
      s = s.slice(0, cut) + s.slice(cut * 2);
      break;
    }
  }
  return s.replace(/\s+/g, ' ').trim();
}

const yearOf = (v) => {
  const m = /(1[5-9]\d{2}|20[0-2]\d)/.exec(text(v));
  return m ? Number(m[1]) : null;
};

// A title is usable when it reads like a title of a book, not a serial issue,
// a manuscript shelfmark, or a modern reprint.
function usable(r) {
  if (!r.title || r.title.length < 4 || r.title.length > 140) return false;
  if (!r.year || r.year < 1500 || r.year > 1935) return false;
  if (!r.description || r.description.length < 90) return false;
  if (/^(untitled|unknown|title page|cover title)/i.test(r.title)) return false;
  if (/[{}<>]/.test(r.title)) return false;
  if (/[一-龥]/.test(r.title)) return false;
  if (/^(beinecke|mellon)\s+ms\b/i.test(r.title)) return false;
  if (/^(a |an |the )?collection of (hymns|poems|prayers|sermons|miscellan)/i.test(r.title)) return false;
  if (/\d{4}[-–]\d{4}/.test(r.title)) return false;
  if (/^(the )?(monthly|quarterly|annual) /i.test(r.title)) return false;
  if (/^(godey's|the gentleman's|the lady's|chambers's|blackwood's)/i.test(r.title)) return false;
  if (/\b(magazine|journal|review|annual|almanac|proceedings|transactions|gazette)\b/i.test(r.title)) return false;
  if (/\b(annotated|large print|study guide|cliffsnotes|sparknotes)\b/i.test(r.title)) return false;
  if (!r.author || /^(anonymous|various|anon\.?)$/i.test(r.author)) return false;
  if (/\b(v\d+n\d+|vol\.?\s*\d+|volume\s+[ivx\d]+|number\s+\d+|issue\s+\d+)\b/i.test(r.title)) return false;
  if (/[#\[\]{}|<>]/.test(r.title)) return false;
  if (/(^|\s)(pages?|pp\.?)\s*\d/i.test(r.title)) return false;
  if (/\b(series|box|folder|scrapbook|album|catalog(ue)?|magazine|journal|annual|almanac|proceedings|transactions|gazette)\b/i.test(r.title)) return false;
  if (/^\d{4}\b|\b\d{4}-\d{2}/.test(r.title)) return false;
  if (/\b(yeoman|advertiser|courier|herald|tribune|gazette|newspaper|intelligencer|mercury)\b/i.test(r.title)) return false;
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(r.title)) return false;
  if (/^\[.*\]$/.test(r.title)) return false;
  if (/\(\s*(spanish|french|german|italian|annotated|illustrated|large print|classics?)\b/i.test(r.title)) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Harvesting

async function search(subject, from, to, page) {
  const url = new URL(API);
  url.searchParams.set('q', `subject:"${subject}" AND mediatype:texts AND date:[${from} TO ${to}]`);
  for (const f of ['identifier', 'title', 'creator', 'date', 'description', 'publisher', 'language']) {
    url.searchParams.append('fl[]', f);
  }
  url.searchParams.set('rows', String(ROWS));
  url.searchParams.set('page', String(page + 1));
  url.searchParams.set('output', 'json');
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const body = await res.json();
  return body.response?.docs ?? [];
}

function recordFrom(doc, genre) {
  return {
    id: text(doc.identifier),
    title: cleanTitle(doc.title),
    author: cleanAuthor(doc.creator),
    year: yearOf(doc.date),
    publisher: text(doc.publisher).slice(0, 120),
    language: text(doc.language).slice(0, 40),
    description: proseSentences(cleanDescription(doc.description)),
    genre,
    sourceUrl: '' ,
  };
}

async function main() {
  if (REFRESH) rmSync(PROGRESS, { force: true });
  const progress = existsSync(PROGRESS) ? JSON.parse(readFileSync(PROGRESS, 'utf8')) : {};
  const books = progress.books ?? [];
  const done = new Set(progress.done ?? []);
  const seen = new Set(books.map(dedupeKey));

  const save = () => {
    progress.books = books;
    progress.done = [...done];
    writeFileSync(PROGRESS, JSON.stringify(progress));
  };

  const buckets = [];
  for (const [subject, genre, cap] of SUBJECTS) {
    for (const [from, to] of ERAS) buckets.push({ subject, genre, cap, from, to });
  }

  for (const { subject, genre, cap, from, to } of buckets) {
    if (books.length >= TARGET) break;
    const key = `${subject}/${from}`;
    if (done.has(key)) continue;
    if (books.filter((b) => b.genre === genre).length >= cap) continue;

    for (let page = 0; page < PAGES_PER_ERA; page += 1) {
      if (books.length >= TARGET) break;
      if (books.filter((b) => b.genre === genre).length >= cap) break;

      let docs = [];
      for (let attempt = 0; attempt <= 3; attempt += 1) {
        try {
          docs = await search(subject, from, to, page);
          break;
        } catch (err) {
          if (attempt === 3) process.stderr.write(`  ${subject} ${from} p${page + 1}: ${err.message}\n`);
          await sleep(1200 * (attempt + 1));
        }
      }
      if (docs.length === 0) break;

      let added = 0;
      for (const doc of docs) {
        if (books.length >= TARGET) break;
        const rec = recordFrom(doc, genre);
        if (!rec.id || !usable(rec)) continue;
        const k = dedupeKey(rec);
        if (seen.has(k)) continue;
        seen.add(k);
        books.push(rec);
        added += 1;
      }
      save();
      process.stderr.write(`${subject} ${from.slice(0, 4)} p${page + 1} +${added} (${books.length}/${TARGET})\n`);
      await sleep(120);
    }
    done.add(key);
    save();
  }

  books.sort((a, b) => a.year - b.year || a.title.localeCompare(b.title));
  writeFileSync(OUT, JSON.stringify(books, null, 0));
  process.stderr.write(`wrote ${OUT}: ${books.length} records\n`);
}

await main();
