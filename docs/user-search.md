# User search

The Users list has a search box that matches against both the MXID and the display name.

By default it does a substring match: type `bot` and you get every user whose MXID or display name contains "bot". Prefixing the term with `!` inverts that. `!bot` returns the users whose MXID and display name both lack "bot".

To exclude several terms at once, start each one with `!`: `!telegram !signal !whatsapp` hides every user whose MXID or display name contains any of them. The text between two `!` marks is one term, spaces included, so `!telegram bridge` still excludes only the exact phrase "telegram bridge". Matching is case-insensitive.

Reverse search is heavier than a normal one. To exclude matches it scans the full user list instead of asking the server for a filtered page, so it runs slower, and the search box swaps its magnifying glass for an hourglass while it works. Paging forward reuses the scan already done; paging backward to an earlier page, coming back to the list, refreshing it, or editing a user scans again, so the results reflect the current users. The behavior is the same on native Synapse and on MAS-backed deployments.
