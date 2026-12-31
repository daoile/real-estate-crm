# Daoile Real Estate CRM

A free, open-source website and CRM for property agencies: listings, enquiries, viewings, deals and commissions. Built by Daoile.
Runs on its own, or with SnapLedger for invoices, accounting, VAT and WhatsApp assistants.

See it live: <https://realestate.snap-ledger.ai>, a made-up agency in Dubai, running with SnapLedger.

![The website of an agency: search, latest homes](docs/images/website.jpg)

## Your website and your office are one thing

A buyer asks about a home on your website. The enquiry is in your office a second later, with the home it is about, on the desk
of the broker who has that listing. From there it becomes a viewing, a deal, and a commission you can follow until it is paid.
Nobody types anything twice.

It is made for **property agencies that sell and let homes**: a broker working alone, or a team with a manager and somebody for
the money. And it is for **the developers who build for them**: a complete, readable starting point in TypeScript.

## What you get

**A website in four languages.** English, Arabic (right to left), Russian and Chinese. Search by area, bedrooms, price and type; a
page for every home; your name, logo, colour and words, typed in Settings.

![On a phone, in Arabic, Russian and Chinese](docs/images/languages.jpg)

**Listings that stay correct.** Ready, off-plan, rental and commercial. A listing without its advertising permit number, or whose
permit has run out, is not shown on the website, and the office says why. The owner's name, the unit and the lowest price are
seen by your team only.

![Listings in the office](docs/images/listings.jpg)

**Enquiries nobody forgets.** Who asked, about which home, who has it, when to speak to them again. Call, WhatsApp, book a viewing
or open a deal from the same card.

![Enquiries](docs/images/enquiries.jpg)

**Deals, step by step.** Viewing, offer, no-objection certificate, transfer, keys: each kind of deal has its own steps, with the
documents you asked for and a timeline of who did what.

![A deal with its steps and its commission](docs/images/deal.jpg)

**Commissions without a spreadsheet.** The price agreed, the rate, the broker's share, the day it is due, what has come in. The
register exports to CSV.

![The commission register](docs/images/commissions.jpg)

**A team with clear limits.** Owner, manager, broker, finance, or somebody who only reads. People come by your invitation. What
each may do is checked on the server, for every call.

**Your data on your computer.** The database, photos and files are in one folder that you can copy. No account, no key, no other
service.

## Run it in five minutes

With [Docker](https://docs.docker.com/get-docker/):

```sh
git clone https://github.com/daoile/real-estate-crm
cd real-estate-crm
docker compose up -d
```

Without Docker you need [Node.js 22 or newer](https://nodejs.org) and [pnpm](https://pnpm.io/installation).

```sh
git clone https://github.com/daoile/real-estate-crm
cd real-estate-crm
pnpm install && pnpm start
```

- The website: <http://localhost:3000>
- The office: <http://localhost:3000/office>. The first person to register is the owner.

It comes with a made-up agency and ten sample listings, so there is something to look at. Take the samples away in one step in
Settings, write your agency's name, and add your first listing.

Putting it on the internet, PostgreSQL, S3, backups and updates: **[the install guide](docs/INSTALL.md)**.

Does it help your agency? A star on GitHub helps the next one find it.

## On its own, or with SnapLedger

| | On its own | With SnapLedger |
|---|---|---|
| Website, listings, enquiries, viewings, deals | ✓ | ✓ |
| Commission rates, shares, register, CSV | ✓ | ✓ |
| Team and permissions | ✓ | ✓ |
| Commission invoices made from the deal | | ✓ |
| Accounting: the invoice and its payment in your books | | ✓ |
| VAT on the invoice and in your books | | ✓ |
| WhatsApp assistants | | ✓ |
| Where the data is | Your server | SnapLedger |

The CRM is complete without SnapLedger and stays free. If you want your commissions invoiced and booked, write to
<support@snap-ledger.com> with the name of your agency; the connection is opened by hand. In Settings you then see what would
move, before anything does. The office switches over only when both sides count the same, and nothing on your server is deleted.

## What it does not do

It does not send listings to property portals, talk to a land department, show maps, or give property owners a login. It sends no
e-mail by itself: an invitation is a link you copy and send. It does not pay brokers; it shows what each one earned.

## Making it yours

Your name, texts, logo, colour, currency and time zone are in Settings; no code is needed.

| Folder | What is in it |
|---|---|
| `apps/web` | The website, the office and the server (Next.js) |
| `packages/property` | What makes it a property agency's: listings, kinds of deal, commission, words, samples |
| `packages/crm-core`, `packages/crm-ui-core` | The general CRM underneath, shared with SnapLedger; see [CONTRIBUTING.md](CONTRIBUTING.md) before changing it |

`pnpm dev` starts it for working on the code, `pnpm test` runs the tests, `pnpm check` checks the core and the licences.

## Licence

Copyright (C) 2026 DAOILE CONSULTING - FZCO. Free software under the [GNU Affero General Public License](LICENSE), version 3 or
any later version (`AGPL-3.0-or-later`), without any warranty. It covers all code here, `packages/` included.

In plain words, with the licence itself having the last word:

- Use it for your agency, commercially, for free. Filling in listings, texts, a logo and colours is not changing the code.
- If you change the code and let others use the result, over the internet too, you must offer them your changed source code under
  the same licence. Put its address in `apps/web/lib/product.ts`; the website's footer links to it.
- Whoever installs it is responsible for its backups, its access and the privacy of the people in it.

"Daoile", "SnapLedger" and their logos are not part of the licence: see [TRADEMARKS.md](TRADEMARKS.md). The photos have
[their own licence](PHOTOS.md), and so do [the packages it is built with](THIRD_PARTY_LICENCES.md).

Found a security problem? Please write to us privately: [SECURITY.md](SECURITY.md).
