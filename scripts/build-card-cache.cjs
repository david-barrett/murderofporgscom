// scripts/build-card-cache.cjs
const fs = require('fs');
const path = require('path');

const PREVIEW_SETS = ['SKY'];

// Used by `npm run build`: if the download fails, build with the committed cache.
const ALLOW_STALE = process.argv.includes('--allow-stale');

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  return response.json();
}

async function fetchCards(url) {
  const json = await fetchJson(url);
  return Array.isArray(json) ? json : (json.data || json.cards || []);
}

function parseReleaseDateToIso(rawDate) {
  if (!rawDate || typeof rawDate !== 'string') return '';
  const parts = rawDate.trim().split('/');
  if (parts.length !== 3) return '';
  const [month, day, year] = parts;
  const fullYear = year.length === 2 ? `20${year}` : year;
  return `${fullYear}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

async function buildSetsCache(dir) {
  try {
    const setsArray = await fetchJson('https://api.swu-db.com/sets');
    if (!Array.isArray(setsArray)) return;

    const setsMap = {};
    for (const s of setsArray) {
      if (!s?.setId) continue;
      const code = String(s.setId).toUpperCase();
      setsMap[code] = {
        label: s.fullName || code,
        releaseDate: s.releaseDate || '',
        dateLegal: parseReleaseDateToIso(s.releaseDate),
        isBaseSet: Boolean(s.isBaseSet),
        parentSetId: s.parentSetId ? String(s.parentSetId).toUpperCase() : null,
        numberCards: Number(s.numberCards ?? 0),
      };
    }

    fs.writeFileSync(path.join(dir, 'sets-cache.json'), JSON.stringify(setsMap, null, 2));
    console.log(`Successfully cached ${Object.keys(setsMap).length} sets to src/data/sets-cache.json`);
  } catch (err) {
    console.warn("Warning: Failed to fetch /sets metadata:", err.message);
  }
}

async function buildCache() {
  console.log("Fetching full card database from SWUDB API...");
  const dir = path.join(__dirname, '../src/data');
  const cachePath = path.join(dir, 'card-cache.json');
  try {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    await buildSetsCache(dir);

    const cardsArray = await fetchCards('https://api.swu-db.com/cards/search?q=*');

    const failedPreviewSets = new Set();
    for (const setCode of PREVIEW_SETS) {
      const previewUrl = `https://api.swu-db.com/cards/search?q=set:${setCode}&format=json&order=setnumber`;
      try {
        const previewCards = await fetchCards(previewUrl);
        console.log(`Fetched ${previewCards.length} preview cards for set ${setCode}`);
        cardsArray.push(...previewCards);
      } catch (previewErr) {
        console.warn(`Warning: Failed to fetch preview set ${setCode}:`, previewErr.message);
        failedPreviewSets.add(setCode);
      }
    }

    if (cardsArray.length === 0) {
      console.warn("Warning: No cards found from SWUDB API.");
      return;
    }

    const cacheMap = {};
    if (failedPreviewSets.size > 0 && fs.existsSync(cachePath)) {
      // Keep the preview cards we already have rather than dropping them.
      const existing = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      for (const [key, card] of Object.entries(existing)) {
        if (failedPreviewSets.has(String(card.set).toUpperCase())) cacheMap[key] = card;
      }
    }
    cardsArray.forEach(card => {
      // Handle potential casing differences from the API (e.g. Set vs set, Number vs number)
      const set = card.set || card.Set;
      const number = card.number || card.Number || card.setNumber;

      if (!set || !number) return; // Skip if identifiers are missing

      const key = `${set}_${number}`.toUpperCase();
      cacheMap[key] = {
        name: card.name || card.Name,
        subtitle: card.subtitle || card.Subtitle,
        cost: card.cost ?? card.Cost ?? 0,
        type: card.type || card.Type,
        arena: card.arenas?.[0] || card.Arenas?.[0] || card.arena || card.Arena || 'None',
        traits: card.traits || card.Traits || [],
        hp: card.hp ?? card.HP,
        power: card.power ?? card.Power,
        set: set,
        number: number,
        aspects: card.Aspects || [],
        text: card.FrontText,
        back_text: card.BackText,
        unique: card.Unique,
      };
    });

    fs.writeFileSync(cachePath, JSON.stringify(cacheMap, null, 2));
    console.log(`Successfully cached ${Object.keys(cacheMap).length} cards to src/data/card-cache.json`);
  } catch (err) {
    if (ALLOW_STALE && fs.existsSync(cachePath)) {
      console.warn("Warning: card download failed, using the committed card cache:", err.message);
      return;
    }
    console.error("Failed to build offline card cache:", err);
    process.exit(1);
  }
}

buildCache();
