# CLI reference

Run `npx civetan --help` to print this reference in the terminal.

```text
civetan [paths...] [-g <regex>] [-f] [-w] [-t <milliseconds>] [--retries <count>] [-j <count>]

  -g, --grep <regex>          Run cases whose full names match the pattern
  -f, --failed               Run only unresolved failures: cases that failed and have not
                              passed since (remembered under node_modules/.cache;
                              combines with -g)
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

`-u` records every snapshot a passing case takes, over what was there. A run that reaches every
case (no `-g`, `-f`, `.only` or `--browser-project`) also removes the records nothing owns any
more: those of a case or suite hook gone from a spec that loaded completely, under a project the
run ran, and the keys a passing owner no longer asks for. It keeps the records of cases that
were skipped, todo, blocked or failed, of projects the run did not run, and of cases that share
a path with another. Without `-u`, such a run counts the records it would remove in a warning.
A narrowed run removes nothing and counts nothing as unused. `.only` selects cases only in the
file it is written in, as in 0.1.0; what it narrows is which run removes records. Under `-j 1`
every file shares one run, so a `.only` anywhere keeps that run from removing records in any
file. With `-j 2` or more it narrows only its own file's worker, so the other files' records are
tidied as above. A snapshot file
that loses its last record is deleted. A snapshot
file this version cannot read is replaced only by a `-u` run with no `-g`, `-f`, `.only` or
`--browser-project` in which every case and suite hook of that spec passes; otherwise it is left
as it was and the run names it in a warning, whether or not a case reached it. When every case
and hook passed but the replacement could not be written, because the file changed during the
run or the write failed, the file is left as it is, the run reports a `snapshot-error`, and it
exits with code 2. So does any other snapshot file, inline literal or screenshot baseline the
run was to save and could not, although every case passed; one that changed during the run is
left alone and named in a warning instead. See
[When a record is removed](writing-specs.md#when-a-record-is-removed).

`-f` runs the failures that are still unresolved, which the runs made in this directory
remember under `node_modules/.cache/civetan-failed/`. Every run, with or without `-f`, adds the
cases that failed in it to that memo, and takes out only what it saw resolved or gone:

- a case that passed with everything it recorded saved;
- a case that a spec which loaded completely no longer declares, when the run ran that spec's
  cases of the same kind (unit or browser) under the project the case is remembered under;
- a case that such a spec now declares only as unit cases, remembered under a browser project,
  which a unit case does not run under;
- every case of a spec file that is no longer there, in a directory the run searched for specs
  (a path given to it, or one below that, not a dot directory or `node_modules`).

Everything else stays, so a run narrowed by paths, `-g`, `--browser-project` or `-f` keeps the
failures it did not run. A case that is skipped, todo, blocked or filtered keeps its entry, and
so does every case of a spec whose import failed or whose worker ended before it reported, and
of a spec file that is gone from a directory the run did not search, since the run only did not
load it. A case that passed while its snapshot, inline literal or screenshot baseline could not
be saved (a `snapshot-error`, or a file that changed during the run) keeps its entry too. Only
what `-f` selects depends on it; the memo is kept the same way either way. When none of the
remembered failures is in a spec the run collected, `-f` says so and runs everything. That is
decided by spec file, not by case: when a remembered case's spec is collected but no case in it
answers to the name any more (it was renamed, say), or `-g` does not match it, `-f` runs nothing
and passes, until a run without `-f` resolves the entry or the memo is deleted.
A browser case remembered under a browser project that the run did not run it under stays as
well: which projects a browser case runs under is up to the run (a `--setup` file, the
environment a helper reads, which spec first imported a shared helper), so no run can tell it
will never run there. An entry under a project a spec no longer runs, because the project was
renamed or is no longer registered, or one remembered without a project from before projects
were registered, stays until the memo is deleted, and `-f` runs nothing new for it, as for a
renamed case.
What a run writes back is worked out from the memo as it is when the run ends, which keeps most
of what another run in the same directory added meanwhile, but not all: nothing locks the memo,
so of two runs that end at once, the one that writes last may leave out what the other added.
A memo that is there and cannot be read, for a reason other than its absence, is left as it is.
It is replaced whole, so a write that fails leaves the previous one. Deleting it starts over.

`--init` creates `civetconfig.json` with the required operators, or checks the existing
Civet settings. With `--globals` or `--browser-globals`, it also enables the corresponding
runtime globals and adds their TypeScript types:

- If the effective `compilerOptions.types` is explicit (including an inherited list or
  `[]`), it preserves that list and adds the requested globals entries.
- If `types` is unspecified, it leaves automatic `@types` discovery enabled and creates
  or updates `civetan-globals.d.ts` beside the selected `tsconfig.json`. The declaration
  references `civetan-dance/globals`, `civetan-dance/browser/globals`, or both.
  If the declaration is already among the compilation roots, `tsconfig.json` is unchanged.
  Otherwise it adds the declaration to `files`, preserving existing compilation inputs
  and inherited include/exclude rules. If adding `files` would disable the implicit
  `**/*` include, it makes that include explicit. A missing `tsconfig.json` is created.

Type configuration uses the TypeScript installation resolved from the selected
`tsconfig.json`. If TypeScript cannot be found, initialization still writes the runtime
settings and exits successfully, leaving `tsconfig.json` and declaration files untouched.
It prints a notice to install TypeScript and rerun `--init --globals` (also pass
`--browser-globals` when needed). If TypeScript resolves but fails to load, initialization
fails without changing any files.

Repeating initialization does not duplicate entries or references. Configuration diagnostics
are checked before writing; empty-project diagnostics are allowed only if the proposed
change resolves them. With unspecified `types`, effective `noResolve: true` is rejected
because it prevents loading the references. Creating the declaration is also rejected if
`civetan-globals.js` or `civetan-globals.jsx` exists beside it, since the declaration could
hide that source from compilation. These failures leave all files unchanged.

Version 0.1.0 wrote `types: ["civetan-dance/globals"]`. This remains an explicit list,
so rerunning initialization does not restore automatic `@types` loading. To restore it,
remove that `types` key and rerun `--init --globals`; replacing the list with `[]` does
not restore automatic loading. Check inherited settings for an explicit `types` list too.
