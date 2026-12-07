const fs = require('fs');

const CLAN = 'AccessBristol';
const LEADERBOARD_URL = `https://www.codewars.com/users/leaderboard/clan?clan=${encodeURIComponent(CLAN)}`;

async function run() {
  console.log(`Fetching clan roster for ${CLAN}...`);
  const htmlRes = await fetch(LEADERBOARD_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0 (AccessBristol-Leaderboard-Bot)' }
  });
  if (!htmlRes.ok) throw new Error(`Leaderboard fetch failed: ${htmlRes.status}`);
  const html = await htmlRes.text();

  // Extract unique /users/<username> links from the leaderboard table
  const matches = [...html.matchAll(/href="\/users\/([^"/?#]+)"/g)];
  const usernames = [...new Set(matches.map(m => decodeURIComponent(m[1])))];

  if (usernames.length === 0) {
    throw new Error('No usernames found on leaderboard page.');
  }
  console.log(`Found ${usernames.length} members:`, usernames.join(', '));

  // Fetch official JSON profile for each member
  const members = [];
  for (const username of usernames) {
    const res = await fetch(`https://www.codewars.com/api/v1/users/${encodeURIComponent(username)}`);
    if (!res.ok) continue;
    const data = await res.json();

    // Find top language by score
    let topLanguage = '-';
    let topScore = -1;
    for (const [lang, info] of Object.entries(data.ranks?.languages || {})) {
      if (info.score > topScore) {
        topScore = info.score;
        topLanguage = lang;
      }
    }

    members.push({
      username: data.username,
      name: data.name || data.username,
      honor: data.honor || 0,
      rank: data.ranks?.overall?.name || '8 kyu',
      rankColor: data.ranks?.overall?.color || '#888888',
      totalCompleted: data.codeChallenges?.totalCompleted || 0,
      topLanguage
    });
  }

  // Sort highest Honor first
  members.sort((a, b) => b.honor - a.honor);

  const now = new Date();
  const today = now.toISOString().split('T')[0]; // YYYY-MM-DD

  // 1. Save latest.json
  const latestPayload = {
    clan: CLAN,
    updatedAt: now.toISOString(),
    members
  };
  fs.writeFileSync('latest.json', JSON.stringify(latestPayload, null, 2));

  // 2. Append today's snapshot to history.json
  let history = {};
  if (fs.existsSync('history.json')) {
    history = JSON.parse(fs.readFileSync('history.json', 'utf8'));
  }

  history[today] = {};
  for (const m of members) {
    history[today][m.username] = m.honor;
  }

  // Keep the last 90 days of history
  const sortedDates = Object.keys(history).sort().slice(-90);
  const trimmedHistory = {};
  for (const d of sortedDates) trimmedHistory[d] = history[d];

  fs.writeFileSync('history.json', JSON.stringify(trimmedHistory, null, 2));
  console.log(`Saved latest.json and updated history.json for ${today}`);
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
