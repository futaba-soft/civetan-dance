# Writing a module runtime

Pass a runtime to `--module-adapter <path>` when civetan-dance should use a
custom module graph, alias scheme, or virtual file system. To use only a
different TypeScript loader, start civetan-dance under that loader as described
in the README.

```js
export const apiVersion = 1
export default ({ apiVersion, project, host }) => Promise<{
  resolveModule(specifier, from) -> Promise<string | null>
  importModule(specifier, from)  -> Promise<module namespace>
  close()                        -> Promise<void>
}>
```

Export `apiVersion = 1` and a default factory. civetan-dance checks the version
before calling the factory and verifies that its result provides all three
methods.

## Resolution and loading

`specifier` is either an absolute path or a module specifier. Resolve
non-absolute specifiers from `from` according to the runtime's rules. Under ESM
rules, a relative specifier starts with `./`; `a/b.ts` is bare.

`from` is an existing absolute path. Resolving from it allows dependencies
installed beside a spec to be found.

Keep `resolveModule` and `importModule` separate:

- `resolveModule` returns a resolved string or `null` when the name does not
  exist from that location.
- `importModule` loads the module and returns its namespace. Loading errors must
  propagate rather than appear as unresolved names.

## Cleanup

`close` may be called more than once. Every call must return the first call's
result, including its rejection. No imports occur after `close`.

## Host capabilities

The factory receives these native Node.js operations:

```js
host.resolveNative(specifier, from) -> Promise<string | null>
host.importNative(specifier, from)  -> Promise<module namespace>
```

Use them only when the runtime needs Node's resolution. The bundled Vite adapter
does not. They are provided because `import.meta.resolve` does not reliably
support an arbitrary parent URL on every supported Node.js version.

civetan-dance remains responsible for Civet compilation settings, framework
identity checks, setup lifecycle, and failure reporting. The runtime only
resolves and loads modules.

The `?civetan-resolve=` query is an internal implementation detail and may
change without notice. Spec paths containing a literal `?` are unsupported.

Implementation notes for the bundled adapters are in
[`src/adapters/README.md`](https://github.com/futaba-soft/civetan-dance/blob/main/src/adapters/README.md).
