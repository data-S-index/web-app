<script setup lang="ts">
import { formatDistanceToNow } from "date-fns";

useSeoMeta({
  title: "Job Status",
  description:
    "Status and progress of the background jobs behind Scholar Data.",
});

useScholarOgImage({
  title: "Job Status",
  description:
    "Status and progress of the background jobs behind Scholar Data.",
});

type Queue = { pending: number; oldest: string | null };

type JobStatusResponse = {
  checkedAt: string;
  queues: { fuji: Queue };
  ingest: {
    source: string;
    days: number;
    daysNotIndexed: number;
    latestDay: string | null;
    lastHarvestedAt: string | null;
    lastIndexedAt: string | null;
    records: number;
    inserted: number;
    failed: number;
    lastRunUrl: string | null;
  }[];
  fuji: {
    lastScoredAt: string | null;
    scoredLastHour: number;
    scoredLast24h: number;
    checkedAt: string;
  };
};

type FujiState = "running" | "idle" | "stalled" | "unknown";

const REFRESH_INTERVAL_MS = 60 * 1000;

// The FUJI worker runs continuously, so no new score for this long while
// datasets are queued means it has stopped or is stuck
const FUJI_STALL_MS = 30 * 60 * 1000;

// Client only, as relative times would differ between the server and browser
const {
  data: jobStatus,
  status: fetchStatus,
  refresh: refreshJobStatus,
} = await useFetch<JobStatusResponse>("/api/job-status", { server: false });

// Slow totals, precomputed daily by the platform metrics job
const { data: platformMetrics } = await useFetch<{
  counts: Record<string, number>;
  updated: string | null;
}>("/api/metrics", { server: false });

const counts = computed(() => platformMetrics.value?.counts ?? {});

const formatCount = (value: number | undefined) =>
  value === undefined ? "N/A" : value.toLocaleString("en-US");

const formatRelative = (date: string | null) =>
  date ? formatDistanceToNow(new Date(date), { addSuffix: true }) : "Never";

