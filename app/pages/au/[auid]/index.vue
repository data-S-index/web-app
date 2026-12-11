<script setup lang="ts">
import UserDatasetList from "~/components/user/UserDatasetList.vue";
import type { DatasetListItem } from "~/components/user/UserDatasetList.vue";

interface AuthorDatasetItem {
  datasetId: number;
  dataset: {
    dindices?: Array<{ score: number; year: number }>;
    citations: Array<unknown>;
    mentions: Array<unknown>;
    fujiScore?: { score: number | null };
    datasetAuthors?: Array<{ name?: string; affiliations?: string[] }>;
    title?: string;
    description?: string | null;
    identifier?: string;
    version?: string | null;
    publishedAt?: Date | string | null;
  };
}

interface AuthorDatasetsResponse {
  datasets: AuthorDatasetItem[];
  totalDatasets: number;
  currentSIndex: number;
  sindexOverTime?: { years: number[]; scores: number[] };
  averageFairScore: number;
  totalCitations: number;
}

const route = useRoute();
const toast = useToast();

const auid = (route.params.auid as string) ?? "";

const { data: author, error: authorError } = await useFetch(`/api/au/${auid}`);

// Missing or malformed ids render the 404 page instead of a placeholder profile
if (authorError.value || !author.value) {
  const statusCode = authorError.value?.statusCode;
  const notFound = !statusCode || statusCode === 400 || statusCode === 404;

  throw createError({
    statusCode: notFound ? 404 : statusCode,
    statusMessage: notFound
      ? "Author not found"
      : authorError.value?.statusMessage,
    fatal: true,
  });
}

const { data: authorData, error } = await useFetch(`/api/au/${auid}/datasets`);

if (error.value) {
  toast.add({
    title: "Error fetching datasets",
    description: error.value.statusMessage,
    icon: "material-symbols:error",
    color: "error",
  });
}

const displayName = computed(
  () => author.value?.name || author.value?.id || "Author",
);

const avatarUrl = computed(
  () => `https://api.dicebear.com/9.x/thumbs/svg?seed=${auid}`,
);

const authorProfileDescription =
  "View this researcher's profile and datasets on Scholar Data.";

useSeoMeta({
  title: `${displayName.value}`,
  description: authorProfileDescription,
});

useScholarOgImage({
  title: displayName,
  description: authorProfileDescription,
});

// The API's cached branch returns JSON.parse output (any), so type these here.
const authorAffiliations: string[] = author.value?.affiliations ?? [];
const authorIdentifiers: string[] = author.value?.nameIdentifiers ?? [];

useSchemaOrg([
  defineWebPage({
    "@type": "ProfilePage",
    mainEntity: definePerson({
      name: String(displayName.value),
      image: avatarUrl.value,
      affiliation: nonEmpty(
        authorAffiliations.map((name) => ({
          "@type": "Organization" as const,
          name,
        })),
      ),
      sameAs: nonEmpty(authorIdentifiers.filter((id) => id.startsWith("http"))),
    }),
  }),
]);

const response = computed(
  () => (authorData.value as AuthorDatasetsResponse | null) ?? null,
);
const datasets = computed(() => response.value?.datasets ?? []);

const datasetListItems = computed<DatasetListItem[]>(() =>
  datasets.value.map((item) => ({
    ...item,
    dataset: {
      ...item.dataset,
      _count: {
        citations: item.dataset.citations.length,
        mentions: item.dataset.mentions.length,
      },
    },
  })),
);

// Computed metrics for the 6 cards (use server values where provided)
const sindex = computed(() => response.value?.currentSIndex ?? 0);

const datasetCount = computed(() => response.value?.totalDatasets ?? 0);

const totalCitations = computed(() => response.value?.totalCitations ?? 0);

const totalMentions = computed(() => {
  const list = datasets.value;
  if (!list.length) return 0;

  return list.reduce(
    (sum: number, item: AuthorDatasetItem) =>
      sum + item.dataset.mentions.length,
    0,
  );
});

const averageFairScore = computed(() => response.value?.averageFairScore ?? 0);

// S-index over time from AutomatedUserSIndex table only (no client-side fallback)
const sindexOverTime = computed(
  () => response.value?.sindexOverTime ?? { years: [], scores: [] },
);

