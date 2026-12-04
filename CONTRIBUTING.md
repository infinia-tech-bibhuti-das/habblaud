# Contributing

Thanks for wanting to contribute to Habblaud! Bug reports, ideas and improvements are welcome.

## Before you start

- For bugs and ideas, check the [issues](https://github.com/marmottajr/habblaud/issues) to see whether the subject has already been reported.
- For larger changes or changes that alter Habblaud's behavior, open an issue to discuss the proposal before implementing it.
- Prefer small, focused changes. If the change affects what appears or happens in the office, describe that behavior in the pull request.

## Setting up the environment

Habblaud requires Node.js 22.12 or newer and npm. After cloning the repository:

```sh
npm install
npm run dev
```

The development office runs at <http://localhost:4747>.

## Text and translations

Habblaud has an interface in Portuguese, English, Spanish and French. Portuguese is the source language:

- All text shown to users (interface, errors, logs, install scripts) is written in Portuguese inside
  `tr()` (`shared/i18n.ts`). Values go through numbered placeholders: `tr('Lendo {0}', [arquivo])`, never a
  template string inside `tr()`.
- The translation key is the Portuguese text itself: changing the text changes the key. Update its translations in
  `shared/locales/` (`en.ts`, `es.ts`, `fr.ts`) or leave them out: untranslated text appears in Portuguese.
- `npm run i18n:check` lists untranslated texts and translations that are no longer used.

## Checking a change

Before opening the pull request, run:

```sh
npm run typecheck
npm test
npm run build
```

If the change modifies a Claude Code plugin, also validate the affected plugin:

```sh
claude plugin validate mod/habblaud
claude plugin test mod/habblaud
```

Use the path of the modified plugin (`mod/habblaud-permissoes` or `mod/habblaud-mensagens`) when applicable.

## Opening a pull request

- Use a clear title and explain the problem, the change and how it was verified.
- Reference the related issue, if any.
- For visual changes, include a screenshot or GIF if it helps show the result.
- Update the **Unreleased** section of `CHANGELOG.md` when the change brings something visible to Habblaud users.
- PRs that touch `shared/world/` or `server/world/` (Habblaud World) must explain what changes in what leaves the
  computer, and the review checks the list in [`docs/world/privacidade.md`](docs/world/privacidade.md) against the
  code. Read [`shared/world/README.md`](shared/world/README.md) first.
- Do not include personal data, credentials or private session content in screenshots, examples or logs.

If anything is unclear, ask in the related issue before heading in a direction that could change the project's behavior.
