<script setup lang="ts">
import type { NavigationMenuItem } from "@nuxt/ui";

const { clear, user, loggedIn: loggedInSession } = useUserSession();
const route = useRoute();

const maintenanceMode =
  (useRuntimeConfig().public?.maintenanceMode as boolean) ?? false;

const logout = async () => {
  clear();
  await navigateTo("/login");
};

const headerItems = computed<NavigationMenuItem[]>(() => [
  {
    label: "My Profile",
    to:
      loggedInSession.value && user.value?.id
        ? `/users/${user.value?.id}`
        : "/login",
    active: route.path.startsWith(`/users/${user.value?.id}`),
  },
  {
    label: "Browse Profiles",
    active:
      route.path.startsWith("/search/au") ||
      route.path.startsWith("/search/ao"),
    to: "/search/au",
    children: [
      {
        label: "Researchers",
        to: "/search/au",
        icon: "mingcute:user-search-fill",
        description: "Find researchers by name or identifiers",
        active: route.path.startsWith("/search/au"),
      },
      {
        label: "Organizations",
        to: "/search/ao",
        icon: "gis:search-poi",
        description: "Find organizations by name",
        active: route.path.startsWith("/search/ao"),
      },
    ],
  },
  {
    label: "Browse Datasets",
    active: route.path.startsWith("/search/datasets"),
    to: "/search/datasets",
  },
  {
    label: "More",
    active:
      route.path.startsWith("/evaluate") ||
      route.path.startsWith("/integrations") ||
      route.path.startsWith("/metrics"),
    children: [
      {
        label: "Evaluate Datasets",
        to: "/evaluate",
        icon: "i-heroicons-clipboard-document-check",
        description: "Assess dataset quality and readiness",
        active: route.path.startsWith("/evaluate"),
      },
      {
        label: "Integrate",
        to: "/integrations",
        icon: "i-heroicons-puzzle-piece",
        description: "Connect your data pipelines and tools",
        active: route.path.startsWith("/integrations"),
      },
      {
        label: "Platform Metrics",
        to: "/metrics",
        icon: "i-heroicons-chart-bar",
        description: "View platform-wide statistics and metrics",
        active: route.path.startsWith("/metrics"),
      },
    ],
  },
]);

// Top-level desktop links have no icons; add them for the flat mobile list.
const mobileIcons: Record<string, string> = {
  "My Profile": "i-heroicons-user-circle",
  "Browse Datasets": "i-heroicons-circle-stack",
};

// The header's right-side actions (announcements, docs, account) are hidden
// on small screens to avoid crowding, so surface them in the mobile menu.
const mobileHeaderItems = computed<NavigationMenuItem[][]>(() => [
  // Flatten dropdowns (Browse Profiles, More) so every link is one tap away.
  headerItems.value.flatMap((item) => {
    if (!item.children) {
      return [
        { ...item, icon: mobileIcons[item.label as string] ?? item.icon },
      ];
    }

    return item.children.map((child) =>
      item.label === "Browse Profiles"
        ? { ...child, label: `Browse ${child.label}` }
        : child,
    );
  }),
  [
    {
      label: "Announcements",
      to: "/announcements",
      icon: "i-heroicons-megaphone-20-solid",
      active: route.path.startsWith("/announcements"),
    },
    {
      label: "Documentation",
      to: "https://docs.scholardata.io",
      target: "_blank",
      icon: "solar:document-broken",
    },
  ],
  loggedInSession.value
    ? [
        {
          label: "Account Settings",
          to: "/profile",
          icon: "i-heroicons-cog-6-tooth",
          active: route.path.startsWith("/profile"),
        },
        {
          label: "Logout",
          icon: "i-heroicons-arrow-right-on-rectangle",
          onSelect: logout,
        },
      ]
    : [
        {
          label: "Sign in",
          to: "/login",
          icon: "i-heroicons-arrow-right-20-solid",
          active: route.path.startsWith("/login"),
        },
      ],
]);

