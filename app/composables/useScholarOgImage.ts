import type { MaybeRefOrGetter } from "vue";

// Social preview images are rendered by Kalai (https://github.com/fairdataihub/kalai)
const KALAI_URL = "https://kalai.fairdataihub.org/api/generate";
const DEFAULT_TITLE = "Scholar Data";

export function useScholarOgImage(input: {
  title?: MaybeRefOrGetter<string | null | undefined>;
  description?: MaybeRefOrGetter<string | null | undefined>;
}) {
  const title = computed(() => toValue(input.title)?.trim() || DEFAULT_TITLE);

  const image = computed(() => {
    const params = new URLSearchParams({
      title: title.value,
      app: "scholar-data",
      org: "scholar-data",
    });

    const description = toValue(input.description)?.trim();
    if (description) params.set("description", description);

    return `${KALAI_URL}?${params.toString()}`;
  });

  useSeoMeta({
    ogImage: image,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageType: "image/png",
    ogImageAlt: title,
    twitterImage: image,
    twitterImageAlt: title,
  });
}