// Cumulative citations (raw and weighted) across all datasets
const cumulativeCitations = computed(() => {
  const list = datasets.value;
  if (!list.length) {
    return {
      dates: [],
      rawValues: [],
      weightedValues: [],
      earliestDate: null,
      endDate: null,
    };
  }
  const allCitations: Array<{ date: Date; weight: number }> = [];

  list.forEach((item) => {
    if (item.dataset.citations && Array.isArray(item.dataset.citations)) {
      (
        item.dataset.citations as Array<{
          citedDate?: string | null;
          citationWeight?: number | null;
        }>
      ).forEach((citation) => {
        if (citation.citedDate) {
          allCitations.push({
            date: new Date(citation.citedDate),
            weight: citation.citationWeight ?? 1.0,
          });
        }
      });
    }
  });

  if (allCitations.length === 0) {
    return {
      dates: [],
      rawValues: [],
      weightedValues: [],
      earliestDate: null,
      endDate: null,
    };
  }

  allCitations.sort((a, b) => a.date.getTime() - b.date.getTime());
  const publishedYears = list
    .map((item) => item.dataset.publishedAt)
    .filter(Boolean)
    .map((d) => new Date(d!).getFullYear());
  const startYear =
    publishedYears.length > 0
      ? Math.min(...publishedYears)
      : allCitations[0]!.date.getFullYear();
  const endYear = new Date().getFullYear() - 1; // current year - 1
  const citationsByYear = new Map<number, { raw: number; weighted: number }>();

  allCitations.forEach((citation) => {
    const year = citation.date.getFullYear();
    const existing = citationsByYear.get(year) || { raw: 0, weighted: 0 };
    citationsByYear.set(year, {
      raw: existing.raw + 1,
      weighted: existing.weighted + citation.weight,
    });
  });

  const dates: string[] = [];
  const rawValues: number[] = [];
  const weightedValues: number[] = [];
  let cumulativeRaw = 0;
  let cumulativeWeighted = 0;

  for (let year = startYear; year <= endYear; year++) {
    dates.push(String(year));
    const yearCitations = citationsByYear.get(year);
    if (yearCitations) {
      cumulativeRaw += yearCitations.raw;
      cumulativeWeighted += yearCitations.weighted;
    }
    rawValues.push(cumulativeRaw);
    weightedValues.push(cumulativeWeighted);
  }

  return {
    dates,
    rawValues,
    weightedValues,
    earliestDate: new Date(startYear, 0, 1),
    endDate: new Date(endYear, 11, 31),
  };
});

// Cumulative mentions (raw and weighted) across all datasets
const cumulativeMentions = computed(() => {
  const list = datasets.value;
  if (!list.length) {
    return {
      dates: [],
      rawValues: [],
      weightedValues: [],
      earliestDate: null,
      endDate: null,
    };
  }

  const allMentions: Array<{ date: Date; weight: number }> = [];

  list.forEach((item) => {
    if (item.dataset.mentions && Array.isArray(item.dataset.mentions)) {
      (
        item.dataset.mentions as Array<{
          mentionedDate?: string | null;
          mentionWeight?: number | null;
        }>
      ).forEach((mention) => {
        if (mention.mentionedDate) {
          allMentions.push({
            date: new Date(mention.mentionedDate),
            weight: mention.mentionWeight ?? 1.0,
          });
        }
      });
    }
  });

  if (allMentions.length === 0) {
    return {
      dates: [],
      rawValues: [],
      weightedValues: [],
      earliestDate: null,
      endDate: null,
    };
  }

  allMentions.sort((a, b) => a.date.getTime() - b.date.getTime());
  const publishedYearsM = list
    .map((item) => item.dataset.publishedAt)
    .filter(Boolean)
    .map((d) => new Date(d!).getFullYear());
  const startYear =
    publishedYearsM.length > 0
      ? Math.min(...publishedYearsM)
      : allMentions[0]!.date.getFullYear();
  const endYear = new Date().getFullYear() - 1; // current year - 1
  const mentionsByYear = new Map<number, { raw: number; weighted: number }>();

  allMentions.forEach((mention) => {
    const year = mention.date.getFullYear();
    const existing = mentionsByYear.get(year) || { raw: 0, weighted: 0 };
    mentionsByYear.set(year, {
      raw: existing.raw + 1,
      weighted: existing.weighted + mention.weight,
    });
  });

  const dates: string[] = [];
  const rawValues: number[] = [];
  const weightedValues: number[] = [];
  let cumulativeRaw = 0;
  let cumulativeWeighted = 0;

  for (let year = startYear; year <= endYear; year++) {
    dates.push(String(year));
    const yearMentions = mentionsByYear.get(year);
    if (yearMentions) {
      cumulativeRaw += yearMentions.raw;
      cumulativeWeighted += yearMentions.weighted;
    }
    rawValues.push(cumulativeRaw);
    weightedValues.push(cumulativeWeighted);
  }

  return {
    dates,
    rawValues,
    weightedValues,
    earliestDate: new Date(startYear, 0, 1),
    endDate: new Date(endYear, 11, 31),
  };
});
</script>

