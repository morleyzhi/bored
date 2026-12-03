# Bored

Bored is a task board for you and your coding agents. It runs on your machine: one Node server on 127.0.0.1 and a Postgres database.

You add tasks and comments in the browser. The server sends each one to your agents through a shell command you configure. Agents claim tasks, update cards and reply with the scripts in `bin/`, and the open tab shows each change as it is written.

![The board with a task open](docs/detail.png)

## Requirements

- Node 22 or later.
- Postgres 14 or later that the current user can reach. The default URL is `postgres://localhost/bored`.
- macOS only for desktop notifications (`BORED_NOTIFIER=mac`). Everything else runs anywhere Node and Postgres do.

## Setup

```sh
npm install
createdb bored
npm run migrate
npm start            # http://127.0.0.1:4800
```

`npm start` also applies the migrations. Running them twice changes nothing.

## Configuration

Settings come from environment variables, or from a `.env` file in the repo (copy `.env.example`). Variables set in the shell win over the file; `BORED_ENV_FILE` points at a different file.

| Variable | Default | What it does |
| --- | --- | --- |
| `BORED_DATABASE_URL` | `postgres://localhost/bored` | The Postgres database. |
| `BORED_PORT` | `4800` | The port on 127.0.0.1. |
| `BORED_OWNER` | `owner` | The name your messages are posted as. Agents can't post with it. |
| `BORED_AGENT` | `agent` | The name agents post as when they leave out `--as`. |
| `BORED_RELAY_COMMAND` | empty | A shell command that gets each alert for your agents on stdin. Empty means alerts are only logged. |
| `BORED_REPLY_HOOK` | empty | A shell command that gets each agent reply as JSON on stdin (`itemId`, `title`, `author`, `body`). |
| `BORED_NOTIFIER` | `off` | `mac` shows a desktop notification for each agent reply, through `terminal-notifier`; clicking one opens the task. Without `terminal-notifier` it shows none, because an `osascript` banner opens Script Editor when clicked. The board page also notifies while it is open. |
| `BORED_PR_URL` | empty | Turns PR numbers like `#1234` into links: the number is appended to this URL, e.g. `https://github.com/you/repo/pull/`. Empty leaves them as text. |
| `BORED_UPLOADS` | `uploads/` | Where pasted images are saved. |
| `BORED_LOCAL_IMAGE_DIRS` | empty | Folders, separated by `:`, whose images get thumbnails when a message cites their absolute path (`/path/shot.png` or `~/path/shot.png`). Only png, jpg, gif and webp files under these folders are served, after resolving symlinks; paths with `..` are refused. Image URLs in messages get thumbnails without it. |
| `BORED_TIMEZONE` | the machine's | The day boundary for Today and This week. |
| `BORED_ALERTS` | empty | `log` only logs alerts and notifications, for a second copy you test with. |

## How agents get tasks

When you create a task, comment, retitle it, or change its state, priority or impact, the server adds a row to `board_alerts` and runs `BORED_RELAY_COMMAND` with the alert on stdin. A command that exits non-zero is retried every minute, up to 5 times. Each alert names the task, includes what you typed, lists the paths of any pasted images, and ends with the command to reply. The alert for a new task also gives the command to claim it.

Two relay commands, for example:

```sh
# Append every alert to a file an agent watches.
BORED_RELAY_COMMAND='cat >> ~/bored-alerts.txt'

# Type each alert into an agent CLI running in the tmux session "agents".
BORED_RELAY_COMMAND='tmux send-keys -t agents "$(cat)" Enter'
```

## How agents reply

Agents use the scripts in `bin/`, which read the same settings as the server.

```sh
bin/board-set <task-id> --as <agent> --state work --area <area> --p <critical|high|medium|low> --impact <high|medium|low> --title "<title>" --why "<why>"
bin/board-reply <task-id> "<text>" --as <agent>
bin/board-reply --ask [--action "<question>"] <task-id> "<text>" --as <agent>
bin/board-split <task-id> "<subtask>" ["<subtask>" ...] --as <agent>
```

