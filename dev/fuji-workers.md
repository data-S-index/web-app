# Running the FUJI workers

FAIR scores are computed by `scripts/schedule/update-fuji-score.ts`, running on a server inside tmux. Two FUJI servers are available, so we run two workers, one for each server:

| Worker   | FUJI server                       |
| -------- | --------------------------------- |
| Server 1 | `https://mc-mulwihhxbw.bunny.run` |
| Server 2 | `https://mc-glgu7jhtbj.bunny.run` |

Both workers can run at the same time. The claim endpoint takes each job with `FOR UPDATE SKIP LOCKED`, so two workers never score the same dataset.

## Before you start

On the server, from the project folder:

1. Stop any worker that's already running: attach to its session, press `Ctrl-C`, then type `exit`.
2. Pull the latest code: `git pull`.
3. Check that `.env` sets `FUJI_JOB_SECRET` and `DISCORD_WEBHOOK_URL`.

## Start both workers

The `cd` must come before `tmux new-session`, because new windows start in the folder the session was created in.

```bash
cd ~/path/to/s-index-web-app

# Window 1: server 1
tmux new-session -d -s fuji -n server1
tmux send-keys -t fuji:server1 'JOB_NAME="FUJI (server 1)" FUJI_URL=https://mc-mulwihhxbw.bunny.run pnpm scripts:fuji:update 2>&1 | tee -a fuji-server1.log' Enter

# Window 2: server 2
tmux new-window -t fuji -n server2
tmux send-keys -t fuji:server2 'JOB_NAME="FUJI (server 2)" FUJI_URL=https://mc-glgu7jhtbj.bunny.run pnpm scripts:fuji:update 2>&1 | tee -a fuji-server2.log' Enter

tmux attach -t fuji
```

Each worker's output is also appended to its own log file (`fuji-server1.log` and `fuji-server2.log`), so you can still read it after the window is closed.

### Side by side instead

To see both workers in one window, create the session as above, then split it instead of creating a second window:

```bash
tmux split-window -h -t fuji:server1
tmux send-keys -t fuji:server1.1 'JOB_NAME="FUJI (server 2)" FUJI_URL=https://mc-glgu7jhtbj.bunny.run pnpm scripts:fuji:update 2>&1 | tee -a fuji-server2.log' Enter
```

## Using tmux

Press `Ctrl-b`, let go, then the key:

| Keys                      | Action                                         |
| ------------------------- | ---------------------------------------------- |
| `Ctrl-b 0` / `Ctrl-b 1`   | Go to the server 1 or server 2 window          |
| `Ctrl-b n` / `Ctrl-b p`   | Next or previous window                        |
| `Ctrl-b` + arrow key      | Move between halves of a split window          |
| `Ctrl-b d`                | Detach and leave the workers running           |
| `Ctrl-b [`                | Scroll mode (arrow keys or PgUp, `q` to leave) |

| Command                       | Action                       |
| ----------------------------- | ---------------------------- |
| `tmux attach -t fuji`         | Reattach to the session      |
| `tmux ls`                     | List sessions                |
| `tmux kill-session -t fuji`   | Stop both workers            |

`Ctrl-C` in a window stops that worker.

## Settings

All of these are environment variables, set on the command line or in `.env`. Values set on the command line take priority over `.env`.

| Variable                     | Default                  | Purpose                                                                                                      |
| ---------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `FUJI_URL`                   | Both servers             | The one FUJI server this worker uses.                                                                        |
| `FUJI_URLS`                  | Both servers             | Comma-separated list of servers. The worker takes turns between the ones that respond at startup. Takes priority over `FUJI_URL`. |
| `JOB_NAME`                   | `Update FUJI scores`     | Name shown in Discord posts. Give each worker its own.                                                       |
| `FUJI_PROGRESS_REPORT_EVERY` | `10000`                  | How often to post a Discord checkpoint, in datasets scored.                                                  |
| `FUJI_JOB_SECRET`            | None (required)          | Secret for the claim and submit endpoints.                                                                   |
| `DISCORD_WEBHOOK_URL`        | None                     | Where updates are posted. If it isn't set, nothing is posted.                                                |

## What to expect

- **Discord checkpoints:** every 10,000 datasets scored, each worker posts:
  - the batch's counts and how long it took
  - failures and elapsed time for the whole run
  - an ETA
  - the distribution of FUJI-computed scores by publisher for that batch
- **ETA:** each worker estimates from its own rate only, so with two workers running each ETA is about twice the real time. The [job status page](https://scholardata.io/job-status) estimates from the database, so its ETA covers both workers.
- **Stopping:** a worker runs until the queue is empty, then posts a final summary and exits. When run in GitHub Actions instead, it stops after 110 minutes.
- **Job status:** the FUJI card on the job status page shows **Stalled** if no new or improved score has been saved for 30 minutes while datasets are still queued.
- **Stopping a worker early:** the job it was working on is lost. The daily seed job queues any dataset that still has no score.
