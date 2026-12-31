# Install guide

Everything is set by environment variables or by a file named `.env` in the main folder. Every one is optional.
[`.env.example`](../.env.example) lists them all; copy it to `.env` to start.

## On your own computer

Node.js 22 or newer and pnpm 9:

```sh
git clone https://github.com/daoile/real-estate-crm
cd real-estate-crm
pnpm install && pnpm start
```

The first start builds the pages, which takes from some seconds to a few minutes; later starts are immediate. Open
<http://localhost:3000/office> and register: **the first person to register is the owner**. Everybody else comes by invitation.

## With Docker

```sh
git clone https://github.com/daoile/real-estate-crm
cd real-estate-crm
docker compose up -d
```

The first start builds the pages, which takes a few minutes. Then open <http://localhost:3000/office> and register.

- **Settings** go into a file named `.env` beside `compose.yaml`; run `docker compose up -d` again after a change. For the internet
  you need `SITE_URL` and `TRUSTED_PROXIES`, as below.
- **It answers to this computer only.** A web server with HTTPS on the same machine reaches it at `127.0.0.1:3000`. `PORT=8080`
  chooses another port. `LISTEN=0.0.0.0` opens it to the network; register as the owner before you do that.
- **The data** is in the volume `crm-data`. To back it up: `docker compose stop`, then
  `docker compose run --rm --no-deps --user root -v "$PWD":/backup crm tar czf /backup/crm-data.tgz -C /data .`, then `docker compose start`.
- **Updates**: make a backup, then `git pull && docker compose up -d --build`.
- **The owner forgot the password**: `docker compose exec crm node scripts/owner-password.mjs`.

## On the internet

1. **Register as the owner first**, before anybody else can reach the server.
2. Tell the CRM its address, and let it listen to this computer only:

   ```sh
   SITE_URL=https://homes.example.com
   HOST=127.0.0.1
   TRUSTED_PROXIES=1
   ```

3. Put a web server with HTTPS in front. With [Caddy](https://caddyserver.com) this is the whole configuration:

   ```
   homes.example.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

4. Keep it running. With systemd, `/etc/systemd/system/real-estate-crm.service`:

   ```ini
   [Unit]
   Description=Real estate CRM
   After=network.target

   [Service]
   User=crm
   WorkingDirectory=/srv/real-estate-crm
   ExecStart=/usr/bin/env pnpm start
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

It needs a server that keeps running and keeps its disk. A host that starts a fresh copy for every visitor does not suit it.

### SITE_URL: the one address it answers at

- **Not set**: signing in works at whatever address you open the server, `http://localhost:3000`, `http://127.0.0.1:3000` or its
  address in your network.
- **Set**: signing in works at that address only, and invitation links start with it. Opened anywhere else, the sign-in page says
  "This CRM is set to another address" and names this setting. Write it as people type it, with `https://` and without a path.

### TRUSTED_PROXIES: whose tries are counted

Sign-in and enquiries are limited per visitor. Behind a web server of yours, set the number of servers in front, usually 1. Without
it all visitors look like one, and one person's wrong passwords lock out everybody. Set too high, a visitor can invent their address.

## The database

Without a setting the CRM keeps a PostgreSQL database of its own inside the folder `data`. It suits one server and one agency.

To use a PostgreSQL server of yours, create an empty database and set:

```sh
DATABASE_URL=postgres://user:password@localhost:5432/crm
```

The tables are made at the first start. Data does not move from the folder to the server by itself: choose before you begin.

## Photos and files

They are in `data/files`. To keep them in a bucket of Amazon S3, or of a service that speaks the same language, set `S3_BUCKET`,
`S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, and `S3_ENDPOINT` for a service other than Amazon's. Keep the bucket
private: the CRM hands out each file itself.

## Backups

Backups are yours to make. What to copy:

| You use | Copy |
|---|---|
| The built-in database | The whole folder `data`, **while the CRM is stopped** |
| Your own PostgreSQL | A `pg_dump` of the database, and the folder `data` |
| An S3 bucket | The bucket as well |

`data` also holds the server's secret, unless you set `AUTH_SECRET`. Without the secret everybody has to sign in again. A backup
holds your customers' details: keep it as safe as the server. Try once to start the CRM from a copy (`DATA_DIR=/path/to/copy`).

## Updates

Make a backup, then:

```sh
git pull
pnpm install
pnpm start
```

## Somebody forgot the password

- **A colleague**: the owner makes a password link under Settings, Team.
- **The owner**: run `pnpm owner-password` on the server. It prints a link that works once, within the hour.

## Connecting SnapLedger

The CRM needs no connection. For an agency that wants commission invoices, accounting, VAT and WhatsApp assistants:

1. Write to <support@snap-ledger.com> with the name of your agency. The connection is opened by hand, and you get a code.
2. Put it into `.env` as `SNAPLEDGER_CONNECTION=…` and start again.
3. The owner opens Settings, Connect, and signs in to SnapLedger. The page counts what would move (listings, photos, customers,
   deals in progress), names what cannot move yet, and what stays here (open enquiries, viewings to come, finished deals and
   customers' files). Nothing has moved so far.
4. Press "Move to SnapLedger". Both sides are counted again. Only when they are equal does the office switch over; otherwise you go
   on here, and the page says what is missing.

From then on your team signs in with its SnapLedger logins. The data on your server stays as it was on the day of the move. "Use
this server again" in Settings goes back to it; so does `SNAPLEDGER_CONNECTION=off` when SnapLedger cannot be reached. What was
done in SnapLedger in between does not come back.

## When something does not work

| What you see | What to do |
|---|---|
| "This CRM is set to another address" | Open the address in `SITE_URL`, or change the setting and start again |
| "The CRM is running already" | One start at a time on one `data` folder: stop the other, or set `DATA_DIR` |
| The port is taken | Set `PORT` |
| "This agency works in SnapLedger, and SNAPLEDGER_CONNECTION is not set" | Put the code back, or set it to `off` |
| "Too many tries" for everybody at once | Set `TRUSTED_PROXIES` |
| A listing is not on the website | Open it in the office: it says what is missing |
