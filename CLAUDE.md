# research-masher

Work directly on `main`. Don't create branches, worktrees or PRs unless asked.

## GitHub Pages

The site deploys with GitHub Actions (`.github/workflows/pages.yml`) on every push to `main`. It publishes the repo root as-is; change the `path` in the upload step if the site moves to a build folder.
