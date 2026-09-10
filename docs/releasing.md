# Releasing

## What counts as a break

A change is breaking if code that worked against the previous version stops working, or
keeps working while meaning something else. The second kind is worse, because nothing
tells anyone.

| Surface | Breaking | Not breaking |
|---|---|---|
| `civetan-dance` exports | removing a value or type, changing what one does | adding one |
| JSON reporter | removing a field, changing its type or meaning, reordering events | adding a field, adding an event type, adding a `status` value |
| Module runtime | changing the shape of `resolveModule` / `importModule` / `close`, or what they promise | adding something the runtime may provide |
| Snapshot format | anything that changes how a key is built, or what a file has to hold to be read | — refusing a file it cannot read is what the version on line one is for |
| CLI | removing an option, changing what one does, changing an exit code | adding an option |
| Civet version | changing it — the same spec compiles differently | — |
| Civet settings | removing `civetan.globals`, or changing what it does | adding a setting |
| TypeScript floor | raising it | lowering it |
| Module format | anything a project already type checking against this stops being able to resolve | reaching a project that could not resolve it before |
| Node and OS range | narrowing it | widening it |
| What a run does unasked | a run that passed failing, or one that wrote not writing: the snapshot a missing record gets, what `.only` reaches, what a full `-u` removes | a new option that asks for something else |

The Civet row is why `--version` prints Civet's version beside its own. The TypeScript
floor is what the generated declarations use, not what this repository builds with:
`NoInfer` in `dist/index.d.ts` puts it at 5.4 today. `README.md` is where both it and the
module format are stated, so moving either means moving that table too.

The JSON reporter's `schema` number goes up for anything in its Breaking column. The module
runtime's `apiVersion` goes up for anything in its. Both are checked before use, so a
mismatch is refused rather than half-honoured.

## Before publishing

`npm publish` runs `prepublishOnly`, which is
`npm run typecheck && npm test && npm run build:check && npm run test:packed`. This local
lifecycle gate stops the publish when any of those four commands fails. It does not install
a browser, run `test:browser`, or run either Phase D challenge.

`test:packed` is the one that matters most here. It installs the tarball into an empty
project and asks what only that can answer — what `files` left out, what `exports` refuses,
whether the declarations stand up once the sources are gone.

Before a release, every job in `.github/workflows/ci.yml` must pass:

- `test` — the Node/OS matrix runs `typecheck`, `build:check`, `test`, and `test:packed`.
- `phase-d-s2-challenge` — runs `test:phase-d-s2-challenge` on the supported Linux/Node
  challenge tier.
- `phase-d-s3-challenge` — installs Chromium and runs `test:phase-d-s3-challenge`, including
  the executable browser examples from the documentation.
- `browser` — installs Chromium and runs `test:browser`. This is Chromium coverage only;
  Firefox and WebKit are not release-gated.
- `unsupported-node` — checks that Node below the supported lower bound is rejected at
  startup.

These CI jobs are release conditions, but they are not invoked by `prepublishOnly`. Publishing
is manual, so the publisher must confirm that the workflow is green rather than treating the
npm lifecycle as the whole release gate.

The two challenge jobs keep what they measured. Each uploads its evidence bundle and its log as a
build artifact — on a refused run as well as an accepted one, because a refusal is a measurement
too — and prints the bundle's SHA-256, the revision it names, its status and its plan count into
the job summary. Each also fails if the bundle names a revision other than the one that was
checked out. A bundle produced on a maintainer's own machine says only that the maintainer ran it;
these artifacts are the same measurement taken where the maintainer does not choose the input, and
they are what a reader should ask for.

What is still not established by any of this: that the commands in a locally produced bundle ever
ran. The verifier re-derives every digest from the repository, which makes a tampered bundle
detectable, but re-deriving a command digest from a runner's bytes is arithmetic over a file, not
a witness to an execution. Only the CI run closes that, and only for the revision it ran on.

Also check the release-only conditions that are not CI jobs:

- `npm audit --omit=dev` must be clean. That is what ships: two dependencies, Civet pinned
  exactly and `jsonc-parser`. Advisories against `vite5` are expected and are not shipped —
  it is held at 5.x on purpose so `spec/runtime.spec.civet` can put the same questions to
  the Vite 5 path.
- `THIRD_PARTY_NOTICES.md` must still name what `src/vendor/` holds. A file copied from
  somewhere else is redistributed under its own terms, and the notice for it does not
  always travel inside the file — Vitest's lives in that repository's root LICENSE.
- `CHANGELOG.md` names the version and says what moved.
- The version in `package.json` and `package-lock.json` agree.

## Publishing

Nothing publishes on its own. There is no workflow that reaches npm, by choice: the step
that cannot be taken back is taken by a person.

```sh
npm publish --provenance --access public
```

`--provenance` needs a supported CI with OIDC; from a workstation, drop it.
