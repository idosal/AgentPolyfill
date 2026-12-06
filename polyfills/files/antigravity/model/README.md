# Antigravity Files ticket

A call can pass the server's consent check once with a fresh ticket matching its digest. The digest covers the arguments, configured server and save settings. Claiming the ticket removes it even when the digest differs or the ticket has expired. A missing or unrelated nonce leaves an outstanding ticket available for its owner.

The bounds are one conversation, one ticket and two call digests. The ticket is fresh through 60 minutes from issuance. The hook issues it with the native `force_ask` card. Antigravity owns the decision to forward the call. A decline withholds the call, and the conversation's Stop or PreInvocation cleanup revokes an unused ticket. Redemption checks possession and digest. It receives no separate card decision or caller conversation ID.

Production observations cover the hook result, on-disk ticket, redemption, expiry, cleanup, changed arguments, server and settings, and repeat claims. The model treats the claim by rename as atomic. Packaged tests cover eager and wrapped calls, simultaneous claimants, tool filters, card text and upstream call counts. [Antigravity plugin tests](../test/plugin-test.ts)

## Bundled copies

`BundledTickets.tla` represents two serving plugins, one conversation and one distinct nonce per plugin. The property `TicketBoundToOwner` requires each successful redemption or turn cleanup to affect only the issuing plugin's tickets. The control maps both plugins to one ticket folder. The witness allows an owner to redeem its own ticket. The packaged [copy regression](../test/bundle-test.ts) presents one owner's nonce to the other and runs the other owner's Stop hook before redeeming the original ticket.
