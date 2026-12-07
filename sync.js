const fs = require('fs');

const CLAN = 'AccessBristol';
const LEADERBOARD_URL = `https://www.codewars.com/users/leaderboard/clan?clan=${encodeURIComponent(CLAN)}`;

// Fetch completed katas (up to 3 pages / 600 katas) to tally exact kyu breakdown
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

    for (const c of challenges) {
      // Some older challenges lack rank metadata; skip or bucket safely
      if (!c.rank) continue;
      if (c.rank > 0) {
        counts['dan']++;
      } else {
        const label = `${Math.abs(c.rank)} kyu`;
        if (counts[label] !== undefined) counts[label]++;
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

  const latestPayload = {
    clan: CLAN,
    updatedAt: now.toISOString(),
    members
  };
  fs.writeFileSync('latest.json', JSON.stringify(latestPayload, null, 2));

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
  console.log(`Saved latest.json (with kyu breakdowns) and updated history.json for ${today}`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
