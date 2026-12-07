// Downloads every Pokémon TCG set and card (with TCGplayer and Cardmarket prices) into ./data
// so the shop and album can browse the full catalogue without hitting the API's daily limit.
//
//   npm run catalog              download every set
//   npm run catalog -- sv3pt5    download only the listed set ids (refresh one set's prices)
//
// Free. Without a key the Pokémon TCG API allows about 30 requests a minute, so a full download
// takes roughly 8 to 10 minutes. With a free key (POKEMONTCG_API_KEY in .env) it takes about 1 minute.
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const API = process.env.POKEMONTCG_API_BASE || 'https://api.pokemontcg.io/v2';
const KEY = process.env.POKEMONTCG_API_KEY || '';
const GAP = KEY ? 250 : 2100; // stay under the free rate limit
const SELECT = 'id,name,number,rarity,images,tcgplayer,cardmarket,set,supertype,types';
const DATA = join(ROOT, 'data');
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path, tries = 4) {
  for (let i = 1; ; i++) {
    const res = await fetch(API + path, { headers: KEY ? { 'X-Api-Key': KEY } : {} }).catch(e => ({ ok: false, status: 0, err: e }));
    if (res.ok) return res.json();
    if (i >= tries) throw new Error(`${path} failed (${res.status || res.err?.message})`);
    const wait = res.status === 429 ? 60000 : 5000 * i;
    console.log(`  ${res.status === 429 ? 'Rate limited' : 'Request failed'}, retrying in ${wait / 1000}s…`);
    await sleep(wait);
  }
}

// keep files small: only the fields the site uses
const slimSet = s => ({ id: s.id, name: s.name, series: s.series, printedTotal: s.printedTotal, total: s.total, releaseDate: s.releaseDate, images: s.images });
const slimCard = c => ({
  id: c.id, name: c.name, number: c.number, rarity: c.rarity, supertype: c.supertype, types: c.types, images: c.images,
  set: { id: c.set.id, name: c.set.name, series: c.set.series, printedTotal: c.set.printedTotal, total: c.set.total, releaseDate: c.set.releaseDate, images: c.set.images },
  tcgplayer: c.tcgplayer ? { url: c.tcgplayer.url, updatedAt: c.tcgplayer.updatedAt, prices: c.tcgplayer.prices } : undefined,
  cardmarket: c.cardmarket ? { url: c.cardmarket.url, updatedAt: c.cardmarket.updatedAt,
    prices: { trendPrice: c.cardmarket.prices?.trendPrice, averageSellPrice: c.cardmarket.prices?.averageSellPrice, lowPrice: c.cardmarket.prices?.lowPrice } } : undefined,
});

async function main() {
  const only = process.argv.slice(2);
  await mkdir(join(DATA, 'cards'), { recursive: true });
  console.log(`Pokémon TCG API ${KEY ? 'with your API key' : 'without a key (slower; add POKEMONTCG_API_KEY to .env to speed up)'}`);

  const setsJson = await get('/sets?orderBy=-releaseDate&pageSize=250');
  const sets = setsJson.data.map(slimSet);
  const builtAt = new Date().toISOString();
  await writeFile(join(DATA, 'sets.json'), JSON.stringify({ builtAt, data: sets }));
  console.log(`Saved ${sets.length} sets.`);

  const todo = only.length ? sets.filter(s => only.includes(s.id)) : sets;
  if (only.length && todo.length !== only.length) console.log(`Unknown set id(s): ${only.filter(id => !sets.some(s => s.id === id)).join(', ')}`);
  let cardsTotal = 0, failed = [];
  for (const [i, s] of todo.entries()) {
    try {
      let page = 1, all = [];
      for (;;) {
        await sleep(GAP);
        const j = await get(`/cards?q=${encodeURIComponent('set.id:' + s.id)}&pageSize=250&page=${page}&select=${SELECT}`);
        all = all.concat(j.data);
        if (all.length >= j.totalCount || !j.data.length) break;
        page++;
      }
      await writeFile(join(DATA, 'cards', s.id + '.json'), JSON.stringify({ builtAt, data: all.map(slimCard) }));
      cardsTotal += all.length;
      console.log(`[${String(i + 1).padStart(3)}/${todo.length}] ${s.name}: ${all.length} cards`);
    } catch (e) {
      failed.push(s.id);
      console.log(`[${String(i + 1).padStart(3)}/${todo.length}] ${s.name}: FAILED (${e.message})`);
    }
  }
  console.log(`\nDone: ${cardsTotal} cards from ${todo.length - failed.length} sets saved to ./data`);
  if (failed.length) console.log(`Re-run for the sets that failed:  npm run catalog -- ${failed.join(' ')}`);
}
main().catch(e => { console.error(e.message); process.exit(1); });