<template>
  <UContainer>
    <UPage>
      <UPageHeader
        v-if="author"
        :ui="{
          container: 'flex min-w-full flex-1',
          wrapper: 'w-full ',
          title: 'w-full',
        }"
      >
        <template #title>
          <div class="flex min-w-full flex-col gap-3">
            <UTooltip
              text="This profile was automatically generated by the Scholar Data platform"
            >
              <UBadge
                class="w-max cursor-help"
                color="warning"
                label="Automated Author Profile"
                variant="subtle"
                icon="ic:round-auto-awesome"
              />
            </UTooltip>

            <div class="flex min-w-full items-center gap-4">
              <UAvatar
                :src="avatarUrl"
                :alt="String(displayName)"
                size="3xl"
                class="squircle mt-1 rounded-none"
              />

              <div class="flex w-full min-w-0 flex-1 flex-col gap-1">
                <h1 class="text-2xl font-bold text-gray-900 dark:text-gray-100">
                  {{ displayName }}
                </h1>

                <div
                  class="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-gray-500 dark:text-gray-400"
                >
                  <span
                    v-for="value in author.affiliations?.length
                      ? author.affiliations
                      : ['No affiliation provided']"
                    :key="value"
                    class="flex items-center gap-1.5"
                  >
                    <UIcon
                      name="i-heroicons-building-office-2"
                      class="size-4 shrink-0 text-gray-400 dark:text-gray-500"
                    />
                    {{ value }}
                  </span>

                  <UBadge
                    v-for="value in author.nameIdentifiers"
                    :key="value"
                    size="sm"
                    color="secondary"
                    :icon="
                      value.includes('orcid')
                        ? 'simple-icons:orcid'
                        : value.includes('ror')
                          ? 'academicons:ror'
                          : 'mdi:identifier'
                    "
                    :label="value"
                  />
                </div>
              </div>
            </div>
          </div>
        </template>
      </UPageHeader>

      <UPageBody v-if="author">
        <div class="mb-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">Current S-Index</h3>
            </template>

            <div class="text-3xl font-bold text-pink-600">
              {{
                sindex.toLocaleString(undefined, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })
              }}
            </div>

            <p class="mt-2 text-sm">Sum of Dataset Indices for all datasets</p>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">
                Average Dataset Index per Dataset
              </h3>
            </template>

            <div class="text-3xl font-bold text-pink-500">
              {{
                datasetCount
                  ? (sindex / datasetCount).toLocaleString(undefined, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })
                  : "0.0"
              }}
            </div>

            <p class="mt-2 text-sm">Average Dataset Index per dataset</p>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">Total Datasets</h3>
            </template>

            <div class="text-3xl font-bold text-pink-600">
              {{ datasetCount.toLocaleString() }}
            </div>

            <p class="mt-2 text-sm">Total datasets for this author</p>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">Average FAIR Score</h3>
            </template>

            <div class="text-3xl font-bold text-pink-500">
              {{ averageFairScore.toFixed(1) }}%
            </div>

            <p class="mt-2 text-sm">Average FAIR Score per dataset</p>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">Total Citations</h3>
            </template>

            <div class="text-3xl font-bold text-pink-500">
              {{ totalCitations.toLocaleString() }}
            </div>

            <p class="mt-2 text-sm">Total citations to the author's datasets</p>
          </UCard>

          <UCard>
            <template #header>
              <h3 class="text-lg font-semibold">Total Mentions</h3>
            </template>

            <div class="text-3xl font-bold text-pink-600">
              {{ totalMentions.toLocaleString() }}
            </div>

            <p class="mt-2 text-sm">Total mentions of the author's datasets</p>
          </UCard>
        </div>

        <USeparator />

        <UserMetricsSection
          :sindex="sindex"
          :dataset-count="datasetCount"
          :total-citations="totalCitations"
          :total-mentions="totalMentions"
          :average-fair-score="averageFairScore"
          :show-ranking="false"
          :sindex-over-time="sindexOverTime"
          :cumulative-citations="cumulativeCitations"
          :cumulative-mentions="cumulativeMentions"
        />

        <h2 class="text-2xl font-bold">Datasets</h2>

        <UAlert
          v-if="datasets.length < datasetCount"
          color="warning"
          variant="solid"
          icon="material-symbols:warning"
          title="Limited datasets"
          description="Only the first 500 datasets are displayed."
        />

        <UserDatasetList :items="datasetListItems" />
      </UPageBody>

      <UPageBody v-else-if="authorError">
        <div class="py-12 text-center">
          <p class="text-base text-gray-500 dark:text-gray-400">
            Author not found or failed to load.
          </p>

          <UButton to="/search/au" color="primary" variant="soft" class="mt-4">
            Search authors
          </UButton>
        </div>
      </UPageBody>
    </UPage>
  </UContainer>
</template>
