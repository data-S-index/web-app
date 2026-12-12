<script setup lang="ts">
import { z } from "zod";
import type { FormSubmitEvent } from "#ui/types";

const { loggedIn, user } = useUserSession();

if (loggedIn.value) {
  await navigateTo(user.value?.id ? `/users/${user.value.id}` : "/");
}

definePageMeta({
  layout: "auth",
});

useSeoMeta({
  title: "Finish Signing Up",
  description: "Finish creating your Scholar Data account with ORCID.",
});

useScholarOgImage({
  title: "Finish Signing Up",
  description: "Finish creating your Scholar Data account with ORCID.",
});

const toast = useToast();
const loading = ref(false);

// The ORCID iD and name held in a sealed cookie since the ORCID sign-in
const { data: pending, error: pendingError } = await useFetch(
  "/api/auth/orcid/pending",
);

const schema = z.object({
  emailAddress: z.email("Enter a valid email address"),
  familyName: z.string().trim().max(100, "Must be 100 characters or fewer"),
  givenName: z
    .string()
    .trim()
    .min(1, "Given name is required")
    .max(100, "Must be 100 characters or fewer"),
});

type Schema = z.output<typeof schema>;

const state = reactive({
  emailAddress: pending.value?.email ?? "",
  familyName: pending.value?.familyName ?? "",
  givenName: pending.value?.givenName ?? "",
});

async function onSubmit(event: FormSubmitEvent<Schema>) {
  loading.value = true;

  await $fetch("/api/auth/orcid/complete", {
    body: event.data,
    method: "POST",
  })
    .then((response) => {
      // A full load so the app picks up the new session
      window.location.href = `/users/${response.userId}`;
    })
    .catch((error) => {
      console.error(error.data);

      toast.add({
        title: "Error creating account",
        color: "error",
        description: error.data?.statusMessage,
        icon: "material-symbols:error",
      });
    })
    .finally(() => {
      loading.value = false;
    });
}
</script>

<template>
  <UCard class="w-full max-w-sm bg-white/75 backdrop-blur dark:bg-white/5">
    <div class="flex flex-col gap-6 p-1">
      <div class="text-center">
        <h2 class="my-1 text-2xl font-bold">Finish signing up</h2>

        <p class="text-sm text-slate-600">
          We need an email address to finish creating your account.
        </p>
      </div>

      <template v-if="pendingError || !pending">
        <UAlert
          color="warning"
          variant="subtle"
          title="Your ORCID sign-in has expired"
          description="Sign in with ORCID again to continue."
          icon="i-heroicons-clock"
        />

        <UButton
          to="/api/auth/orcid"
          external
          block
          color="neutral"
          variant="outline"
          icon="i-simple-icons-orcid"
          :ui="{ leadingIcon: 'text-[#A6CE39]' }"
        >
          Sign in with ORCID
        </UButton>
      </template>

      <template v-else>
        <div
          class="flex items-center gap-3 rounded-lg border border-(--ui-border) px-4 py-3"
        >
          <UIcon name="i-simple-icons-orcid" class="size-6 text-[#A6CE39]" />

          <div class="flex flex-col">
            <span class="text-sm text-(--ui-text-muted)">Signed in as</span>

            <a
              :href="orcidUrl(pending.orcid)"
              target="_blank"
              rel="noopener"
              class="font-mono text-sm font-medium hover:underline"
            >
              {{ orcidUrl(pending.orcid) }}
            </a>
          </div>
        </div>

        <UForm
          :schema="schema"
          :state="state"
          class="flex flex-col gap-4"
          @submit="onSubmit"
        >
          <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <UFormField label="Given name" name="givenName">
              <UInput
                v-model="state.givenName"
                type="text"
                autocomplete="given-name"
              />
            </UFormField>

            <UFormField label="Family name" name="familyName">
              <UInput
                v-model="state.familyName"
                type="text"
                autocomplete="family-name"
              />
            </UFormField>
          </div>

          <UFormField label="Email address" name="emailAddress">
            <UInput
              v-model="state.emailAddress"
              type="email"
              placeholder="you@university.edu"
              autocomplete="email"
            />
          </UFormField>

          <UButton
            type="submit"
            block
            trailing-icon="i-heroicons-arrow-right-20-solid"
            :loading="loading"
            class="mt-2"
          >
            Create account
          </UButton>
        </UForm>

        <p class="text-muted text-sm">
          Already have a Scholar Data account?
          <NuxtLink to="/login" class="text-primary-500 font-medium">
            Sign in with your password
          </NuxtLink>
          and connect ORCID from your profile.
        </p>
      </template>
    </div>

    <template #footer>
      <p class="text-center text-sm text-balance">
        By signing up, you agree to our
        <NuxtLink to="/terms" class="text-primary-500 text-sm font-medium">
          Terms of Service</NuxtLink
        >
        and
        <NuxtLink to="/privacy" class="text-primary-500 text-sm font-medium">
          Privacy Policy</NuxtLink
        >.
      </p>
    </template>
  </UCard>
</template>
