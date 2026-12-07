# Shop action authorization tests

**English** · [Deutsch](role-tests.de.md)

Tested on 7 December 2026 with synthetic guest, customer and flagged administrator sessions, temporary databases and the shop's actual handlers. The native matrix also uses a second customer to check record ownership. The tests compare the published action catalog with an independent list of expected permissions. A new unclassified action fails the suite.

## Native C++ shop

All **46 registered actions** ran through the storefront action endpoint, versioned HTTPS API and MCP. Each cell below is the number of outcomes **per transport**. Across the three transports, all **414** outcomes matched expectations.

| Session | Completed | Denied by role | Sign-in state or WebAuthn challenge required |
| --- | ---: | ---: | ---: |
| Guest | 13 | 30 | 3 |
| Customer | 26 | 15 | 5 |
| Administrator | 41 | 0 | 5 |

The catalog contains 16 publicly reachable actions, 14 customer actions, 15 admin actions and one owner-or-admin task lookup. A public authentication endpoint can require a valid challenge. The matrix checks that refusal separately. The storefront, API and MCP returned the expected results for another customer's orders, payment status, invoice downloads, invoice email jobs and recordings. Signed-in browser tests separately completed enrollment and verification with a virtual authenticator. [Every native action and expected role](../native/test_role_matrix.py)

## Hosted Worker

All **18 shop actions** ran through the HTTP action endpoint and the WebSocket handler. All **108** primary role decisions matched. In addition, the tests exercised five admin HTTP aliases, uploads and catalog downloads, four guarded page routes, passkey endpoints and the two read-only inspector tools over REST and MCP.

| Session | Allowed per transport | Denied per transport |
| --- | ---: | ---: |
| Guest | 3 | 15 |
| Customer | 7 | 11 |
| Administrator | 18 | 0 |

A guest could fill a cart and obtain a price quote. Applying personal credit and placing an order required sign-in. Account addresses and receipts were visible only to their owner through customer routes. Revoking an admin flag also took effect on an already-connected WebSocket. Replaying a 34 EUR voucher order produced one receipt and left 66 EUR of the original 100 EUR. [Hosted action matrix](../tests/role-matrix.test.mjs) · [Browser checkout](../tests/browser_hosted_checkout.py) · [Browser passkeys](../tests/browser_hosted_keys.py)

## Reproduce

From the repository root, run `make -j2 test` for the native suite and `npm ci && npm test` for the Worker suite. The workflow includes HTTPS Chromium fixtures using virtual authenticators. It also tests Linux filesystem isolation in a separate job. The payment and email cases in the role matrix use demo orders and local jobs. No money or email was sent. [CI workflow](../.github/workflows/test.yml)