- `board-set` claims a task and writes its card. `--state work` also sets the holder to the agent. It takes `--title`, `--why`, `--action`, `--state` (`you`, `work`, `backlog` or `done`), `--holder`, `--area`, `--p` (`critical`, `high`, `medium` or `low`), `--impact` (`high`, `medium` or `low`), `--outcome`, `--waiting-on` and `--cmd`; an empty value clears a field. Names are read in any case, and the old numbers still work: priority 0-1 is critical, 2 high, 3 medium, 4-9 low; impact 7-10 is high, 4-6 medium, 0-3 low. Critical tasks sort first. A task can't be marked done without an impact.
- `board-reply` posts to the task's thread. With `--ask`, it also moves the task to Needs you and puts `--action` on the card, or the reply's last question if there is no `--action`.
- `board-split` adds subtasks, numbered after the parent (`M3.1`, `M3.2`).

Your tasks get `M` ids (`M1`, `M2`). Agent comments don't send alerts.

Replies render Markdown: `-` and `1.` lists, `**bold**`, `` `code` ``, fenced code blocks and links. Raw HTML shows as text. A phrase you have to paste somewhere, such as into an agent's chat, goes in its own fenced block marked `copy`, which shows as a read-only field with a Copy button:

````
```copy
approve the checkout fixes
```
````

### Writing cards

Each card field has one use:

- **Ask**: what you typed, stored as typed. Until an agent sets a title, the card shows its first line.
- **Title**: what the task is, in about 8 words. At most 64 characters.
- **Why**: what and why, from the ask. The card shows 2 lines of it.
- **Action**: the one decision you make or the next step. At most 80 characters, e.g. `Merge #123 now?`
- **Comment**: everything else: what changed, links, options.

`src/limits.json` holds the limits. They apply only to what agents write, and the scripts reject longer text with the limit and an example.

## Approvals

An agent can ask you to approve one action on one target. You approve or decline in a paired browser, and the agent acts only after `board-approval-check` confirms it. Approvals are off until you turn them on:

```sh
psql bored -c "update board_config set value = 'true' where key = 'approvals_enabled'"
```

```sh
bin/board-reply --approve post_review --target app#123@abc1234 M3 "Drafted the review. Approve to post it." --as <agent>
bin/board-pair                  # prints a one-time code (10 minutes) to enter on the board
bin/board-pair --list           # pairings, active or revoked
bin/board-pair --revoke <id|all>
bin/board-approval-check <id>   # prints the record and marks it used; exits 1 if it is used, declined or its pairing is revoked
```

- `src/approvals.json` lists every allowed action and the shape of its target. `board-reply` rejects any other action or target.
- The server accepts a decision only with the pairing cookie (HttpOnly, SameSite=Strict; Postgres keeps only its SHA-256), an `Origin` of this server, and approvals on. Anything else gets 403.
- Approve and Decline turn into the decision ("Approved 2:13 PM") in the same spot, and neither pane scrolls. When a decision leaves the task with no open request and no unanswered `--ask` (an `--ask` comment newer than your last comment), the server moves it to In progress in the same transaction, with `Approved; waiting on <agent>` or `Declined; waiting on <agent>` on the card. The next `--ask` or `--approve` brings it back to Needs you.
- Each request is decided once, and every decision is a row in `board_approvals`, which a trigger keeps from being deleted or rewritten.

Approvals do not stop a process running as your user: it can write to Postgres or read the browser's cookies. With `BORED_NOTIFIER=mac`, each new pairing shows a notification with the command to revoke it.

## Tests

```sh
npm test
```

`scripts/test.sh` creates a throwaway `bored_test` database, starts a server on port 4802 with alerts only logged, and runs `tests/*.test.mjs`.

## Screenshot

`scripts/sample.sh` fills an empty database with sample tasks and prints the id of the task to open. `scripts/screenshot.mjs <task-id> <port>` writes screenshots to `docs/`.

```sh
createdb bored_sample
export BORED_DATABASE_URL=postgres://localhost/bored_sample BORED_PORT=4811 BORED_ALERTS=log BORED_OWNER=you
npm start &
sleep 1
node scripts/screenshot.mjs "$(scripts/sample.sh)" 4811
```

## Design

`docs/DESIGN.md` has the design rules. `public/components.js` holds the components, `public/style.css` the tokens, and http://127.0.0.1:4800/components shows each component.
