# HANDOFF — edge-currency-accountbased

**Generated:** 2026-07-21
**Reason:** 76-fun Thelio to System76 for NVMe repair; work continues elsewhere.
**Repo path on origin machine:** /home/paul/go/src/github.com/EdgeApp/edge-currency-accountbased
**Remote:**
- `origin` → https://github.com/PaulSnow/DXC--edge-currency-accountbased.git (fetch/push)
- `upstream` → https://github.com/EdgeApp/edge-currency-accountbased (fetch/push)

## 1. What this repo is

Edge Wallet's currency plugin library for account-based blockchains (EVM chains, Cosmos
chains, Zcash/Piratechain shielded chains, etc.), published as the npm package
`edge-currency-accountbased` (v4.67.0). It is written in TypeScript and consumed by the
Edge React Native app.

This checkout is **a fork, not a plain upstream clone**. `origin` points at Paul's fork
`PaulSnow/DXC--edge-currency-accountbased`; the real EdgeApp repo is wired up as
`upstream`. Local work sits on the branch `Edge-Wallet-Intergration`, which carries two
commits on top of upstream's v4.67.0 tag.

## 2. Current work in flight

The tree is clean and fully pushed — nothing is in flight, nothing is at risk on the
failing disk.

The two local commits add a **HUSH cryptocurrency plugin** to the library: a new
`src/hush/` directory (`HushEngine.ts`, `HushTools.ts`, `hushInfo.ts`, `hushIo.ts`,
`hushTypes.ts` — ~1,088 lines total), the `rn-hush.js` React Native entry shim, and
registration in `src/index.ts`. The second commit just adds `android/build` to
`.gitignore`.

This checkout exists as one of **four coordinated repos** in a HUSH-integration effort.
HUSH is a Zcash fork, so the work spans: this plugin library, the GUI wiring in
`edge-react-gui`, the native shielded-chain binding fork `react-native-hush`, and its
parent `react-native-zcash`. Resume all four together — the plugin here imports from
`react-native-hush`.

## 3. State at handoff

- **Branch:** Edge-Wallet-Intergration (upstream: origin/Edge-Wallet-Intergration)
- **Uncommitted changes:** none — clean tree
- **Unpushed commits:** none — fully pushed
- **Recent commits:**

```
9380570f Add android/build to gitignore
24c76942 Add HUSH cryptocurrency plugin for Edge Wallet
265c7458 v4.67.0
de28fefe Merge pull request #1002 from EdgeApp/matthew/no-more-currency-codes
a75e7214 Remove currencyCode limitation on tokens
```

Last local commit: 2025-12-13 (Paul Snow).

## 4. Claude setup

No Claude configuration in this repo. There is no `CLAUDE.md`, no `.claude/`, and no
`.mcp.json`.

There **is** an upstream-authored `AGENTS.md` (27 lines) at the repo root, which Claude
Code will not read automatically. Its substance:

- Commands: `npm run lint` / `fix` / `types` / `test` / `nettest` / `verify`; single test
  via `npm run test -- test/path/to/file.test.ts`.
- Style: `simple-import-sort` for imports; Prettier with single quotes, no semicolons, no
  trailing commas; strict TypeScript with project references; camelCase for
  variables/functions, PascalCase for classes/types; `asError` pattern for errors, never
  throw raw strings; one class per file; Mocha + Chai tests with fixtures in
  `test/fixtures/`.
- Git: atomic-but-runnable commits, conventional-commit style without title prefixes,
  imperative mood in commit titles.

If you want Claude to honour these on the far end, symlink or copy `AGENTS.md` to
`CLAUDE.md` — do not duplicate the content by hand.

## 5. Directives and conventions

Verified against `package.json`:

| Task | Command |
| --- | --- |
| Lint | `npm run lint` (`eslint .` with `NODE_OPTIONS=--max-old-space-size=8192`) |
| Autofix | `npm run fix` |
| Typecheck | `npm run types` (`tsc`) |
| Unit tests | `npm test` (`nyc mocha`) |
| Network tests | `npm run nettest` (needs `testConfig.json` — see `testConfig.sample.json`) |
| Full verify | `npm run verify` (prepare → lint → types → test) |
| Build | `npm run prepare` (husky + patch-package + clean + sucrase + tsc + webpack) |
| CLI | `npm run cli` |
| Dev server | `npm start` (`webpack serve`) |

- **Node version:** not pinned. There is **no `.nvmrc`** and **no `engines` field**. Do
  not invent one — match whatever the sibling `edge-react-gui` needs (Node >= 18), since
  the two are built together.
- **Package manager:** ambiguous by design — both `package-lock.json` and `yarn.lock` are
  committed, and the scripts are written for `npm`. Use `npm` here (upstream `AGENTS.md`
  uses npm throughout), unlike `edge-react-gui` which mandates Yarn v1.
- **`.yarnrc`** sets `--ignore-scripts true`.
- **Lint/format:** ESLint (`.eslintrc.json`) + Prettier (`.prettierrc.json`) +
  `.editorconfig`. Husky pre-commit runs `lint-staged` then `npm-run-all types test`.
- **Patches:** `patch-package` runs during `prepare` against the `patches/` directory —
  a plain `npm install` alone is not sufficient to get a working tree.

## 6. Resuming on another machine

1. **Clone fresh rather than copying this directory.** The origin machine has a failing
   NVMe; a fresh clone from GitHub is the trustworthy copy.
   ```
   git clone https://github.com/PaulSnow/DXC--edge-currency-accountbased.git
   cd DXC--edge-currency-accountbased
   git remote add upstream https://github.com/EdgeApp/edge-currency-accountbased
   git checkout Edge-Wallet-Intergration
   ```
2. **Credentials.** Both remotes are **HTTPS, not SSH**, so the deleted `~/.ssh` does not
   block you. However `~/.aws` and `~/.gnupg` were deleted too — if commit signing was
   configured, `git commit` will fail until you re-import a GPG key or run
   `git config commit.gpgsign false`. Pushing needs a GitHub PAT or `gh auth login`.
3. **Install dependencies.** `node_modules/` is gitignored and is **not** in any archive.
   ```
   npm install
   ```
   This triggers `prepare`, which runs `patch-package` and a full webpack build.
4. **Verify** without touching native toolchains:
   ```
   npm run types
   npm run lint
   npm test
   ```
   `npm run verify` does all of the above plus the build. Skip `npm run nettest` unless
   you have created `testConfig.json` from `testConfig.sample.json` — it makes live
   network calls.
5. **Native requirements.** This package ships an `edge-currency-accountbased.podspec`
   and an `android/` directory, but only to bundle JS assets into the host app. You do
   **not** need Xcode or the Android SDK to lint, typecheck, or test this repo. You only
   need them when building the consuming app (`edge-react-gui`).
6. **Confirm the HUSH work survived:** `git log --oneline -2` should show `9380570f` and
   `24c76942`, and `ls src/hush/` should list five TypeScript files.
