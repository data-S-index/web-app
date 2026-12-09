<script setup lang="ts">
import type { Author } from "#shared/types/dataset";

export interface DatasetListItem {
  datasetId: number;
  dataset: {
    dindices?: Array<{ score: number; year: number }>;
    _count: { citations: number; mentions: number };
    fujiScore?: { score: number | null } | null;
    datasetAuthors?:
      Author[] | Array<{ name?: string; affiliations?: string[] }>;
    title?: string;
    description?: string | null;
    identifier?: string;
    version?: string | null;
    publishedAt?: Date | string | null;
    pubYear?: number;
  };
}

const props = withDefaults(
  defineProps<{
    items: DatasetListItem[] | null | undefined;
    showRemove?: boolean;
    pageSize?: number;
  }>(),
  { showRemove: false, pageSize: 10 },
);

const emit = defineEmits<{
  remove: [datasetId: number];
}>();

const toast = useToast();

const currentPage = ref(1);

const totalItems = computed(() => props.items?.length ?? 0);
const paginatedItems = computed(() => {
  if (!props.items?.length) return [];
  const start = (currentPage.value - 1) * props.pageSize;

  return props.items.slice(start, start + props.pageSize);
});

watch(
  () => props.items?.length,
  () => {
    currentPage.value = 1;
  },
);

const getAuthorTooltipText = (
  author: Author | { name?: string; affiliations?: string[] },
): string => {
  const parts: string[] = [];
  const affiliations = author.affiliations || [];
  if (Array.isArray(affiliations) && affiliations.length > 0) {
    parts.push(`${affiliations.join("; ")}`);
  }

  return parts.length > 0
    ? parts.join("\n")
    : "No additional information available";
};

const copyToClipboard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.add({
      title: "Copied to clipboard",
      description: text,
      icon: "i-heroicons-check-circle-20-solid",
      color: "success",
    });
  } catch {
    toast.add({
      title: "Failed to copy",
      description: "Could not copy to clipboard",
      icon: "i-heroicons-x-circle-20-solid",
      color: "error",
    });
  }
};

const onRemove = (datasetId: number) => {
  emit("remove", datasetId);
};
</script>

