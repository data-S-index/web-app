<script setup lang="ts">
import { z } from "zod";
import type { FormSubmitEvent } from "#ui/types";

definePageMeta({
  middleware: ["auth"],
});

const { clear } = useUserSession();

useSeoMeta({
  title: "Profile",
  description: "Manage your Scholar Data profile and preferences.",
});

useScholarOgImage({
  title: "Profile",
  description: "Manage your Scholar Data profile and preferences.",
});

const toast = useToast();
const loading = ref(false);
const deleteLoading = ref(false);
const passwordLoading = ref(false);

const passwordSchema = z
  .object({
    currentPassword: z.string().min(8, "Must be at least 8 characters"),
    newPassword: z
      .string()
      .min(12, "Must be at least 12 characters")
      .max(128, "Must be at most 128 characters"),
    confirmPassword: z
      .string()
      .min(12, "Must be at least 12 characters")
      .max(128, "Must be at most 128 characters"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type PasswordSchema = z.output<typeof passwordSchema>;

const passwordState = reactive<PasswordSchema>({
  currentPassword: "",
  newPassword: "",
  confirmPassword: "",
});

async function onChangePassword(event: FormSubmitEvent<PasswordSchema>) {
  passwordLoading.value = true;
  try {
    await $fetch("/api/user/password", {
      method: "PATCH",
      body: {
        currentPassword: event.data.currentPassword,
        newPassword: event.data.newPassword,
      },
    });

    toast.add({
      title: "Password changed",
      description:
        "Your password has been updated successfully. Please log in with your new password.",
      color: "success",
      icon: "i-heroicons-check-circle",
    });

    passwordState.currentPassword = "";
    passwordState.newPassword = "";
    passwordState.confirmPassword = "";

    // logout after password change to clear session and redirect to login page
    await logout();
  } catch (err: unknown) {
    const message =
      err && typeof err === "object" && "data" in err
        ? (err as { data?: { statusMessage?: string } }).data?.statusMessage
        : "Failed to change password";
    toast.add({
      title: "Change password failed",
      description: message,
      color: "error",
      icon: "i-heroicons-exclamation-circle",
    });
  } finally {
    passwordLoading.value = false;
  }
}

const logout = async () => {
  clear();
  await navigateTo("/login");
};

async function onDeleteAccount() {
  deleteLoading.value = true;
  try {
    await $fetch("/api/user", { method: "DELETE" });
    toast.add({
      title: "Account deleted",
      color: "success",
      icon: "i-heroicons-check-circle",
    });

    // logout after account deletion to clear session and redirect to login page
    await logout();
  } catch (err: unknown) {
    const message =
      err && typeof err === "object" && "data" in err
        ? (err as { data?: { statusMessage?: string } }).data?.statusMessage
        : "Failed to delete account";
    toast.add({
      title: "Delete failed",
      description: message,
      color: "error",
      icon: "i-heroicons-exclamation-circle",
    });
  } finally {
    deleteLoading.value = false;
  }
}

const { data: userData, refresh: refreshUser } = await useFetch("/api/user");

const avatarUrl = computed(
  () => `https://api.dicebear.com/9.x/thumbs/svg?seed=${userData.value?.id}`,
);

// ORCID sign-in. Hidden when ORCID isn't set up on this server.
const route = useRoute();
const { data: providers } = await useFetch("/api/auth/providers", {
  key: "auth-providers",
});

onMounted(() => {
  // Set by /api/auth/orcid after connecting ORCID from this page
  const notice = orcidOutcomeNotice(route.query.orcid);

  if (notice) {
    toast.add({
      ...notice,
      icon:
        notice.color === "success"
          ? "i-heroicons-check-circle"
          : "i-heroicons-exclamation-circle",
    });
  }

  // Drop the query so a reload doesn't repeat the toast
  if (route.query.orcid) {
    navigateTo(
      { query: { ...route.query, orcid: undefined } },
      { replace: true },
    );
  }
});

const orcidUnlinkLoading = ref(false);

async function onUnlinkOrcid() {
  orcidUnlinkLoading.value = true;
  try {
    await $fetch("/api/user/linked-accounts/orcid", { method: "DELETE" });
    await refreshUser();
    toast.add({
      title: "ORCID disconnected",
      description: "You can no longer sign in with ORCID.",
      color: "success",
      icon: "i-heroicons-check-circle",
    });
  } catch (err: unknown) {
    const message =
      err && typeof err === "object" && "data" in err
        ? (err as { data?: { statusMessage?: string } }).data?.statusMessage
        : "Failed to disconnect ORCID";
    toast.add({
      title: "Disconnect failed",
      description: message,
      color: "error",
      icon: "i-heroicons-exclamation-circle",
    });
  } finally {
    orcidUnlinkLoading.value = false;
  }
}

const homePagePlaceholder = "https://";

const schema = z.object({
  givenName: z.string(),
  familyName: z.string(),
  additionalNamesStr: z.string(),
  affiliation: z.string(),
  homePage: z.string(),
  areasOfInterestStr: z.string(),
  orcid: z.string(),
});

type Schema = z.output<typeof schema>;

const state = reactive<Schema>({
  givenName: "",
  familyName: "",
  additionalNamesStr: "",
  affiliation: "",
  homePage: "",
  areasOfInterestStr: "",
  orcid: "",
});

watch(
  () => userData.value,
  (u) => {
    if (u) {
      state.givenName = u.givenName ?? "";
      state.familyName = u.familyName ?? "";
      state.additionalNamesStr = (u.additionalNames ?? []).join(", ");
      state.affiliation = u.affiliation ?? "";
      state.homePage = u.homePage ?? "";
      state.areasOfInterestStr = (u.areasOfInterest ?? []).join(", ");
      state.orcid = u.orcid ?? "";
    }
  },
  { immediate: true },
);

function parseCommaList(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
  const body = {
    givenName: event.data.givenName.trim(),
    familyName: event.data.familyName.trim(),
    additionalNames: parseCommaList(event.data.additionalNamesStr),
    affiliation: event.data.affiliation || null,
    homePage: event.data.homePage || "",
    areasOfInterest: parseCommaList(event.data.areasOfInterestStr),
    orcid: event.data.orcid || null,
  };

  loading.value = true;
  try {
    await $fetch("/api/user", {
      method: "PATCH",
      body,
    });
    await refreshUser();
    toast.add({
      title: "Profile updated",
      color: "success",
      icon: "i-heroicons-check-circle",
    });
  } catch (err: unknown) {
    const message =
      err && typeof err === "object" && "data" in err
        ? (err as { data?: { statusMessage?: string } }).data?.statusMessage
        : "Failed to update profile";
    toast.add({
      title: "Update failed",
      description: message,
      color: "error",
      icon: "i-heroicons-exclamation-circle",
    });
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="min-h-screen bg-gray-50 dark:bg-gray-900">
    <UContainer>
      <UPage>
        <UPageHeader
          :ui="{
            container: 'flex w-full flex-1',
          }"
        >
          <template #title>
            <div class="flex min-w-full gap-4">
              <UAvatar
                :src="avatarUrl"
                alt="User avatar"
                size="3xl"
                class="squircle rounded-none"
              />

              <div class="flex w-full min-w-0 flex-1 flex-col gap-1">
                <div class="flex items-center gap-4">
                  <h1
                    class="text-2xl font-bold text-gray-900 dark:text-gray-100"
                  >
                    {{
                      userData?.givenName || userData?.familyName
                        ? `${userData?.givenName} ${userData?.familyName}`
                        : userData?.login
                    }}
                  </h1>

                  <UTooltip
                    v-if="userData?.anonymous"
                    text="This account was generated as part of a temporary anonymous session and may be deleted after some time."
                  >
                    <UBadge
                      color="warning"
                      label="Temporary Account"
                      icon="i-heroicons-eye-slash"
                      class="cursor-help"
                    />
                  </UTooltip>
                </div>

                <div
                  class="flex flex-wrap items-center gap-x-5 text-sm text-gray-500 dark:text-gray-400"
                >
                  <NuxtLink
                    v-if="userData?.id"
                    :to="`/users/${userData.id}`"
                    class="text-primary-500 inline-block text-sm hover:underline"
                  >
                    View public profile →
                  </NuxtLink>
                </div>
              </div>
            </div>
          </template>
        </UPageHeader>

        <UPageBody>
          <div class="space-y-6">
            <!-- Edit Profile Form -->
            <UCard>
              <h2 class="text-xl font-semibold">Edit profile</h2>

              <p class="mt-1 mb-6 text-sm text-gray-500 dark:text-gray-400">
                Fields marked
                <span class="text-highlighted font-medium">Shown publicly</span>
                appear on your
                <NuxtLink
                  v-if="userData?.id"
                  :to="`/users/${userData.id}`"
                  class="text-primary-500 hover:underline"
                >
                  public profile
                </NuxtLink>

                <span v-else>public profile</span>. Everything else is only
                visible to you.
              </p>

              <UForm
                :schema="schema"
                :state="state"
                class="space-y-6"
                @submit="onSubmit"
              >
                <div class="grid grid-cols-1 gap-6 md:grid-cols-2">
                  <UFormField label="First name" name="givenName">
                    <UInput
                      v-model="state.givenName"
                      type="text"
                      placeholder="e.g. Jane"
                    />
                  </UFormField>

                  <UFormField label="Last name" name="familyName">
                    <UInput
                      v-model="state.familyName"
                      type="text"
                      placeholder="e.g. Smith"
                    />
                  </UFormField>
                </div>

                <UFormField
                  label="Additional names"
                  name="additionalNamesStr"
                  description="Comma-separated (e.g. Nicknames)"
                >
                  <template #hint>
                    <UBadge
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      label="Private"
                    />
                  </template>

                  <UInput
                    v-model="state.additionalNamesStr"
                    type="text"
                    placeholder="e.g. Marie, MJ"
                  />
                </UFormField>

                <UFormField
                  label="Affiliation"
                  name="affiliation"
                  description="Institution or organization"
                >
                  <template #hint>
                    <UBadge
                      color="success"
                      variant="subtle"
                      size="sm"
                      label="Shown publicly"
                    />
                  </template>

                  <UInput
                    v-model="state.affiliation"
                    type="text"
                    placeholder="e.g. University of Example"
                  />
                </UFormField>

                <UFormField
                  label="Home page"
                  name="homePage"
                  description="Personal or lab website URL"
                >
                  <template #hint>
                    <UBadge
                      color="success"
                      variant="subtle"
                      size="sm"
                      label="Shown publicly"
                    />
                  </template>

                  <UInput
                    v-model="state.homePage"
                    type="url"
                    :placeholder="homePagePlaceholder"
                  />
                </UFormField>

                <UFormField
                  label="Areas of interest"
                  name="areasOfInterestStr"
                  description="Comma-separated (e.g. machine learning, open science)"
                >
                  <template #hint>
                    <UBadge
                      color="neutral"
                      variant="subtle"
                      size="sm"
                      label="Private"
                    />
                  </template>

                  <UInput
                    v-model="state.areasOfInterestStr"
                    type="text"
                    placeholder="e.g. machine learning, open science"
                  />
                </UFormField>

                <UFormField
                  label="ORCID"
                  name="orcid"
                  description="Your ORCID identifier (e.g. 0000-0002-1825-0097)"
                >
                  <template #hint>
                    <UBadge
                      color="success"
                      variant="subtle"
                      size="sm"
                      label="Shown publicly"
                    />
                  </template>

                  <UInput
                    v-model="state.orcid"
                    type="text"
                    placeholder="e.g. 0000-0002-1825-0097"
                  />
                </UFormField>

                <div class="flex items-center justify-between gap-4">
                  <UButton type="submit" :loading="loading" color="primary">
                    Save changes
                  </UButton>

                  <p class="text-sm text-gray-500 dark:text-gray-400">
                    Last updated:
                    <ClientOnly>
                      {{
                        userData?.updated
                          ? $dayjs(userData.updated).format(
                              "DD MMMM, YYYY HH:mm",
                            )
                          : "-"
                      }}
                    </ClientOnly>
                  </p>
                </div>
              </UForm>
            </UCard>

            <!-- Account info (read-only) -->
            <UCard>
              <div class="flex items-center justify-between gap-4">
                <h2 class="mb-4 text-lg font-semibold">Account</h2>

                <UBadge
                  color="neutral"
                  variant="subtle"
                  size="sm"
                  label="Private"
                />
              </div>

              <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div class="flex items-center justify-between gap-1">
                    <label
                      class="block text-sm font-medium text-gray-500 dark:text-gray-300"
                    >
                      {{
                        userData?.anonymous
                          ? "Temporary Username"
                          : "Email Address"
                      }}
                    </label>
                  </div>

                  <p class="mt-1 text-gray-900 dark:text-white">
                    {{ userData?.login }}
                  </p>
                </div>

                <div>
                  <div class="flex items-center justify-between gap-1">
                    <label
                      class="block text-sm font-medium text-gray-500 dark:text-gray-300"
                    >
                      Account created
                    </label>
                  </div>

                  <p class="mt-1 text-gray-900 dark:text-white">
                    {{
                      userData?.created
                        ? $dayjs(userData.created).format("DD MMMM, YYYY")
                        : "-"
                    }}
                  </p>
                </div>

                <!-- Temporary accounts can't connect ORCID, but any already
                     connected can still disconnect it -->
                <div
                  v-if="
                    userData?.linkedOrcid ||
                    (providers?.orcid && userData && !userData.anonymous)
                  "
                >
                  <p
                    class="text-sm font-medium text-gray-500 dark:text-gray-300"
                  >
                    ORCID sign-in
                  </p>

                  <div
                    v-if="userData?.linkedOrcid"
                    class="mt-1 flex flex-wrap items-center gap-2"
                  >
                    <UIcon
                      name="i-simple-icons-orcid"
                      class="size-4 text-[#A6CE39]"
                    />

                    <a
                      :href="orcidUrl(userData.linkedOrcid)"
                      target="_blank"
                      rel="noopener"
                      class="text-gray-900 hover:underline dark:text-white"
                    >
                      {{ userData.linkedOrcid }}
                    </a>

                    <UButton
                      v-if="userData.hasPassword"
                      color="warning"
                      variant="soft"
                      size="sm"
                      label="Disconnect"
                      :loading="orcidUnlinkLoading"
                      @click="onUnlinkOrcid"
                    />
                  </div>

                  <UButton
                    v-else
                    to="/api/auth/orcid?intent=link"
                    external
                    class="mt-1"
                    color="neutral"
                    variant="outline"
                    size="sm"
                    label="Connect ORCID"
                    icon="i-simple-icons-orcid"
                    :ui="{ leadingIcon: 'text-[#A6CE39]' }"
                  />
                </div>
              </div>
            </UCard>

            <!-- Actions -->
            <UCard>
              <h2 class="mb-4 text-lg font-semibold">Account actions</h2>

              <div class="flex items-center justify-between gap-4">
                <!-- Accounts made through ORCID set their first password through
                     the reset email -->
                <UButton
                  v-if="userData && !userData.hasPassword"
                  to="/forgot-password"
                  label="Set a password"
                  icon="i-heroicons-key"
                />

                <UModal
                  v-else
                  title="Change password"
                  description="Update your account password"
                >
                  <UButton
                    color="primary"
                    variant="solid"
                    label="Change password"
                    icon="i-heroicons-key"
                  />

                  <template #body>
                    <UForm
                      :schema="passwordSchema"
                      :state="passwordState"
                      class="space-y-4"
                      @submit="onChangePassword"
                    >
                      <UFormField
                        label="Current password"
                        name="currentPassword"
                      >
                        <UInput
                          v-model="passwordState.currentPassword"
                          type="password"
                          placeholder="Enter current password"
                        />
                      </UFormField>

                      <UFormField label="New password" name="newPassword">
                        <UInput
                          v-model="passwordState.newPassword"
                          type="password"
                          placeholder="Enter new password"
                        />
                      </UFormField>

                      <UFormField
                        label="Confirm new password"
                        name="confirmPassword"
                      >
                        <UInput
                          v-model="passwordState.confirmPassword"
                          type="password"
                          placeholder="Confirm new password"
                        />
                      </UFormField>
                    </UForm>
                  </template>

                  <template #footer="{ close }">
                    <div class="flex w-full items-center justify-between gap-3">
                      <UButton
                        color="neutral"
                        variant="subtle"
                        label="Cancel"
                        @click="close"
                      />

                      <UButton
                        color="primary"
                        variant="solid"
                        label="Change password"
                        icon="i-heroicons-key"
                        :loading="passwordLoading"
                        @click="
                          (e: Event) =>
                            onChangePassword({
                              data: passwordState,
                            } as FormSubmitEvent<PasswordSchema>)
                        "
                      />
                    </div>
                  </template>
                </UModal>

                <UModal
                  title="Delete account"
                  description="Delete profile and all associated data"
                >
                  <UButton
                    color="error"
                    variant="soft"
                    label="Delete account"
                    icon="i-heroicons-trash"
                  />

                  <template #body>
                    <p class="font-medium text-red-500">
                      This action is permanent and cannot be undone. All your
                      data will be deleted. There is no recovery from this!
                    </p>
                  </template>

                  <template #footer="{ close }">
                    <div class="flex w-full items-center justify-between gap-3">
                      <UButton
                        color="neutral"
                        variant="subtle"
                        label="Cancel"
                        @click="close"
                      />

                      <UButton
                        color="error"
                        variant="solid"
                        label="Delete account"
                        icon="i-heroicons-trash"
                        :loading="deleteLoading"
                        @click="onDeleteAccount"
                      />
                    </div>
                  </template>
                </UModal>
              </div>
            </UCard>
          </div>
        </UPageBody>
      </UPage>
    </UContainer>
  </div>
</template>
