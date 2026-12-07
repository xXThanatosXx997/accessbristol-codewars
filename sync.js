const fs = require('fs');

const CLAN = 'AccessBristol';
const LEADERBOARD_URL = `https://www.codewars.com/users/leaderboard/clan?clan=${encodeURIComponent(CLAN)}`;

// Load persistent cache of kataId -> rank (e.g. -8, -7, -6) so we don't re-fetch known katas
let kataRankCache = {};
if (fs.existsSync('kata-ranks.json')) {
  try {
    kataRankCache = JSON.parse(fs.readFileSync('kata-ranks.json', 'utf8'));
  } catch (e) {
    kataRankCache = {};
  }
}

async function getKataRank(kataId) {
  if (kataRankCache[kataId] !== undefined) {
    return kataRankCache[kataId];
  }
  try {
    const res = await fetch(`https://www.codewars.com/api/v1/code-challenges/${encodeURIComponent(kataId)}`);
    if (!res.ok) return null;
    const data = await res.json();
    const rankId = data.rank?.id ?? null; // e.g. -8 for 8 kyu, -7 for 7 kyu, 1 for 1 dan
    kataRankCache[kataId] = rankId;
    return rankId;
  } catch (e) {
    return null;
  }
}

async function getKyuBreakdown(username) {
  const counts = { '8 kyu': 0, '7 kyu': 0, '6 kyu': 0, '5 kyu': 0, '4 kyu': 0, '3 kyu': 0, '2 kyu': 0, '1 kyu': 0, 'dan': 0 };
  try {
    const firstRes = await fetch(`https://www.codewars.com/api/v1/users/${encodeURIComponent(username)}/code-challenges/completed?page=0`);
    if (!firstRes.ok) return counts;
    const firstData = await firstRes.json();
    let challenges = firstData.data || [];

    const totalPages = Math.min(firstData.totalPages || 1, 3);
    for (let p = 1; p < totalPages; p++) {
      const pRes = await fetch(`https://www.codewars.com/api/v1/users/${encodeURIComponent(username)}/code-challenges/completed?page=${p}`);
      if (pRes.ok) {
        const pData = await pRes.json();
        challenges = challenges.concat(pData.data || []);
      }
    }

    // Look up ranks in batches of 10 to stay fast and polite to Codewars API
    for (let i = 0; i < challenges.length; i += 10) {
      const batch = challenges.slice(i, i + 10);
      const ranks = await Promise.all(batch.map(c => getKataRank(c.id)));
      for (const r of ranks) {
        if (!r) continue;
        if (r > 0) {
          counts['dan']++;
        } else {
          const label = `${Math.abs(r)} kyu`;
          if (counts[label] !== undefined) counts[label]++;
        }
      }
    }
  } catch (e) {
    console.warn(`Could not fetch kyu breakdown for ${username}:`, e.message);
  }
  return counts;
}

async function run() {
  console.log(`Fetching clan roster for ${CLAN}...`);
  const htmlRes = await fetch(LEADERBOARD_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (AccessBristol-Leaderboard-Bot)' }
  });
  if (!htmlRes.ok) throw new Error(`Leaderboard fetch failed: ${htmlRes.status}`);
  const html = await htmlRes.text();

  const matches = [...html.matchAll(/href="\/users\/([^"/?#]+)"/g)];
  const usernames = [...new Set(matches.map(m => decodeURIComponent(m[1])))];

  if (usernames.length === 0) {
    throw new Error('No usernames found on leaderboard page.');
  }
  console.log(`Found ${usernames.length} members:`, usernames.join(', '));

  const members = [];
  for (const username of usernames) {
    const res = await fetch(`https://www.codewars.com/api/v1/users/${encodeURIComponent(username)}`);
    if (!res.ok) continue;
    const data = await res.json();

    let topLanguage = '-';
    let topScore = -1;
    for (const [lang, info] of Object.entries(data.ranks?.languages || {})) {
      if (info.score > topScore) {
        topScore = info.score;
        topLanguage = lang;
      }
    }

    const kyuBreakdown = await getKyuBreakdown(data.username);

    members.push({
      username: data.username,
      name: data.name || data.username,
      honor: data.honor || 0,
      rank: data.ranks?.overall?.name || '8 kyu',
      rankColor: data.ranks?.overall?.color || '#888888',
      totalCompleted: data.codeChallenges?.totalCompleted || 0,
      topLanguage,
      kyuBreakdown
    });
  }

  members.sort((a, b) => b.honor - a.honor);

  const now = new Date();
  const today = now.toISOString().split('T')[0];

  fs.writeFileSync('latest.json', JSON.stringify({
    clan: CLAN,
    updatedAt: now.toISOString(),
    members
  }, null, 2));

  fs.writeFileSync('kata-ranks.json', JSON.stringify(kataRankCache, null, 2));

  let history = {};
  if (fs.existsSync('history.json')) {
    history = JSON.parse(fs.readFileSync('history.json', 'utf8'));
  }

  history[today] = {};
  for (const m of members) {
    history[today][m.username] = m.honor;
  }

  const sortedDates = Object.keys(history).sort().slice(-90);
  const trimmedHistory = {};
  for (const d of sortedDates) trimmedHistory[d] = history[d];

  fs.writeFileSync('history.json', JSON.stringify(trimmedHistory, null, 2));
  console.log(`Saved latest.json, kata-ranks.json, and history.json for ${today}`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
