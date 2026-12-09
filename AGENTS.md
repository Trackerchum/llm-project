# CLAUDE.md

Guidance for AI coding agents working in this repository. See [README.md](README.md) for what the project is and how to run it. Working on the frontend? Also read [src/frontend/main-ui/AGENTS.md](src/frontend/main-ui/AGENTS.md) for its design system, responsive and accessibility rules.

## Branches and parallel sessions

Several agent sessions often work on this repository at the same time. A git checkout has one checked-out branch and one set of uncommitted changes, shared by everything working in that folder, so one session switching branches drags along or hides another session's work.

- **Work in your own git worktree when other sessions may be using this repository**, not in the main `llm-project` folder. If you are in the main folder, create one: `git worktree add -b <branch> <path> origin/main`.
- **Put every worktree in the `llm-project-worktrees` folder next to the repository root** (`../llm-project-worktrees` from the root), never directly in the parent folder alongside other repositories. Name the folder after the branch with `/` replaced by `-`: branch `fix/foo` goes in `../llm-project-worktrees/fix-foo`, e.g. `git worktree add -b fix/foo ../llm-project-worktrees/fix-foo origin/main`.
- **Start every task on a new branch cut from the latest `origin/main`**: `git fetch origin` first. Never build on an existing feature branch unless the task is to continue that branch's open PR. Check with `gh pr list --state merged --head <branch>` whether it has already been merged.
- **Never switch branches, stash, reset or clean while there are uncommitted changes you did not make.** They belong to another session or to the user. Stop and ask instead.
- **Commit your work to your branch as you go**, so it cannot be carried onto another session's branch.
- **One task per branch and PR.** If you find unrelated changes in your working tree, leave them out of your commits and tell the user.
- Branch names use a conventional-commit prefix: `feat/`, `fix/`, `docs/`, `ci/`, `chore/`. Commit messages follow Conventional Commits (`ci(backend): ...`).
- `main` is protected. Changes land through a PR that passes the **Typecheck, lint & build** check.

## Checks to run before committing

These match CI (`.github/workflows/ci.yml`). Run from the repository root with `CI=true` (CRA treats warnings as errors under CI):

```bash
npm run typecheck
npm run lint
npm run prettier:check
npm run build
npm test -w main-ui -- --watchAll=false
```

Backend tests (Vitest) aren't in CI yet; run them per workspace, e.g. `npm test -w @untitled-llm-project/agent-server`. Test files import `describe`, `it`, `expect` and `vi` from `vitest`; there are no globals.

When you change a prompt or an LLM step in the agent server (web search planning, tool calling, context compression), run the evals against Ollama as well (`npm run eval -w @untitled-llm-project/agent-server`, see the README's Evals section) and compare the scores with `main`.

## Dependencies

- npm workspaces: install into a project with `npm install -w ./src/<path-to-project> <package>` from the root, and commit the updated `package-lock.json`.
- The frontend is on Create React App, which pins ESLint 8 at the repository root. Don't add ESLint 9+ to any workspace until the frontend leaves CRA: npm cannot resolve it alongside ESLint 8.
