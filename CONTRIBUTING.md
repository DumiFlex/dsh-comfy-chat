# Working on Comfy Chat

1. Branch off `dev`: `feat/…`, `fix/…`, `docs/…`, `refactor/…`, `test/…` or `chore/…`.
2. If people who use the plugin will notice the change, say so in their words under `## Unreleased` in [CHANGELOG.md](CHANGELOG.md).
3. `npm install && npm run check` builds, checks the types and runs the tests.
4. Pull request into `dev`. Its title is a [Conventional Commit](https://www.conventionalcommits.org) (`feat: …`, `fix: …`), because it becomes the commit.
5. When `check` and `pr-title` are green, squash-merge it.

Leave the version in `package.json` alone, the release raises it.

[docs/RELEASING.md](docs/RELEASING.md) describes branches, versions, notes, releases and npm. It is the same in all DumiFlex repositories.
