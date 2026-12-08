# Skulpt 1.2.0 (vendored, pinned)

Used only by the « Défis de code » verification worker (`/js/code-challenge-worker.js`). Ordinary Code Pratique
(« Exécuter ») still loads Skulpt from skulpt.org and is unchanged.

| | |
|---|---|
| Package | `skulpt` 1.2.0 on the npm registry (published 2021-03-25), repository https://github.com/skulpt/skulpt |
| Tarball | https://registry.npmjs.org/skulpt/-/skulpt-1.2.0.tgz |
| Tarball integrity (npm `dist.integrity`, verified on download 2026-12-08) | `sha512-T0cv0sdSOXLlIJTuyXSeYJ3TFdWYSZfX2PcBLpRKrKZ3dTbVQXRMiYudSuko2xzcyMif47DS2ShatCwjCbsSsA==` |
| Tarball SHA-1 (npm `dist.shasum`, verified) | `ee37764be9d75811f69bd4e573dbdecbd1743a80` |
| License | MIT (`LICENSE`, copied unmodified from the package; includes the Python Software Foundation notice) |

Files copied unmodified from `package/dist/` of that tarball:

| File | Bytes | SHA-256 |
|---|---|---|
| `skulpt.min.js` | 559460 | `1a319d8eedf314dba5af2444313e3cf2ac072a335df0f5100277e8f49b64eae9` |
| `skulpt-stdlib.js` | 407300 | `e3ecccbc17c6164d19ed3c5561aaaeb752c38c8efa2d88b62b5fb7a7e1b086a7` |
| `LICENSE` | 1579 | `e407544486b5cff8bdb1faa9930ae5d980fd363d1003d3a032f9915674da0fa9` |

Nothing downloads these files at build or start time: they are committed. To upgrade, download a new **pinned**
version from the npm registry, verify its `dist.integrity`, copy the two `dist` files and `LICENSE`, update this table,
bump `WORKER_URL`'s `?v=` in `public/js/code-challenges.js`, and re-run `tests/learning-code-challenges.test.js`.

Checked on 1.2.0: no network calls in `skulpt.min.js` (no `fetch`/`XMLHttpRequest`); Python 3 mode; no `EOFError`
class (the worker raises `RuntimeError('EOF when reading a line')` instead); `input()` prompts are not printed when
`inputfunTakesPrompt` is set; no `match`/`case` support.