const formatDuration = (seconds: number) => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours >= 48) return `${Math.round(hours / 24)} days`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${Math.round(seconds % 60)}s`;

  return `${Math.round(seconds)}s`;
};

// Calendar days from the ingest log have no time, so keep them in UTC
const formatDay = (day: string | null) =>
  day
    ? Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeZone: "UTC",
      }).format(new Date(day))
    : "None";

const STATE_META: Record<
  FujiState,
  {
    label: string;
    color: "success" | "info" | "error" | "neutral";
    icon: string;
  }
> = {
  running: {
    label: "Running",
    color: "info",
    icon: "i-heroicons-arrow-path",
  },
  idle: {
    label: "Idle",
    color: "success",
    icon: "i-heroicons-check-circle-solid",
  },
  stalled: {
    label: "Stalled",
    color: "error",
    icon: "i-heroicons-pause-circle-solid",
  },
  unknown: {
    label: "Unknown",
    color: "neutral",
    icon: "i-heroicons-question-mark-circle-solid",
  },
};

const fujiState = computed<FujiState>(() => {
  const fuji = jobStatus.value?.fuji;
  const pending = jobStatus.value?.queues.fuji.pending ?? 0;
  if (!fuji) return "unknown";

  const lastScored = fuji.lastScoredAt ? Date.parse(fuji.lastScoredAt) : 0;
  const sinceLastScore = Date.parse(fuji.checkedAt) - lastScored;
  if (sinceLastScore <= FUJI_STALL_MS) return "running";

  return pending > 0 ? "stalled" : "idle";
});

const fujiStats = computed(() => {
  const fuji = jobStatus.value?.fuji;
  const queue = jobStatus.value?.queues.fuji;

  return [
    { label: "Schedule", value: "Continuous" },
    {
      label: "Last score saved",
      value: fuji ? formatRelative(fuji.lastScoredAt) : "N/A",
    },
    { label: "Scored, last hour", value: formatCount(fuji?.scoredLastHour) },
    { label: "Pending", value: formatCount(queue?.pending) },
    {
      label: "Oldest pending",
      value: queue?.oldest ? formatRelative(queue.oldest) : "Queue empty",
    },
  ];
});

const fujiCoverage = computed(() => {
  const done = counts.value.fairScores;
  const total = counts.value.datasets;
  if (done === undefined || !total) return null;

  return {
    percent: (done / total) * 100,
    label: `${formatCount(done)} of ${formatCount(total)}`,
  };
});

// How long the FUJI queue would take at the current scoring rate, falling
// back to the last day's rate when nothing was saved in the last hour
const fujiEta = computed(() => {
  const pending = jobStatus.value?.queues.fuji.pending;
  const fuji = jobStatus.value?.fuji;
  if (!pending || !fuji) return null;

  if (fuji.scoredLastHour > 0) {
    return formatDuration((pending / fuji.scoredLastHour) * 3600);
  }
  if (fuji.scoredLast24h > 0) {
    return formatDuration((pending / fuji.scoredLast24h) * 86400);
  }

  return null;
});

let intervalId: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
  intervalId = setInterval(() => refreshJobStatus(), REFRESH_INTERVAL_MS);
});

onUnmounted(() => {
  if (intervalId) clearInterval(intervalId);
});
</script>

<template>
  <div class="mx-auto flex w-full max-w-screen-lg flex-col gap-6 px-6 py-10">
    <UPageCTA
      title="Job Status"
      description="Status and progress of the background jobs behind Scholar Data."
      variant="naked"
      :ui="{ container: '!pb-6' }"
    />

    <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <UCard :ui="{ body: 'text-center' }">
        <p class="text-muted text-xs font-medium tracking-wider uppercase">
          Total datasets
        </p>

        <p class="stat-value mt-1 text-2xl font-bold">
          {{ formatCount(counts.datasets) }}
        </p>

        <p class="text-muted mt-1 text-xs">Registered on the platform</p>
      </UCard>

      <UCard :ui="{ body: 'text-center' }">
        <p class="text-muted text-xs font-medium tracking-wider uppercase">
          FUJI jobs pending
        </p>

        <p class="stat-value mt-1 text-2xl font-bold">
          {{ formatCount(jobStatus?.queues.fuji.pending) }}
        </p>

        <p class="text-muted mt-1 text-xs">Datasets queued for scoring</p>
      </UCard>

      <UCard :ui="{ body: 'text-center' }">
        <p class="text-muted text-xs font-medium tracking-wider uppercase">
          FAIR scores, last 24 hours
        </p>

        <p class="stat-value mt-1 text-2xl font-bold">
          {{ formatCount(jobStatus?.fuji.scoredLast24h) }}
        </p>

        <p class="text-muted mt-1 text-xs">
          {{
            fujiEta
              ? `About ${fujiEta} to clear the queue`
              : "Added or improved scores"
          }}
        </p>
      </UCard>
    </div>

    <div class="flex items-center justify-between gap-4">
      <h2 class="text-xl font-semibold">FUJI scoring</h2>

      <UButton
        icon="i-heroicons-arrow-path"
        color="neutral"
        variant="ghost"
        size="sm"
        :loading="fetchStatus === 'pending'"
        @click="refreshJobStatus()"
      >
        Refresh
      </UButton>
    </div>

    <UCard v-if="jobStatus">
      <div class="flex flex-col gap-4">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <p class="text-muted min-w-0 text-sm">
            One worker claims queued datasets and alternates between two FUJI
            servers to compute their FAIR scores.
          </p>

          <UBadge
            :color="STATE_META[fujiState].color"
            :icon="STATE_META[fujiState].icon"
            variant="subtle"
            size="sm"
          >
            {{ STATE_META[fujiState].label }}
          </UBadge>
        </div>

        <dl class="grid grid-cols-2 gap-4 sm:grid-cols-5">
          <div v-for="stat in fujiStats" :key="stat.label">
            <dt class="text-muted text-xs">{{ stat.label }}</dt>

            <dd class="text-sm font-medium tabular-nums">{{ stat.value }}</dd>
          </div>
        </dl>

        <div v-if="fujiCoverage" class="flex flex-col gap-1">
          <div class="flex flex-wrap justify-between gap-x-4 text-xs">
            <span class="text-muted">Datasets with a FAIR score</span>

            <span class="tabular-nums">
              {{ fujiCoverage.label }} ({{ fujiCoverage.percent.toFixed(2) }}%)
            </span>
          </div>

          <UProgress :model-value="fujiCoverage.percent" size="sm" />
        </div>
      </div>
    </UCard>

    <div v-else class="text-muted py-10 text-center text-sm">
      {{
        fetchStatus === "error"
          ? "Couldn't load job status."
          : "Loading job status..."
      }}
    </div>

    <template v-if="jobStatus">
      <h2 class="text-xl font-semibold">Dataset ingest</h2>

      <UCard v-if="jobStatus.ingest.length === 0">
        <p class="text-muted text-sm">Nothing has been ingested yet.</p>
      </UCard>

      <UCard v-for="source in jobStatus.ingest" :key="source.source">
        <div class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-semibold capitalize">{{ source.source }}</h3>

            <UBadge
              :color="source.failed > 0 ? 'warning' : 'success'"
              variant="subtle"
              size="sm"
            >
              {{
                source.failed > 0
                  ? `${formatCount(source.failed)} records failed`
                  : "No failed records"
              }}
            </UBadge>
          </div>

          <dl class="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt class="text-muted text-xs">Latest dataset date</dt>

              <dd class="text-sm font-medium">
                {{ formatDay(source.latestDay) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">Last harvested</dt>

              <dd class="text-sm font-medium">
                {{ formatRelative(source.lastHarvestedAt) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">Last indexed</dt>

              <dd class="text-sm font-medium">
                {{ formatRelative(source.lastIndexedAt) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">Days waiting to be indexed</dt>

              <dd class="text-sm font-medium tabular-nums">
                {{ formatCount(source.daysNotIndexed) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">Days loaded</dt>

              <dd class="text-sm font-medium tabular-nums">
                {{ formatCount(source.days) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">Records harvested</dt>

              <dd class="text-sm font-medium tabular-nums">
                {{ formatCount(source.records) }}
              </dd>
            </div>

            <div>
              <dt class="text-muted text-xs">New datasets</dt>

              <dd class="text-sm font-medium tabular-nums">
                {{ formatCount(source.inserted) }}
              </dd>
            </div>
          </dl>

          <UButton
            v-if="source.lastRunUrl"
            :to="source.lastRunUrl"
            target="_blank"
            rel="noopener noreferrer"
            color="primary"
            variant="link"
            size="sm"
            trailing-icon="i-heroicons-arrow-top-right-on-square"
            class="self-start p-0"
          >
            View latest run
          </UButton>
        </div>
      </UCard>

      <p class="text-muted text-center text-xs">
        FUJI figures refresh every 5 minutes and ingest every 3 hours. Ingest
        last checked
        {{ new Date(jobStatus.checkedAt).toLocaleTimeString() }}. Totals and
        coverage update daily{{
          platformMetrics?.updated
            ? `, last ${formatRelative(platformMetrics.updated)}`
            : ""
        }}.
      </p>
    </template>
  </div>
</template>