<template>
  <div v-if="items" class="flex flex-col gap-4">
    <UCard v-for="item in paginatedItems" :key="item.datasetId">
      <template #header>
        <div class="flex items-start justify-between gap-2">
          <h3
            class="group-hover:text-primary-600 dark:group-hover:text-primary-400 text-lg font-semibold transition-colors"
          >
            {{ item.dataset.title || "No title available"
            }}{{
              item.dataset.version ? ` (Version: ${item.dataset.version})` : ""
            }}
          </h3>

          <div class="flex items-center gap-2">
            <NuxtLink
              :to="`/datasets/${item.datasetId}`"
              target="_blank"
              class="group flex-1"
            >
              <UTooltip text="View Dataset on Scholar Data">
                <UButton
                  color="primary"
                  variant="solid"
                  size="sm"
                  icon="i-heroicons-arrow-top-right-on-square-20-solid"
                />
              </UTooltip>
            </NuxtLink>

            <UPopover v-if="showRemove" arrow>
              <UTooltip text="Remove Dataset">
                <UButton
                  color="error"
                  variant="solid"
                  size="sm"
                  icon="i-heroicons-trash-20-solid"
                />
              </UTooltip>

              <template #content>
                <div class="space-y-3 p-4">
                  <p class="text-sm font-medium">
                    Are you sure you want to remove this dataset?
                  </p>

                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    This dataset will be removed from your collection.
                  </p>

                  <div class="flex justify-end gap-2">
                    <UButton
                      color="neutral"
                      variant="ghost"
                      size="sm"
                      label="Cancel"
                    />

                    <UButton
                      color="error"
                      variant="solid"
                      size="sm"
                      label="Remove"
                      icon="i-heroicons-trash-20-solid"
                      @click="onRemove(item.datasetId)"
                    />
                  </div>
                </div>
              </template>
            </UPopover>
          </div>
        </div>
      </template>

      <div class="space-y-3">
        <MarkdownRenderer
          :content="item.dataset.description || 'No description available'"
          truncate
          :line-count="2"
        />

        <div>
          <p class="mb-1 text-sm font-medium">Authors</p>

          <ul
            v-if="
              item.dataset.datasetAuthors &&
              Array.isArray(item.dataset.datasetAuthors) &&
              item.dataset.datasetAuthors.length > 0
            "
            class="flex list-none flex-wrap gap-1 text-sm"
          >
            <li
              v-for="(author, index) in item.dataset.datasetAuthors"
              :key="index"
            >
              <UTooltip :text="getAuthorTooltipText(author)">
                <span
                  class="hover:text-primary-600 dark:hover:text-primary-400 cursor-help underline decoration-dotted underline-offset-2 transition-colors"
                >
                  {{ `${author.name || ""}`.trim() }}</span
                >
              </UTooltip>

              <span v-if="index < item.dataset.datasetAuthors!.length - 1">
                ;
              </span>
            </li>
          </ul>

          <p v-else class="text-sm text-gray-500 dark:text-gray-400">
            No authors available
          </p>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-3 dark:border-gray-700"
        >
          <div class="flex flex-wrap gap-2">
            <UBadge
              color="neutral"
              size="sm"
              :label="`${item.dataset._count.citations} Citation${item.dataset._count.citations !== 1 ? 's' : ''}`"
              icon="i-heroicons-book-open-20-solid"
            />

            <UBadge
              color="neutral"
              size="sm"
              :label="`${item.dataset._count.mentions} Mention${item.dataset._count.mentions !== 1 ? 's' : ''}`"
              icon="i-heroicons-chat-bubble-bottom-center-text-20-solid"
            />

            <UTooltip
              :text="
                isFujiScoreLikelyPartial(
                  item.dataset.identifier,
                  item.dataset.fujiScore?.score,
                )
                  ? FUJI_PARTIAL_SCORE_NOTE
                  : 'This score is calculated using the F-UJI automated FAIR data assessment tool'
              "
            >
              <UBadge
                :color="
                  isFujiScoreLikelyPartial(
                    item.dataset.identifier,
                    item.dataset.fujiScore?.score,
                  )
                    ? 'warning'
                    : 'neutral'
                "
                size="sm"
                class="cursor-help"
                :label="
                  item.dataset.fujiScore?.score
                    ? `${(item.dataset.fujiScore?.score || 0).toFixed(0)}% FAIR`
                    : 'FAIR Score processing...'
                "
                :icon="
                  item.dataset.fujiScore?.score
                    ? 'i-heroicons-star-20-solid'
                    : 'svg-spinners:90-ring'
                "
              />
            </UTooltip>

            <UBadge
              color="neutral"
              size="sm"
              :label="
                item.dataset.dindices?.[0]?.score
                  ? `${(item.dataset.dindices?.[0]?.score || 0).toFixed(1)} Dataset Index`
                  : 'Dataset Index processing...'
              "
              :icon="
                item.dataset.dindices?.[0]?.score
                  ? 'i-heroicons-chart-bar-20-solid'
                  : 'svg-spinners:90-ring'
              "
            />
          </div>

          <div class="flex flex-wrap gap-2">
            <UTooltip text="Click to copy identifier">
              <UBadge
                color="neutral"
                variant="outline"
                :label="item.dataset.identifier"
                icon="i-heroicons-link-20-solid"
                class="cursor-pointer"
                @click="copyToClipboard(item.dataset.identifier ?? '')"
              />
            </UTooltip>

            <UTooltip
              v-if="item.dataset.publishedAt"
              :text="`Published on ${$dayjs(item.dataset.publishedAt)
                .format('DD MMMM YYYY HH:mm:ss')
                .toString()}`"
            >
              <UBadge
                color="info"
                class="cursor-help"
                :label="
                  item.dataset.pubYear
                    ? item.dataset.pubYear.toString()
                    : 'Unknown Year'
                "
                icon="i-heroicons-calendar-20-solid"
              />
            </UTooltip>
          </div>
        </div>
      </div>
    </UCard>

    <div v-if="totalItems > pageSize" class="mt-4 flex justify-center">
      <UPagination
        v-model:page="currentPage"
        :total="totalItems"
        :items-per-page="pageSize"
      />
    </div>
  </div>
</template>
