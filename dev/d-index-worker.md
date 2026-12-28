# Running the D-index worker

D-index values are computed by `scripts/schedule/update-d-index.ts`. We run one copy of it inside tmux, on the same server as the [FUJI worker](./fuji-workers.md). It works through the `DIndexJob` queue one dataset at a time, oldest first.

Unlike the FUJI worker, which goes through the scholardata.io API, this one connects straight to the database. The server must be able to reach the database host (the GitHub Actions version connects through Tailscale).

## Before you start

On the server, from the project folder:

1. Stop the worker if it's already running: attach to its session, press `Ctrl-C`, then type `exit`.
2. Pull the latest code: `git pull`.
3. Run `pnpm install`, which also regenerates the Prisma client.
4. Check that `.env` sets `DATABASE_URL` (the production database) and `DISCORD_WEBHOOK_URL`.

## Start the worker

The worker runs in its own tmux session named `dindex`, separate from `fuji`:

1. `tmux new -s dindex` to start the session.
2. `pnpm scripts:dindex:update` to start the worker.
3. Press `Ctrl-b d` to detach. The worker keeps running after you log out.

| Command                       | Action                  |
| ----------------------------- | ----------------------- |
| `tmux attach -t dindex`       | Reattach to the session |
| `tmux ls`                     | List sessions           |
| `tmux kill-session -t dindex` | Stop the worker         |

## Settings

Set these on the command line or in `.env`. Values set on the command line take priority.

| Variable                        | Default         | Purpose                                                       |
| ------------------------------- | --------------- | ------------------------------------------------------------- |
| `DATABASE_URL`                  | None (required) | Database to read from and write to.                           |
| `DISCORD_WEBHOOK_URL`           | None            | Where updates are posted. If it isn't set, nothing is posted. |
| `D_INDEX_PROGRESS_REPORT_EVERY` | `100000`        | How often to post a Discord checkpoint, in datasets done.     |
| `D_INDEX_QUEUE_REFRESH_MS`      | `300000`        | How often to re-count the queue for the ETA, in milliseconds. |

## What to expect

- **Discord checkpoints:** every 100,000 datasets, with the batch time, failures and an ETA.
- **Stopping:** the worker runs until the queue is empty, then posts a summary and exits. The FUJI worker queues a D-index job each time it saves a score, so start this worker again to pick up jobs added later.
- **Database errors:** if it can't claim a job, it retries with increasing waits and gives up after 5 failures in a row.
- **Failed or interrupted datasets:** a job leaves the queue when it's claimed, so a dataset that fails, or is in progress when you stop the worker, isn't retried. Failed dataset IDs are listed in the logs at the end of the run.
