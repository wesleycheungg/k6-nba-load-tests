import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

export const options = {
  stages: [
    { duration: '30s', target: 25 },   // Warm-up to our known-good level
    { duration: '30s', target: 50 },   // First stress step
    { duration: '30s', target: 100 },  // Heavier
    { duration: '30s', target: 150 },  // Push past comfortable
    { duration: '30s', target: 0 },    // Ramp down
  ],
  thresholds: {
    // These are aspirational, not hard requirements.
    // We EXPECT some of these to fail — that's the point.
    http_req_duration: ['p(95)<1500'],
    http_req_failed: ['rate<0.10'],  // Allow up to 10% errors
  },
};

export default function () {
  let gameId;
  let teamId;

  group('scoreboard', () => {
    const res = http.get(`${BASE}/scoreboard`);
    check(res, {
      'scoreboard status 200': (r) => r.status === 200,
    });

    try {
      const events = JSON.parse(res.body).events;
      if (events && events.length > 0) {
        const randomGame = events[Math.floor(Math.random() * events.length)];
        gameId = randomGame.id;
        teamId = randomGame.competitions[0].competitors[0].team.id;
      }
    } catch (e) {
      // Silent — expected under stress
    }
  });

  sleep(1);  // Shorter sleeps — we're being more aggressive

  if (gameId) {
    group('game_details', () => {
      const res = http.get(`${BASE}/summary?event=${gameId}`);
      check(res, {
        'game details status 200': (r) => r.status === 200,
      });
    });

    sleep(1);
  }

  if (teamId) {
    group('team_roster', () => {
      const res = http.get(`${BASE}/teams/${teamId}/roster`);
      check(res, {
        'roster status 200': (r) => r.status === 200,
      });
    });

    sleep(1);
  }
}