const footerItems: NavigationMenuItem[] = [
  {
    label: "Status",
    to: "/status",
    icon: "i-heroicons-signal-solid",
  },
  {
    label: "Contact Us",
    to: "/contact",
    icon: "i-heroicons-envelope-solid",
    target: "_blank",
  },
  {
    label: "Documentation",
    to: "https://docs.scholardata.io",
    target: "_blank",
    icon: "solar:document-broken",
  },
  {
    label: "GitHub",
    to: "https://github.com/data-S-index/web-app",
    target: "_blank",
    icon: "i-simple-icons-github",
  },
];
</script>

<template>
  <div class="relative">
    <!-- Home: the animated citation network; everywhere else: a static backdrop -->
    <UiCitationNetwork
      v-if="route.path === '/'"
      class="absolute inset-x-0 top-0 -z-10 h-[110vh] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
      :max-opacity="1.15"
      :pulse-interval="0.7"
    />

    <UiColorBackdrop v-else class="absolute inset-0 -z-10 h-full" />

    <UHeader>
      <template #title>
        <NuxtLink to="/" class="flex text-2xl font-bold">
          Scholar Data
        </NuxtLink>
      </template>

      <UNavigationMenu :items="headerItems" class="hidden md:flex" />

      <template #right>
        <UTooltip text="Announcements">
          <UButton
            class="hidden md:inline-flex"
            to="/announcements"
            icon="i-heroicons-megaphone-20-solid"
            color="neutral"
            variant="ghost"
            aria-label="Announcements"
          />
        </UTooltip>

        <UTooltip text="Documentation">
          <UButton
            class="hidden md:inline-flex"
            to="https://docs.scholardata.io"
            target="_blank"
            rel="noopener noreferrer"
            icon="solar:document-broken"
            color="neutral"
            variant="ghost"
            aria-label="Documentation"
          />
        </UTooltip>

        <AuthState v-slot="{ loggedIn }">
          <div
            v-if="loggedIn"
            class="hidden items-center justify-center gap-3 md:flex"
          >
            <NuxtLink to="/profile">
              <UTooltip text="View your account settings">
                <UAvatar
                  :src="`https://api.dicebear.com/9.x/thumbs/svg?seed=${user?.id}`"
                  :alt="user?.login"
                  class="squircle cursor-pointer rounded-none"
                />
              </UTooltip>
            </NuxtLink>

            <UButton color="neutral" variant="outline" @click="logout">
              Logout
            </UButton>
          </div>

          <div v-else class="hidden items-center justify-center gap-3 md:flex">
            <UButton to="/login" variant="outline">
              Sign in
              <template #trailing>
                <Icon name="i-heroicons-arrow-right-20-solid" size="20" />
              </template>
            </UButton>

            <UButton to="/signup" class="hidden">
              <template #trailing>
                <Icon name="i-heroicons-arrow-right-20-solid" size="20" />
              </template>
              Sign up
            </UButton>
          </div>
        </AuthState>
      </template>

      <template #body>
        <div class="px-1 pb-2 md:hidden">
          <UNavigationMenu
            :items="mobileHeaderItems"
            orientation="vertical"
            class="-mx-2.5"
          />
        </div>
      </template>
    </UHeader>

    <UAlert
      v-if="maintenanceMode"
      color="warning"
      variant="subtle"
      title="Site is currently under maintenance"
      description="Some features may be unavailable or limited during this time. We apologize for any inconvenience and appreciate your patience."
      icon="i-heroicons-exclamation-triangle-solid"
    />

    <UMain>
      <slot />
    </UMain>

    <UFooter>
      <template #left>
        <p class="text-muted text-sm">
          Copyright © {{ new Date().getFullYear() }}
        </p>
      </template>

      <!-- Let the links wrap on narrow screens instead of truncating. -->
      <UNavigationMenu
        :items="footerItems"
        variant="link"
        color="primary"
        :ui="{
          root: 'w-full justify-center lg:w-auto',
          list: 'flex-wrap justify-center gap-x-1',
          item: 'py-0.5 lg:py-2',
        }"
      />

      <template #right>
        <p class="text-muted text-sm">Made with ♥ by the S-Index Team</p>
      </template>
    </UFooter>
  </div>
</template>
