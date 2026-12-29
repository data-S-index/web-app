# Running the FUJI worker

FAIR scores are computed by `scripts/schedule/update-fuji-score.ts`, running on a server inside tmux. We run one copy of it, sending requests to the FUJI server: `https://mc-ax07vic1rc.bunny.run`.

To change the server, edit `FUJI_URL` at the top of `scripts/schedule/update-fuji-score.ts`, or set the `FUJI_URL` environment variable.

## Before you start

On the server, from the project folder:

1. Stop any worker that's already running: attach to its session, press `Ctrl-C`, then type `exit`.
2. Pull the latest code: `git pull`.
3. Check that `.env` sets `FUJI_JOB_SECRET` and `DISCORD_WEBHOOK_URL`.

## Start the worker

The worker runs in a tmux session named `fuji`. From the project folder:

1. `tmux new -s fuji` to start the session.
2. `pnpm scripts:fuji:update` to start the worker.
3. Press `Ctrl-b d` to detach. The worker keeps running after you log out.

When you log back in, run `tmux attach -t fuji` to see the worker again.

## Using tmux

Press `Ctrl-b`, let go, then the key:

| Keys       | Action                                         |
| ---------- | ---------------------------------------------- |
| `Ctrl-b d` | Detach and leave the worker running            |
| `Ctrl-b [` | Scroll mode (arrow keys or PgUp, `q` to leave) |

| Command                     | Action                  |
| --------------------------- | ----------------------- |
| `tmux attach -t fuji`       | Reattach to the session |
| `tmux ls`                   | List sessions           |
| `tmux kill-session -t fuji` | Stop the worker         |

`Ctrl-C` in the session stops the worker.

## Settings

All of these are environment variables, set on the command line or in `.env`. Values set on the command line take priority over `.env`.

| Variable                     | Default                  | Purpose                                                                                                      |
| ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `FUJI_URL`                   | The server above         | FUJI server URL.                                                                                         |
| `JOB_NAME`                   | `Update FUJI scores`     | Name shown in Discord posts.                      |
| `FUJI_PROGRESS_REPORT_EVERY` | `10000`                  | How often to post a Discord checkpoint, in datasets scored.                                                  |
| `FUJI_JOB_SECRET`            | None (required)          | Secret for the claim and submit endpoints.                                                                   |
| `DISCORD_WEBHOOK_URL`        | None                     | Where updates are posted. If it isn't set, nothing is posted.                                                |

## What to expect

- **Logs:** each dataset sent to FUJI gets two lines: one when scoring starts and one when it finishes, with the score and how long it took:

  ```text
  [2026-12-04T18:02:11.204Z] Scoring dataset 81234 (10.5061/dryad.abc123) (dryad.dryad)...
  [2026-12-04T18:02:23.611Z] Scored dataset 81234 (10.5061/dryad.abc123) (dryad.dryad): 61.54 in 12.4s
  ```

  Datasets from publishers with a fixed score skip FUJI and get only the finishing line. Failures also show how long the attempt took.

- **Prefix cooldown:** after a dataset is claimed, others with the same DOI prefix are held back for 15 seconds, so the worker isn't sent to the same site many times in a row. It gets the next job with a different prefix instead. If there isn't one among the 500 oldest jobs, it logs `All queued prefixes are cooling down` and waits. Publishers with a fixed score aren't held back. To change the time, edit `PREFIX_COOLDOWN_MS` in `server/utils/fujiPrefixCooldown.ts` and deploy the site.

- **Discord checkpoints:** every 10,000 datasets scored, the worker posts:
  - the batch's counts and how long it took
  - failures and elapsed time for the whole run
  - an ETA
  - publishers to hardcode: those with 10 or more FUJI-scored datasets so far in the run, all with the same score (the full score distribution is only in the logs)
- **ETA:** the worker estimates from its own rate. The [job status page](https://scholardata.io/job-status) estimates from the database.
- **Stopping:** the worker runs until the queue is empty, then posts a final summary and exits. When run in GitHub Actions instead, it stops after 110 minutes.
- **Job status:** the FUJI card on the job status page shows **Stalled** if no new or improved score has been saved for 30 minutes while datasets are still queued.
- **Stopping the worker early:** the job it was working on is lost. The daily seed job queues any dataset that still has no score.
