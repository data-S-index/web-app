# Running the FUJI workers

FAIR scores are computed by `scripts/schedule/update-fuji-score.ts`, running on a server inside tmux. We run two copies of it. Each one takes turns between both FUJI servers, which the script and its logs refer to by label:

| Label    | FUJI server                       |
| -------- | --------------------------------- |
| `bunny1` | `https://mc-mulwihhxbw.bunny.run` |
| `bunny2` | `https://mc-glgu7jhtbj.bunny.run` |

To add a server, add it to `FUJI_SERVERS` at the top of `scripts/schedule/update-fuji-score.ts`.

Both workers can run at the same time. The claim endpoint takes each job with `FOR UPDATE SKIP LOCKED`, so two workers never score the same dataset.

## Before you start

On the server, from the project folder:

1. Stop any worker that's already running: attach to its session, press `Ctrl-C`, then type `exit`.
2. Pull the latest code: `git pull`.
3. Check that `.env` sets `FUJI_JOB_SECRET` and `DISCORD_WEBHOOK_URL`.

## Start both workers

Both workers run side by side in one tmux window, in a session named `fuji`. From the project folder:

1. `tmux new -s fuji` to start the session.
2. `pnpm scripts:fuji:update` to start the first worker.
3. Press `Ctrl-b %` to split the window into left and right halves. The cursor moves to the new right half.
4. `pnpm scripts:fuji:update` to start the second worker.
5. Press `Ctrl-b d` to detach. Both workers keep running after you log out.

When you log back in, run `tmux attach -t fuji` to see both workers again.

## Using tmux

Press `Ctrl-b`, let go, then the key:

| Keys                 | Action                                                     |
| -------------------- | ---------------------------------------------------------- |
| `Ctrl-b` + arrow key | Move between the left and right worker                     |
| `Ctrl-b z`           | Make the current worker full screen (again to go back)     |
| `Ctrl-b d`           | Detach and leave the workers running                       |
| `Ctrl-b [`           | Scroll mode (arrow keys or PgUp, `q` to leave)             |

| Command                     | Action                  |
| --------------------------- | ----------------------- |
| `tmux attach -t fuji`       | Reattach to the session |
| `tmux ls`                   | List sessions           |
| `tmux kill-session -t fuji` | Stop both workers       |

`Ctrl-C` in one half stops that worker.

## Settings

All of these are environment variables, set on the command line or in `.env`. Values set on the command line take priority over `.env`.

| Variable                     | Default                  | Purpose                                                                                                      |
| ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `FUJI_SERVER`                | All known servers        | Comma-separated server labels, such as `bunny1` or `bunny1,bunny2`. With more than one, the worker takes turns between the ones that respond at startup. |
| `FUJI_URLS`                  | All known servers        | Comma-separated server URLs, for servers without a label. Used only if `FUJI_SERVER` isn't set.               |
| `FUJI_URL`                   | All known servers        | A single server URL. Used only if neither of the above is set.                                               |
| `JOB_NAME`                   | `Update FUJI scores`     | Name shown in Discord posts. Set a different one per worker to tell their posts apart.                      |
| `FUJI_PROGRESS_REPORT_EVERY` | `10000`                  | How often to post a Discord checkpoint, in datasets scored.                                                  |
| `FUJI_JOB_SECRET`            | None (required)          | Secret for the claim and submit endpoints.                                                                   |
| `DISCORD_WEBHOOK_URL`        | None                     | Where updates are posted. If it isn't set, nothing is posted.                                                |

## What to expect

- **Logs:** each dataset sent to FUJI gets two lines: one when scoring starts and one when it finishes, with the score, the server label and how long it took:

  ```text
  [2026-12-04T18:02:11.204Z] Scoring dataset 81234 (10.5061/dryad.abc123) (dryad.dryad) on bunny1...
  [2026-12-04T18:02:23.611Z] Scored dataset 81234 (10.5061/dryad.abc123) (dryad.dryad): 61.54 [bunny1] in 12.4s
  ```

  Datasets from publishers with a fixed score skip FUJI and get only the finishing line. Failures also show how long the attempt took.

- **Discord checkpoints:** every 10,000 datasets scored, each worker posts:
  - the batch's counts and how long it took
  - failures and elapsed time for the whole run
  - an ETA
  - the FUJI server label
  - the distribution of FUJI-computed scores by publisher for that batch
- **ETA:** each worker estimates from its own rate only, so with two workers running each ETA is about twice the real time. The [job status page](https://scholardata.io/job-status) estimates from the database, so its ETA covers both workers.
- **Stopping:** a worker runs until the queue is empty, then posts a final summary and exits. When run in GitHub Actions instead, it stops after 110 minutes.
- **Job status:** the FUJI card on the job status page shows **Stalled** if no new or improved score has been saved for 30 minutes while datasets are still queued.
- **Stopping a worker early:** the job it was working on is lost. The daily seed job queues any dataset that still has no score.
