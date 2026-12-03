#!/bin/sh
# Fills an empty database with sample tasks for screenshots. Usage: BORED_DATABASE_URL=... BORED_PORT=... scripts/sample.sh
set -e
cd "$(dirname "$0")/.."
URL=http://127.0.0.1:${BORED_PORT:-4800}/api
add() { curl -s -X POST "$URL/items" -H 'content-type: application/json' -d "{\"ask\":\"$1\"}" | node -pe 'JSON.parse(require("fs").readFileSync(0)).id'; }
comment() { curl -s -o /dev/null -X POST "$URL/items/$1/comments" -H 'content-type: application/json' -d "{\"body\":\"$2\"}"; }

DONE=$(add 'Customers were charged twice when payment retried')
bin/board-set "$DONE" --as api-agent --state done --area Payments --p critical --impact high --title 'Stop double charges on payment retry' --outcome 'Retries reuse the idempotency key. No double charges in 3 days.' > /dev/null
BANNER=$(add 'The old free-shipping banner is still on the cart page')
bin/board-set "$BANNER" --as web-agent --state backlog --area Checkout --p 4 --title 'Remove the old free-shipping banner' > /dev/null
EXPORT=$(add 'Support needs to export orders as CSV')
bin/board-set "$EXPORT" --as api-agent --state work --area Orders --p medium --impact medium --title 'Export orders as CSV' --why 'Support copies orders by hand into spreadsheets.' > /dev/null
SEARCH=$(add 'Search takes 3 seconds on mobile')
bin/board-set "$SEARCH" --as perf-agent --state work --area Search --p high --impact medium --title 'Load search results in under 1 second' --why 'Mobile search takes 3 s; half of searches are on phones.' --waiting-on 'index rebuild' > /dev/null
CART=$(add 'People lose their cart when sign-in expires during checkout')
bin/board-set "$CART" --as web-agent --state work --area Checkout --p critical --impact high --title 'Keep the cart when sign-in expires' --why 'Shoppers whose session times out mid-checkout lose their cart.' > /dev/null
MESSAGE=$(add 'The empty cart page just says Empty. Write something better.')
bin/board-set "$MESSAGE" --as web-agent --state work --area Checkout --p high --impact low --title 'Rewrite the empty-cart message' --why 'The page only says Empty, with no way back to shopping.' > /dev/null
bin/board-reply "$MESSAGE" "Two drafts are on the preview site:

1. **A**: Your cart is empty. Keep shopping.
2. **B**: Your cart is empty. See today's deals.

Both add a button back to the home page." --as web-agent > /dev/null
comment "$MESSAGE" 'B, but link to deals only when there are any.'
bin/board-reply --ask --action 'Ship draft B?' "$MESSAGE" "Done on the preview site. When there are no deals, B falls back to A's text.

Should I ship it?" --as web-agent > /dev/null
echo "$MESSAGE"
