<script setup lang="ts">
definePageMeta({
  middleware: ["admin"],
});

useSeoMeta({
  title: "Users",
  robots: "noindex, nofollow",
});

interface AdminUser {
  id: string;
  login: string;
  givenName: string;
  familyName: string;
  created: string;
  linkedOrcid: string | null;
}

const { data: users, status } = await useFetch<AdminUser[]>("/api/admin/users");

const columns = [
  { accessorKey: "name", header: "Name" },
  { accessorKey: "login", header: "Email" },
  { accessorKey: "linkedOrcid", header: "Linked ORCID" },
  { accessorKey: "created", header: "Joined" },
];

const rows = computed(
  () =>
    users.value?.map((u) => ({
      name: `${u.givenName} ${u.familyName}`.trim() || "-",
      login: u.login,
      linkedOrcid: u.linkedOrcid,
      created: new Date(u.created).toLocaleDateString(),
    })) ?? [],
);
</script>

<template>
  <div class="min-h-screen bg-gray-50 dark:bg-gray-900">
    <UContainer>
      <UPage>
        <UPageHeader
          title="Users"
          :description="`${users?.length ?? 0} registered users`"
        />

        <UPageBody>
          <UCard>
            <UTable
              :data="rows"
              :columns="columns"
              :loading="status === 'pending'"
            >
              <template #linkedOrcid-cell="{ row }">
                <ULink
                  v-if="row.original.linkedOrcid"
                  :href="orcidUrl(row.original.linkedOrcid)"
                  target="_blank"
                  class="inline-flex items-center gap-1.5"
                >
                  <UIcon
                    name="i-simple-icons-orcid"
                    class="size-4 text-[#A6CE39]"
                  />
                  {{ row.original.linkedOrcid }}
                </ULink>

                <span v-else>-</span>
              </template>
            </UTable>
          </UCard>
        </UPageBody>
      </UPage>
    </UContainer>
  </div>
</template>
