# Security policy

Beyond stores customer conversations, contact details and access tokens, so security reports matter to us.

## Report a problem

**Please don't open a public issue.** On GitHub, open the repository's **Security** tab and choose **Report a vulnerability**. Only the maintainers can see the report.

Include what you can:

* what an attacker could do
* the steps or a small example that shows it
* the version or commit, and how Beyond is hosted

Test only on your own copy of Beyond, with made-up data. Don't access other people's data or disrupt a service that others use.

We'll reply through the private report, keep you updated while we work on a fix, and credit you when it is published unless you'd rather we didn't.

## Supported versions

Fixes are made on the `main` branch and in the latest release. Please update before you report.

## If you host Beyond

* Set `BEYOND_ENCRYPTION_KEY`, so connected accounts and channel tokens are encrypted in the database.
* Serve it over HTTPS, and set `TRUST_PROXY=1` only behind your own proxy.
* Set a long random `CRON_SECRET`.
* Leave `BEYOND_ALLOW_PRIVATE_URLS` off in production. It turns off the protection against requests to private networks.
* Never commit `.env`. If a key leaks, replace it with the provider straight away.
