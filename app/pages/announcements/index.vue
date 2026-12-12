<script setup lang="ts">
useSeoMeta({
  title: "Announcements",
  description: "News, press mentions, and updates from the Scholar Data team.",
});

useScholarOgImage({
  title: "Announcements",
  description: "News, press mentions, and updates from the Scholar Data team.",
});

const { $dayjs } = useNuxtApp();

const { data: announcements } = await useAsyncData("announcements-list", () =>
  queryCollection("announcements")
    .order("date", "DESC")
    .all()
    .then((posts) => posts.filter((post) => !post.draft)),
);

// Posts arrive newest first, so months keep that order too.
const months = computed(() => {
  const groups = new Map<string, NonNullable<typeof announcements.value>>();

  for (const post of announcements.value ?? []) {
    const key = $dayjs(post.date).format("YYYY-MM");
    const posts = groups.get(key);

    if (posts) posts.push(post);
    else groups.set(key, [post]);
  }

  return [...groups].map(([key, posts]) => ({ key, posts }));
});

const sourceName = (url: string) => new URL(url).hostname.replace(/^www\./, "");
</script>

<template>
  <div class="mx-auto flex w-full max-w-screen-md flex-col gap-6 px-6 py-10">
    <UPageCTA
      title="Announcements"
      description="News, press mentions, and updates from the Scholar Data team."
      variant="naked"
      :ui="{ container: '!pb-6' }"
    />

    <div class="flex flex-col gap-10">
      <section
        v-for="month in months"
        :key="month.key"
        :aria-labelledby="`month-${month.key}`"
        class="grid gap-3 md:grid-cols-[8rem_1fr] md:gap-6"
      >
        <h2
          :id="`month-${month.key}`"
          class="text-highlighted flex items-baseline gap-1.5 font-semibold md:flex-col md:gap-0 md:pt-5"
        >
          {{ $dayjs(month.posts[0]?.date).format("MMMM") }}
          <span class="text-muted text-sm font-normal">
            {{ $dayjs(month.posts[0]?.date).format("YYYY") }}
          </span>
        </h2>

        <ul
          class="bg-default ring-default divide-default divide-y overflow-hidden rounded-xl shadow-xs ring"
        >
          <li v-for="post in month.posts" :key="post.path">
            <NuxtLink
              :to="post.externalUrl ?? post.path"
              :target="post.externalUrl ? '_blank' : undefined"
              class="group hover:bg-elevated/50 focus-visible:outline-primary grid grid-cols-[1.75rem_1fr_auto] gap-x-3 px-4 py-5 transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 sm:gap-x-4 sm:px-5"
            >
              <time
                class="text-muted font-medium tabular-nums"
                :datetime="post.date"
                :aria-label="$dayjs(post.date).format('D MMMM YYYY')"
              >
                {{ $dayjs(post.date).format("DD") }}
              </time>

              <div class="min-w-0">
                <h3
                  class="text-highlighted group-hover:text-primary font-semibold text-pretty transition-colors"
                >
                  {{ post.title }}
                </h3>

                <p class="text-muted mt-1 line-clamp-3 text-sm">
                  {{ post.description }}
                </p>

                <p
                  v-if="post.externalUrl"
                  class="text-toned mt-2 truncate text-xs font-medium"
                >
                  {{ sourceName(post.externalUrl) }}
                  <span class="sr-only">(opens in a new tab)</span>
                </p>
              </div>

              <UIcon
                :name="
                  post.externalUrl
                    ? 'i-heroicons-arrow-up-right'
                    : 'i-heroicons-arrow-right'
                "
                class="text-dimmed group-hover:text-primary mt-1 size-4 transition-colors"
              />
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
