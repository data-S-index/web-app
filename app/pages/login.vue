<script setup lang="ts">
import { z } from "zod";
import type { FormSubmitEvent } from "#ui/types";

const config = useRuntimeConfig();

const { environment } = config.public;

const { loggedIn, user } = useUserSession();
const route = useRoute();

const routeQueryParams = route.query;

if (loggedIn.value) {
  const userId = user.value?.id;
  if (userId) {
    await navigateTo(`/users/${userId}`);
  } else {
    await navigateTo("/");
  }
}

definePageMeta({
  layout: "auth",
});

useSeoMeta({
  title: "Login",
  description: "Sign in to Scholar Data to get credit for the data you share.",
});

useScholarOgImage({
  title: "Login",
  description: "Sign in to Scholar Data to get credit for the data you share.",
});

// Set by /api/auth/orcid when ORCID sign-in doesn't work out
const orcidNotice = computed(() => orcidOutcomeNotice(route.query.orcid));

const toast = useToast();
const loading = ref(false);

const showPassword = ref(false);

const schema = z.object({
  login: z.string().min(3, "Must be at least 3 characters"),
  password: z.string().min(8, "Must be at least 8 characters"),
});

type Schema = z.output<typeof schema>;

console.log("routeQueryParams", environment);

const state = reactive({
  login:
    environment === "development"
      ? ((routeQueryParams.login as string) ?? "lonesomevermouth")
      : "",
  password: environment === "development" ? "12345678" : "",
});

async function onSubmit(event: FormSubmitEvent<Schema>) {
  const body = {
    login: event.data.login,
    password: event.data.password,
  };

  loading.value = true;

  await $fetch("/api/auth/login", {
    body,
    method: "POST",
  })
    .then((response) => {
      // toast.add({
      //   title: "Login successful",
      //   description: "You can now access your account",
      //   icon: "material-symbols:check-circle-outline",
      // });

      const redirectUrl = safeRedirectUrl(
        routeQueryParams.redirect,
        window.location.origin,
      );

      if (redirectUrl) {
        window.location.href = redirectUrl;
      } else {
        const userId = response.userId;
        if (userId) {
          window.location.href = `/users/${userId}`;
        } else {
          window.location.href = "/";
        }
      }
    })
    .catch((error) => {
      console.error(error);

      toast.add({
        title: "Error logging in",
        color: "error",
        description: error.data.statusMessage,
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
    <div class="w-full max-w-sm p-1">
      <div class="flex flex-col items-center justify-center">
        <Icon name="iconoir:lock" :size="40" />

        <h2 class="my-1 text-2xl font-bold">Welcome back</h2>

        <p class="font-medium text-slate-600">
          Don't have an account?
          <NuxtLink to="/signup" class="text-primary-500 font-medium">
            Sign up
          </NuxtLink>
        </p>
      </div>

      <UAlert
        v-if="orcidNotice"
        class="mt-6"
        variant="subtle"
        icon="i-heroicons-exclamation-circle"
        :color="orcidNotice.color"
        :title="orcidNotice.title"
        :description="orcidNotice.description"
      />

      <AppOrcidButton label="Sign in with ORCID" />

      <UForm
        :schema="schema"
        :state="state"
        class="mt-6 space-y-4"
        @submit="onSubmit"
      >
        <UFormField label="Email or Username" name="login">
          <UInput v-model="state.login" type="text" />
        </UFormField>

        <UFormField label="Password" name="password">
          <template #hint>
            <NuxtLink
              to="/forgot-password"
              class="text-primary-500 font-medium hover:underline"
            >
              Forgot your password?
            </NuxtLink>
          </template>

          <UInput
            v-model="state.password"
            :type="showPassword ? 'text' : 'password'"
          >
            <template #trailing>
              <Icon
                name="solar:eye-linear"
                size="16"
                class="cursor-pointer text-slate-400 transition-colors hover:text-slate-600"
                @mousedown="showPassword = true"
                @mouseup="showPassword = false"
              />
            </template>
          </UInput>
        </UFormField>

        <UButton
          type="submit"
          class="flex w-full justify-center"
          :loading="loading"
        >
          <template #trailing>
            <Icon name="i-heroicons-arrow-right-20-solid" size="20" />
          </template>
          Continue
        </UButton>
      </UForm>
    </div>

    <template #footer>
      <p class="text-center text-sm text-balance">
        By signing in, you agree to our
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
