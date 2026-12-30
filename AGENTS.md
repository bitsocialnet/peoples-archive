# For agents

Read these before you change anything:

1. [roadmap.md](roadmap.md): what the launch version contains, what is built, the rules we have settled, and what needs approval.
2. [docs/sources-launch-plan.md](docs/sources-launch-plan.md): the work in progress on finding, voting on and discussing sources. It says what is left and how to check it.

Then check `git log`, the local branches and worktrees, and open pull requests, because work may be further along than the documents say.

- Use Yarn through Corepack (`corepack yarn`), never npm.
- Run `type-check`, `lint`, `knip` and `test` before you commit. The plan lists the slower tests.
- Update the roadmap and the plan in the same change that finishes or reshapes a step. Say what was tested, and what was not.
- Ask Tom before you push, merge, deploy or publish anything, including communities, profiles and posts. The roadmap lists [what needs approval outside this repository](roadmap.md#outside-this-repository).
