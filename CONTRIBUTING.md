# Contributing

## Order of Work

Every change goes through these steps, in order:

1. **Issue.** A change starts from an issue carrying a goal and acceptance criteria in
   Given/When/Then form. Work larger than one pull request is split into subtasks; the
   parent issue lists them and carries no criterion of its own.
2. **Branch.** One branch per issue, cut from the current `main`.
3. **Commits.** The repository stays consistent at every commit: a commit changing
   behaviour changes its documentation and tests with it.
4. **Pull request.** One pull request per issue, resolving it whole. Pull requests that
   must merge in a given order form a stack: each targets the head branch of the one
   below it, and the chain is registered as a GitHub stack, merged from the bottom up.
5. **Review.** The owner reviews the pull request and approves it with a comment `LGTM` on
   the pull request; approval given elsewhere does not count. The `LGTM` holds across a
   later push after which the pull request changes the files exactly as before, whatever
   the push did, a rebase that resolved conflicts included; any other push needs a new
   `LGTM`.
6. **Clean history.** Before the merge, the branch carries the current `main` and clean
   commits: each commit is a complete change, no fixup commit remains, and a fix requested
   in review goes into the commit it corrects.
7. **Merge.** `main` accepts changes only through a pull request merged with a merge
   commit, once every check passes on its last commit. Direct pushes, squash merges and
   rebase merges are disabled for everyone, administrators included.

Documents come before code: a behaviour is specified in `docs/spec/`, and a decision
that is expensive to reverse is recorded in `docs/adr/`, before an implementation of it
is offered.

## Issues

Title: `Type(scope): Subject`, at most 80 characters, imperative, no trailing period.

| Type | Covers |
|---|---|
| `Feat` | functionality a user does not have yet |
| `Fix` | behaviour departing from what the documentation states |
| `Docs` | documentation alone |
| `Test` | behaviour no test reaches yet |
| `Refactor` | the shape of the code, with nothing a user sees changed |
| `Chore` | tooling and repository settings |
| `Ci` | the GitHub Actions checks |

Labels: `enhancement` for `Feat`, `bug` for `Fix`, `documentation` for `Docs`, plus the
topic labels of the subject: `accounts`, `windows`, `posix`, `docs`, `ci`.

## Branches

```
<user>/<type>/GH-<issue>/<subject>
```

`<type>` is a commit type, `<subject>` is kebab-case and imperative:
`and/feat/GH-2/add-account-script`.

## Commits

```
type(scope): subject

Body: why the change is made this way, in one paragraph of 2-6 lines.
```

- First line at most 72 characters, lowercase after the colon, no trailing period.
- Types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `ci`, `style`.
- The body is required.
- No `Co-Authored-By` trailer and no other attribution trailer.

## Pull Requests

Title: `GH-<issue>: Subject`, at most 120 characters. The description carries four
sections in this order:

| Section | Carries |
|---|---|
| `## Problem` | the goal of the issue, in up to five lines |
| `## Summary` | one bullet per user-visible change |
| `## Implementation` | one bullet per decision, naming the file it changed and the constraint behind it |
| `## Test plan` | one ticked checkbox per check made before review, with an observable result a reviewer can repeat; none that only a merge can establish |

The description ends with `Closes #<issue>`.

Before a pull request is offered, every check of the branch passes and `CHANGELOG.md`
carries each user-visible change under `[Unreleased]`, in the Keep a Changelog format.

The merge commit subject is `Merge PR #<pr>: <pull request title>`, and its body states
what was integrated and why.
