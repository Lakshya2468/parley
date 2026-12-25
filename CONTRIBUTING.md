# Contributing to Beyond

Thanks for helping. Bug reports, fixes, new channels, new integrations and better docs are all welcome.

## Before you start

* **Found a bug or have an idea?** Open an issue first, unless the fix is small. It saves you from writing something that can't be merged.
* **Found a security problem?** Don't open an issue. See [SECURITY.md](SECURITY.md).

## Set up

You need Node.js 22.11 or newer. No database server or AI key is needed: Beyond creates an embedded database, and runs in demo mode without a key.

```bash
git clone https://github.com/Lakshya2468/parley.git
cd parley
npm install
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
npm run dev                   # http://localhost:4321/app
```

[CLAUDE.md](CLAUDE.md) explains the architecture, the conventions, and how to add a channel or an action. It is written for AI coding agents, but it is the best map for people too.

## Make a change

1. Fork the repository and create a branch from `main`.
2. Keep the change focused. One fix or feature per pull request.
3. Add a test that fails without your change. Third-party services are mocked in `tests/support/`.
4. Run the checks:

   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   ```
5. If you changed the database schema, run `npm run db:generate` and commit the new file in `drizzle/`.
6. Add a line to [CHANGELOG.md](CHANGELOG.md) under "Unreleased" if people using Beyond will notice the change.
7. Open a pull request that says what changed, why, and how you tested it.

## Ground rules for code

* Never commit `.env`, keys, tokens or real customer data.
* Requests to addresses that users type in must go through `safeFetch`, which blocks private networks.
* Dashboard routes must check permissions and write to the audit log.
* Keep dependencies few. Explain any new one in the pull request.
* Text in the interface is short, plain and in sentence case.

AI tools are fine to use. You are responsible for understanding and testing what you submit.

## License

Beyond is licensed under the [GNU Affero General Public License v3.0](LICENSE). By contributing, you agree that your contribution is licensed under the same terms, and you confirm that you have the right to submit it.

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
