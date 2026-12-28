# TripFlow security policy

## Reporting a vulnerability

[Report a vulnerability privately](https://github.com/AndZas/TripFlow/security/advisories/new). Keep vulnerability details out of public issues and pull requests.

Include the affected component, release or commit SHA, the access you expected, what actually happened and the shortest steps to reproduce it using your own test data. For a deployed Python API, include `info.version` from `/openapi.json`. Fixes go into `main`.

Remove authorization headers, cookies, invitation links, email addresses and other people’s trip details from examples. If you find an exposed key, share the path and commit while withholding the key itself.

## If a credential or invitation leaks

- **Python API key** — Revoke the key in the portal’s access key panel, issue a replacement and update the backend configuration.
- **Board invitation** — The owner can generate a new invitation link. The old link stops working. Existing members retain access.
- **Provider key** — Revoke it with the provider and update the service environment.

## Demo privacy

The local demo is for test accounts on one computer. Keep its port private.

The [GitHub Pages planner](https://andzas.github.io/TripFlow/) stores sample trips and profiles in this browser. Anyone using this browser profile can reopen a trip by entering the same email. Both Pages interfaces ignore the password field. The [API portal demo](https://andzas.github.io/TripFlow/api/) keeps its own data in the current tab. Never enter real passwords or keys in either demo. Use sample data and reset the demo when you finish on a shared computer.
