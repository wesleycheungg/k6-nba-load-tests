# k6-nba-load-tests

Performance testing the ESPN NBA API with [k6](https://k6.io/). Three tests, three different questions, three different findings.

## Why this exists

I'm coming from a QA background built around E2E and integration testing (WebdriverIO, Detox, Playwright) and wanted to get hands-on with performance testing. Rather than running a tutorial against a throwaway API, I picked a real production endpoint — ESPN's NBA scoreboard and game details — and modeled a realistic user journey against it.

The goal: understand how k6 actually works end-to-end, and produce data I could reason about like I would for an internal API.

## The tests

### 1. Smoke test — `tests/smoke.js`

**Summary:** One VU, 30 seconds, sanity check that the API is up and returning valid JSON. Low-cost, runs on every commit.

**Stats:**

| Metric | Value |
|---|---|
| VUs | 1 |
| Duration | 30s |
| Requests | 28 |
| Error rate | 0.00% |
| p95 latency | 179ms |
| Max latency | 592ms |
| Checks passed | 83/84 (98.8%) |

**Result:** Both thresholds passed, but one per-request check failed on a 592ms outlier against a 500ms target. Clean illustration of why thresholds (build gates) and checks (per-request data) exist as separate concepts — the threshold saw the big picture, the check flagged the tail.

---

### 2. User journey test — `tests/user_journey.js`

**Summary:** One VU simulating a realistic session: open scoreboard → pick a random game → view game details → check a team's roster → back to scoreboard. Uses `group()` to tag each step and sets different p95 SLAs per endpoint. Chains data between steps so game IDs and team IDs flow naturally instead of being hardcoded.

**Stats:**

| Metric | Value |
|---|---|
| VUs | 1 |
| Duration | 30s |
| Iterations | 4 full journeys |
| Requests | 16 |
| Error rate | 0.00% |
| Checks passed | 28/28 (100%) |

**Per-endpoint p95:**

| Endpoint | p95 | SLA | Status |
|---|---|---|---|
| Scoreboard | 105ms | 300ms | ✓ |
| Game details | 206ms | 500ms | ✓ |
| Team roster | 307ms | 500ms | ✓ |

**Result:** All thresholds passed. Team roster was ~3x slower than scoreboard — consistent across every test run, so it's a real pattern, not noise. That's the kind of thing worth flagging to a backend team as a caching candidate.

---

### 3. Load test — `tests/load.js`

**Summary:** Staged ramp (0 → 25 VUs over 30s, hold 1 min, ramp down 30s). Same journey as test 2, but with 25 concurrent users instead of 1. Thresholds relaxed slightly since response times naturally stretch under contention.

**Stats:**

| Metric | Value |
|---|---|
| VUs | 25 (peak) |
| Duration | 2 minutes |
| Iterations | 283 journeys |
| Requests | 1,132 |
| Throughput | ~9 req/s |
| Error rate | 0.00% |
| Checks passed | 1,981/1,981 (100%) |

**Per-endpoint p95 (load vs. smoke journey):**

| Endpoint | Journey p95 (1 VU) | Load p95 (25 VUs) | Change |
|---|---|---|---|
| Scoreboard | 105ms | 129ms | +23% |
| Game details | 206ms | 204ms | flat |
| Team roster | 307ms | 348ms | +13% |

**Result:** All SLAs held at 25x concurrency. Interesting finding: overall p95 came in *lower* under load (212ms vs. 247ms in the journey test) — likely a combination of larger sample size stabilizing the tail, and the CDN staying warm under continuous traffic.

---

### 4. Stress test — `tests/stress.js`

**Summary:** Staircase ramp (25 → 50 → 100 → 150 VUs, 30s at each stage) deliberately pushing past comfort to find a breaking point. Shortened sleeps for more aggressive throughput. Thresholds set loose on purpose — we're looking for degradation, not a pass.

**Stats:**

| Metric | Value |
|---|---|
| VUs | 150 (peak) |
| Duration | 2m 30s |
| Iterations | 3,133 journeys |
| Requests | 9,399 |
| Throughput | ~62 req/s |
| Error rate | 0.00% |
| p95 latency | 143ms |
| Max latency | 1.72s |
| Checks passed | 9,399/9,399 (100%) |
| Data transferred | 765 MB |

**Result:** Never found a breaking point. At 150 VUs p95 was *lower* than at 25 VUs — ESPN's CDN didn't notice. Legit finding on its own: a single laptop making 61 req/s is well below the threshold where a production CDN degrades. To actually stress CDN-fronted infrastructure, you need distributed load generation and cache-busting request patterns. The bottleneck was my test rig, not their system.

---

## What I learned building this

**Thresholds vs. checks are doing different jobs.** Thresholds are build gates — violate them and the pipeline fails. Checks are per-request assertions for data. I kept wanting to conflate them until I saw a run where thresholds passed but a check caught a single slow outlier. That's the whole point.

**Averages lie.** Every k6 output I looked at had avg < median or avg >> median, depending on where the tail was. p95 and p99 are what you actually care about — they represent real user pain, not statistical artifacts.

**Realistic user journeys beat endpoint hammering.** A single-endpoint load test tells you that one endpoint is fast. A multi-step journey with `group()` tags tells you which step in the user experience is the weak link. Much more actionable.

**Defensive parsing matters under load.** My first version crashed on `JSON.parse` when the API returned HTML (a CDN migration, as it turned out). Wrapping parse calls in `try/catch` with typed checks (`Array.isArray(body.events)`) turned a test-script crash into a clean failing assertion.

**You can't stress a CDN from a laptop.** Real stress testing of CDN-fronted APIs needs distributed load. My 150 VUs from one machine is roughly one edge node's lunchtime traffic.

## Running it

```bash
brew install k6

k6 run tests/smoke.js
k6 run tests/user_journey.js
k6 run tests/load.js
k6 run tests/stress.js
```

No API key or setup needed — ESPN's public endpoints don't require auth.

## Note on load testing third-party APIs

I ran these against ESPN's public endpoints at low-to-moderate volume (max 150 VUs for 30 seconds at the peak). That's within reasonable use for a free public API. For anything larger, or against infrastructure you don't own, you need explicit permission — otherwise you're effectively running a DoS. Worth saying out loud.

## What I'd do next

- **CI integration.** Drop these into a GitHub Actions workflow so the smoke test runs on every push and the load test runs nightly.
- **Distributed stress test.** Either k6 Cloud or a multi-region setup to actually find ESPN's knee — purely as a learning exercise.
- **Grafana output.** k6 can ship metrics to InfluxDB/Prometheus for dashboards. Nice for spotting trends over time rather than reading console dumps.
- **Soak test.** Run at 25 VUs for a few hours and look for memory/connection leak patterns.

## Stack

k6 · JavaScript · ESPN NBA public API