# Markdown dependencies

Bundled locally for offline PDF notes; no scripts are loaded from a CDN.

- Marked 18.2.0: https://github.com/markedjs/marked — MIT (`MARKED-LICENSE`).
- DOMPurify 3.4.17: https://github.com/cure53/DOMPurify — Apache-2.0 or MPL-2.0 (`DOMPURIFY-LICENSE`).

Official npm tarball URLs and SHA-256 hashes are recorded in `provenance.json`. The ESM files are copied unchanged from those archives. Parsed Markdown is sanitized before insertion, with a limited set of Markdown elements and attributes.
