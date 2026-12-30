# Contributing

Bug reports, translations, documentation and code are welcome.

## Reporting a bug

Say what you did, what you expected, what happened, and your versions of the CRM and Node.js. Use made-up names: no real customers
in an issue or a screenshot. Security problems go to [SECURITY.md](SECURITY.md), not into an issue.

## Changing the code

Please open an issue first for anything larger than a fix, so that nobody works in vain.

```sh
pnpm install
pnpm dev          # http://localhost:3000
pnpm typecheck
pnpm test
pnpm check        # the core is unchanged, the licences fit
```

The journeys in a real browser: `cd apps/web && npx playwright install chromium && npx playwright test`.

A few rules:

- **A change comes with a test** that fails without it. The tests use a real database; nothing is pretended.
- **Permissions are checked on the server.** Hiding a button is not a check.
- **Money is whole numbers** in the smallest unit of its currency, never a decimal fraction.
- **Every word on the screen is in English, Arabic, Russian and Chinese.** If you do not speak one of them, say so in the pull request.
- **A new package** needs a licence that goes with the AGPL. Run `node scripts/check-licences.mjs --write`.
- **A new source file** starts with `SPDX-License-Identifier: AGPL-3.0-or-later`.
- **A new photo** needs a source and a licence in [PHOTOS.md](PHOTOS.md).

## The core

`packages/crm-core` and `packages/crm-ui-core` are a copy of a core that SnapLedger runs too. They stay identical, and `pnpm check`
fails when a file there differs. If your change belongs there, describe it in an issue or a pull request; we make it in the core, and
it comes back here with the next version. In a copy of your own you may of course change everything.

## The contributor agreement

Before the first pull request is merged we ask you to agree to a [contributor agreement](CONTRIBUTOR_AGREEMENT.md). It is still a
draft; until it is final we take in reports and suggestions, and hold code from outside.
