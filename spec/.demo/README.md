# Specs that fail on purpose

**Use these to inspect failure output.** They only run with `npm run demo:failure`.

```
npm run demo:failure   # It should end with 0 passed, 9 failed
```

`civetan spec` does not collect this directory because its name starts with `.`
(`bin/civetan.mjs` skips `node_modules` and names that start with `.`). It treats
this directory like `spec/.fixtures/`.

| | What to inspect |
|---|---|
| `diff.spec.civet` | Diffs for nested objects and arrays |
| `failure-report.spec.civet` | Output for asymmetric matchers / `have_property` / `include` / comparisons, and the diagnostic for **a context that does not set a param** |

**Do not typecheck these specs.** Their assertions are wrong, and their types are
also broken on purpose—for example, they `include` a string in `Cop[]`—so
`civet --typecheck` fails on them.
