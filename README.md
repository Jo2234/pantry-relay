# Pantry Relay

Pantry Relay helps a community pantry coordinator decide where to send sealed, shelf-stable surplus crates when receiving windows and carrying capacity vary. It shows the dispatch plan, the demand still open at each pantry, and how many crates would move under a nearest-first rule.

Built during Innovate for Impact 2026 for the Environmental Sustainability track. The example data and site names are fictional. The prototype runs entirely in the browser with zero runtime dependencies, accounts, API keys, or network services.

## Try the example

From this directory, run:

```bash
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open `http://127.0.0.1:8000/`. Keep the local server running while you use the app.

1. The Bayside example assigns all 26 available crates across four transfers. In donor-list order, nearest-first assigns 18. Two requested crates remain unmet.
2. Open **Pantries** and change West Pantry’s cutoff to 12:40. Tab away or click outside the field to commit the change. The plan drops to 20 crates. In **Routes**, the Riverside-to-West route now shows an estimated 12:43 arrival after the cutoff.
3. Click **Reset example**, then **Download CSV**. The manifest contains donor, pantry, crates, ready time, estimated arrival, and close time.
4. Click **Save JSON** to keep a scenario locally. Edit the file to define different donors, pantries, and routes, then use **Import scenario** to load it.

The browser may display time inputs in 12-hour format according to locale. JSON, results, and CSV use 24-hour local time.

## How it works

The planner constructs an integer capacity network from donors to pantries. It excludes paused, zero-capacity, and late routes. Successive shortest augmenting paths maximize crates delivered, then minimize the sum of route minutes weighted by crate count among maximum-volume assignments. Reverse edges let later allocations displace earlier ones. The nearest-first comparison fills each donor’s closest feasible pantry first in donor-list order, respecting the same constraints.

The solver assumes an individual trip can move each route’s assigned crates independently, times and travel estimates stay fixed, crates are interchangeable, and every route departs at the donor’s ready time. The weighted cost is a model objective. Actual vehicle scheduling, traffic, pickup delays, cold-chain handling, inventory quality, and fairness across pantries require separate decisions. The sample demonstrates a planning outcome with synthetic data. No waste reduction or live pilot was measured.

## Scenario format

Start with **Save JSON**. Set a name and list 1–12 donors (`id`, `name`, `crates`, `ready`) and 1–12 pantries (`id`, `name`, `crates`, `close`). Add up to 144 route records with `from`, `to`, `minutes`, `capacity`, and `enabled`. Each donor-to-pantry pair appears once. IDs start with a lowercase ASCII letter and allow up to 25 lowercase letters, digits, and hyphens. Quantities and capacities range from 0 to 500 crates, travel takes 0–720 minutes, and clocks follow HH:MM. A route arriving exactly at closing time is viable in this model. Save your edits as JSON to carry them across browser sessions.

## Reproduce the checks

```bash
./test.sh
```

Requires Node.js 22, Python 3 with Playwright, and installed Google Chrome. If your default interpreter lacks Playwright, run `PYTHON=/path/to/python-with-playwright ./test.sh`. The test runner starts a loopback server on an ephemeral port and closes it afterward. It executes the solver tests and browser journeys with an isolated, logged-out Chrome context. Read the local handoff’s `EVIDENCE.md` for the exact output.

To regenerate the screenshots and 2:15 demo, use the same Python environment to run `python3 tests/capture.py`. The capture needs FFmpeg with libx264. The tests and captures use the same static application entry point.

## AI attribution

Built with AI coding agents (OpenAI GPT-6.2 Sol via Codex, coordinated by Claude Opus 5.5) directed by Johan. Codex generated the concept implementation, interface, solver, synthetic example, tests, capture script, captions, and draft copy. Claude coordinated the parallel build brief. Johan directed the build-only campaign, set the constraints and is the proposed sole human entrant. The generated implementation and claims are for Johan to inspect, validate, and explain before submission. No AI model runs in the app.
