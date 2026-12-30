# Security

**Please do not open a public issue for a security problem.** Write to <support@snap-ledger.com> with "Security: Real Estate CRM" in
the subject. Say what you found, how to repeat it, and which version you use. Please leave real people's data out of the message.

We answer by e-mail, tell you what we found, and name you in the fix if you wish. Please give us time to publish a fix before you
write about it. Test on an installation of your own, never on somebody else's.

Fixes are made for the newest version. SnapLedger itself is a separate service: problems with it go to the same address.

## If you run the CRM

- Register as the owner before the server can be reached from the internet.
- Use HTTPS, and set `SITE_URL`, `HOST` and `TRUSTED_PROXIES` as in [the install guide](docs/INSTALL.md).
- Never publish the folder `data`, the file `.env` or a backup: they hold your customers' details and the server's secret.
- Keep Node.js and the CRM up to date.
- Suspend or remove people who leave, under Settings, Team. They are signed out at once.
- You decide which personal data is kept, for how long, and who sees it. The privacy laws of your country apply to you.
