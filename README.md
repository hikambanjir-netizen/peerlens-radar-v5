# peerlens-radar-v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/hikambanjir-netizen/peerlens-radar-v5/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/hikambanjir-netizen/peerlens-radar-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

PeerLens v5 — a token launch radar that prices 198 pre-token protocols off the
128 launches that already happened. A log-log size line over traded peers,
shrunk category and ecosystem corrections, and layer combinations graded
leave-one-out before any of them is allowed to price the board. Every row
carries a costed, diluted farm plan with base/downside/upside nets and a
break-even launch value; the dashboard shows the board, the already-launched
peers, and the full method with its out-of-sample errors.

## Run it

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

Then open `out/dashboard/index.html`. Node 22.18 or later; no dependencies,
no network.

---

<sub>Entered on [make.fun](https://make.fun/?ref=dfkzjsa3&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
