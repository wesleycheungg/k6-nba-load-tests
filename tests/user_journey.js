import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

export const options = {
  vus: 1,
  duration: '30s',
  thresholds: {
    // Overall SLA
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    // Per-group SLAs — this is the power move
    'http_req_duration{group:::scoreboard}': ['p(95)<300'],
    'http_req_duration{group:::game_details}': ['p(95)<500'],
    'http_req_duration{group:::team_roster}': ['p(95)<500'],
  },
};

export default function () {
  let gameId;
  let teamId;

  // Step 1: User opens the app, sees the scoreboard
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

    // Pick a random game from today's slate to drill into
    try {
      const events = JSON.parse(res.body).events;
      if (events && events.length > 0) {
        const randomGame = events[Math.floor(Math.random() * events.length)];
        gameId = randomGame.id;
        // Grab one of the teams from that game for the roster step
        teamId = randomGame.competitions[0].competitors[0].team.id;
      }
    } catch (e) {
      console.log('Failed to parse scoreboard');
    }
  });

  sleep(2); // User looks at the scoreboard for 2 seconds before tapping

  // Step 2: User taps into a game for details
  if (gameId) {
    group('game_details', () => {
      const res = http.get(`${BASE}/summary?event=${gameId}`);
      check(res, {
        'game details status 200': (r) => r.status === 200,
        'game details has data': (r) => r.body.length > 100,
      });
    });

    sleep(3); // User reads game details
  }

  // Step 3: User checks a team's roster
  if (teamId) {
    group('team_roster', () => {
      const res = http.get(`${BASE}/teams/${teamId}/roster`);
      check(res, {
        'roster status 200': (r) => r.status === 200,
        'roster has data': (r) => r.body.length > 100,
      });
    });

    sleep(2); // User browses roster
  }

  // Step 4: User goes back to scoreboard
  group('scoreboard', () => {
    const res = http.get(`${BASE}/scoreboard`);
    check(res, {
      'scoreboard (return) status 200': (r) => r.status === 200,
    });
  });

  sleep(1);
}