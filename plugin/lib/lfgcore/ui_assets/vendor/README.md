# Vendored front-end libraries

Served by `lfg ui` from 127.0.0.1 only (the dashboard loads nothing from other hosts), and only on pages that need them.

| File | What | Source | Licence |
|---|---|---|---|
| `mermaid-12.2.0.min.js.gz` | Renders ```` ```mermaid ```` diagrams in docs, run files and chats | `dist/mermaid.min.js` from the npm package `mermaid@12.2.0` (tarball sha512 `w7nr/SFrLO7BaVTs3dQTvYSV6nYSBj0Yy9DjBhsIJtAcHqRzXSq4Pg32ujHZ/AdWsAMNEvvhbm5dt9E2tOiHzw==`, matching the registry), gzip -9. sha256 of the unpacked file: `a8a6a6f805b074a8261a2825c86f99c8054acb3b35f50bb7e24a4f9f2c3c3b9f` | MIT, see `mermaid-LICENSE.txt` |
| `xterm-6.0.0.min.js.gz`, `xterm-6.0.0.css.gz` | The terminal panel (⌘\` / Ctrl+\`) | `lib/xterm.js` and `css/xterm.css` from `@xterm/xterm@6.0.0` (tarball sha512 `TQwDdQGtwwDt+2cgKDLn0IRaSxYu1tSUjgKarSDkUM0ZNiSRXFpjxEsvc/Zgc5kq5omJ+V0a8/kIM2WD3sMOYg==`, matching the registry), its sourceMappingURL line removed, gzip -9. sha256 of the files as published: `14903579ff54664cd72f8e8699e6961a6272c21863ec1c3b118cdc8af5d4a972`, `854a7c0fb70e8b1a083c16797ab827299fb18744f5ad34f227b48337e33293c6` | MIT, see `xterm-LICENSE.txt` |
| `xterm-addon-fit-0.11.0.min.js.gz` | Sizes the terminal to its panel | `lib/addon-fit.js` from `@xterm/addon-fit@0.11.0` (tarball sha512 `jYcgT6xtVYhnhgxh3QgYDnnNMYTcf8ElbxxFzX0IZo+vabQqSPAjC3c1wJrKB5E19VwQei89QCiZZP86DCPF7g==`, matching the registry), sourceMappingURL line removed, gzip -9. sha256 as published: `ba3ea256ce0620a0992a197d6c9baea64823fc93d8da07a9e366ca9943c18527` | MIT (same licence file) |
| `lottie-light-5.13.0.min.js.gz` | Plays LFG's loading animation (`loader.js`, `loader-data.js`) | `build/player/lottie_light.min.js` from `lottie-web@5.13.0` (tarball sha512 `+gfBXl6sxXMPe8tKQm7qzLnUy5DUPJPKIyRHwtpCpyUEYjHYRJC/5gjUvdkuO2c3JllrPtHXH5UJJK8LRYl5yQ==`, matching the registry; no known vulnerabilities in OSV), gzip -9. The light build: SVG only, no expression evaluation. sha256 of the file as published: `9588432bec30c8ef8200bac4a67d8aaad881047bc2a6c9fa624d90ec96402410` | MIT, see `lottie-LICENSE.txt` |

To update: `npm pack mermaid@<version>`, check its sha512 against `npm view mermaid@<version> dist.integrity`, take `package/dist/mermaid.min.js`, gzip -9 it here under the new version's name, and change `MERMAID_JS` (or `XTERM_JS` / `XTERM_FIT_JS` / `XTERM_CSS`) in `app.js`.
