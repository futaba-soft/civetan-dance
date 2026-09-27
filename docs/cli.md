# CLI reference

Run `npx civetan --help` to print this reference in the terminal.

```text
civetan [paths...] [-g <regex>] [-f] [-w] [-t <milliseconds>] [--retries <count>] [-j <count>]

  -g, --grep <regex>          Run cases whose full names match the pattern
  -f, --failed               Run only cases that failed last time
                              (remembered under node_modules/.cache; combines with -g)
  -w, --watch                Rerun when files change
  -u, --update               Update snapshots
      --new-snapshots <mode> Whether a case with no recorded snapshot may record one and
                              pass: allow or fail (default: fail when CI is set in the
                              environment, allow otherwise; -u always records)
  -t, --timeout <ms>         Timeout per case (default: 5000; 0 disables it)
      --retries <count>      Retry a failed case this many times (default: 0;
                              timed-out cases are never retried)
  -j, --jobs <count>         Concurrency (default: CPU or spec count, whichever is smaller;
                              1 when using a module adapter). A worker per file costs
                              about 75ms to start, so -j 1 — which runs everything in
                              this process — wins when the files are many and small
  -r, --reporter <name>      Output format: documentation, dot, or json
  -d, --detail <level>       Output detail: all or failures
  -o, --output <file>        Write output to a file; use - for stdout
      --color <mode>         Color mode: auto, always, or never
      --slow <ms>            Show durations above this threshold (default: 100)
      --file-timeout <ms>    Give up on a file this long after its last result
                               (default: 60000; 0 disables it)
      --module-adapter vite  Load specs through the application Vite graph, or give the
                              path to a module runtime of your own
      --project <path>       Application root for the adapter (default: current directory)
      --setup <path>         Load a setup module before specs (repeatable)
      --web-server <json>    Start one parent-owned web server and wait for its URL
      --browser <name>       Run browser specs in chromium, firefox, or webkit. Needs the
                              playwright package and its browsers
      --browser-project <n>  Run only this registered browser project
      --headed               Show the browser rather than running it headless
      --init                 Add the required Civet settings without replacing existing ones
      --globals              With --init, enable globals and add their TypeScript types
      --browser-globals      With --init, add the browser globals and their types
  -h, --help                 Print this and stop
  -v, --version              Print the versions that decide how specs compile, and stop
      --                     Treat all remaining arguments as paths
```

`--init` creates `civetconfig.json` with the required operators, or checks the existing
Civet settings. With `--globals` or `--browser-globals`, it also enables the corresponding
runtime globals and adds their TypeScript types:

- If the effective `compilerOptions.types` is explicit (including an inherited list or
  `[]`), it preserves that list and adds the requested globals entries.
- If `types` is unspecified, it leaves automatic `@types` discovery enabled and creates
  or updates `civetan-globals.d.ts` beside the selected `tsconfig.json`. The declaration
  references `civetan-dance/globals`, `civetan-dance/browser/globals`, or both.
  It adds the declaration to `files`, preserving existing compilation inputs and inherited
  include/exclude rules. If adding `files` would disable the implicit `**/*` include,
  it makes that include explicit. A missing `tsconfig.json` is created.

Repeating initialization does not duplicate entries or references. All updates are
planned and checked before writing, including the declaration file.
