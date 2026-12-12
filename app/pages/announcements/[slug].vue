<script setup lang="ts">
const route = useRoute();
const { $dayjs } = useNuxtApp();

const slug = route.params.slug as string;

const { data: post } = await useAsyncData(`announcement-${slug}`, () =>
  queryCollection("announcements").path(`/announcements/${slug}`).first(),
);

if (!post.value) {
  throw createError({
    statusCode: 404,
    statusMessage: "Announcement not found",
  });
}

if (post.value.externalUrl) {
  await navigateTo(post.value.externalUrl, { external: true });
}

useSeoMeta({
  title: post.value.title,
  description: post.value.description,
});

useScholarOgImage({
  title: post.value.title,
  description: post.value.description,
});
</script>

<template>
  <article
    v-if="post"
    class="mx-auto flex w-full max-w-screen-md flex-col px-6 pt-10 pb-16"
  >
    <UButton
      to="/announcements"
      icon="i-heroicons-arrow-left"
      color="neutral"
      variant="link"
      size="md"
      class="w-fit p-0"
    >
      Announcements
    </UButton>

    <header class="mt-10 mb-8 sm:mt-14">
      <time class="text-muted text-sm font-medium" :datetime="post.date">
        {{ $dayjs(post.date).format("D MMMM YYYY") }}
      </time>

      <h1
        class="text-highlighted mt-2 text-3xl font-bold tracking-tight text-balance sm:text-4xl"
      >
        {{ post.title }}
      </h1>

      <p class="text-muted mt-4 text-lg text-pretty">
        {{ post.description }}
      </p>
    </header>

    <!-- Section headings contain anchor links, so undo the link styling on them. -->
    <div
      class="bg-default ring-default rounded-xl px-5 py-6 shadow-xs ring sm:px-8 sm:py-8"
    >
      <ContentRenderer
        :value="post"
        class="prose prose-stone prose-h2:mt-10 prose-h2:mb-3 prose-h2:text-xl max-w-none wrap-break-word [&_:is(h2,h3,h4)_a]:font-semibold [&_:is(h2,h3,h4)_a]:no-underline [&>:first-child]:mt-0 [&>:last-child]:mb-0"
      />
    </div>
  </article>
</template>
