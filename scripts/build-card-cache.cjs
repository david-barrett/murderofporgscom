// scripts/build-card-cache.cjs
const fs = require('fs');
const path = require('path');

const PREVIEW_SETS = ['sky'];

async function fetchCards(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }
  const json = await response.json();
  return Array.isArray(json) ? json : (json.data || json.cards || []);
}

async function buildCache() {
  console.log("Fetching full card database from SWUDB API...");
  try {
    const cardsArray = await fetchCards('https://api.swu-db.com/cards/search?q=*');

    for (const setCode of PREVIEW_SETS) {
      const previewUrl = `https://api.swu-db.com/cards/search?q=set:${setCode}&format=json&order=setnumber`;
      // const previewUrl = `https://api.swu-db.com/cards/search?q=${encodeURIComponent(`set:${setCode}`)}&sortorder=preview&sortdir=desc`;
    
      // const previewUrl = `https://api.swu-db.com/cards/${setCode}`;
      console.log(previewUrl)  
      try {
        const previewCards = await fetchCards(previewUrl);
        console.log(`Fetched ${previewCards.length} preview cards for set ${setCode}`);
        cardsArray.push(...previewCards);
      } catch (previewErr) {
        console.warn(`Warning: Failed to fetch preview set ${setCode}:`, previewErr.message);
      }
    }

    if (cardsArray.length === 0) {
      console.warn("Warning: No cards found from SWUDB API.");
      return;
    }

    const cacheMap = {};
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

    const dir = path.join(__dirname, '../src/data');
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

    fs.writeFileSync(path.join(dir, 'card-cache.json'), JSON.stringify(cacheMap, null, 2));
    console.log(`Successfully cached ${Object.keys(cacheMap).length} cards to src/data/card-cache.json`);
  } catch (err) {
    console.error("Failed to build offline card cache:", err);
    process.exit(1);
  }
}

buildCache();
