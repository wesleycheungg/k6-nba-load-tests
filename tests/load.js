import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

export const options = {
  stages: [
    { duration: '30s', target: 25 },  // Ramp up to 25 VUs over 30s
    { duration: '1m', target: 25 },   // Hold at 25 VUs for 1 minute (steady state)
    { duration: '30s', target: 0 },   // Ramp down over 30s
  ],
  thresholds: {
    // Relaxed thresholds — under load, we expect slightly slower responses
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.02'],
    'http_req_duration{group:::scoreboard}': ['p(95)<500'],
    'http_req_duration{group:::game_details}': ['p(95)<800'],
    'http_req_duration{group:::team_roster}': ['p(95)<800'],
  },
};

export default function () {
  let gameId;
  let teamId;

  group('scoreboard', () => {
    const res = http.get(`${BASE}/scoreboard`);
    check(res, {
      'scoreboard status 200': (r) => r.status === 200,
      'scoreboard has events': (r) => {
        try {
          return Array.isArray(JSON.parse(r.body).events);
        } catch {
          return false;
        }
      },
    });

    try {
      const events = JSON.parse(res.body).events;
      if (events && events.length > 0) {
        const randomGame = events[Math.floor(Math.random() * events.length)];
        gameId = randomGame.id;
        teamId = randomGame.competitions[0].competitors[0].team.id;
      }
    } catch (e) {
      // Silent fail — a single bad parse during load shouldn't spam logs
    }
  });

  sleep(2);

  if (gameId) {
    group('game_details', () => {
      const res = http.get(`${BASE}/summary?event=${gameId}`);
      check(res, {
        'game details status 200': (r) => r.status === 200,
        'game details has data': (r) => r.body.length > 100,
      });
    });

    sleep(3);
  }

  if (teamId) {
    group('team_roster', () => {
      const res = http.get(`${BASE}/teams/${teamId}/roster`);
      check(res, {
        'roster status 200': (r) => r.status === 200,
        'roster has data': (r) => r.body.length > 100,
      });
    });

    sleep(2);
  }

  group('scoreboard', () => {
    const res = http.get(`${BASE}/scoreboard`);
    check(res, {
      'scoreboard (return) status 200': (r) => r.status === 200,
    });
  });

  sleep(1);
}