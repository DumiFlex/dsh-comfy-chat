# Working on Comfy Chat

1. Branch off `dev`: `feat/…`, `fix/…`, `docs/…`, `refactor/…`, `test/…` or `chore/…`.
2. If people who use the plugin will notice the change, say so in their words under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md).
3. `npm install && npm run check` builds, checks the types and runs the tests.
4. Pull request into `dev`. Its title is a [Conventional Commit](https://www.conventionalcommits.org) (`feat: …`, `fix: …`), because it becomes the commit.
5. When `check` and `pr-title` are green, squash-merge it.

Leave the version in `package.json` alone, the release raises it.

## Languages

DeepSeek Harness offers eight languages, and so does everything people see here. A pull request that adds or changes such a text does it in all eight; the tests check that none is missing.

| Text | Where |
| --- | --- |
| Interface and settings page | `src/client/locales/<language>.ts` |
| Problems the DSH side reports | written in English there, translated as `problem.…` in the same files |
| Name and description on DSH's Plugins page | `locale/<language>.json` |
| README | `README.md` (English) and `docs/<language>/README.md` |

Whole sentences with `{places}`, no pieces glued together. Buttons and menus are called what DSH calls them in that language. What the model reads, the logs, the changelog and the pages for contributors stay English.

## Releases

[docs/RELEASING.md](docs/RELEASING.md) describes branches, versions, notes, releases and npm. It is the same in all DumiFlex repositories.
