<script setup lang="ts">
defineProps<{
  label?: string;
}>();

// Hidden when ORCID isn't set up on this server
const { data: providers } = await useFetch("/api/auth/providers", {
  key: "auth-providers",
});
</script>

<template>
  <div v-if="providers?.orcid" class="mt-6 flex flex-col gap-4">
    <!-- A full page load, not a client-side navigation: the route redirects
         to ORCID -->
    <UButton
      to="/api/auth/orcid"
      external
      block
      color="neutral"
      variant="outline"
      icon="i-simple-icons-orcid"
      :ui="{ leadingIcon: 'text-[#A6CE39]' }"
    >
      {{ label ?? "Continue with ORCID" }}
    </UButton>

    <USeparator label="or" />
  </div>
</template>
