export type EmbedTheme = "light" | "dark" | "auto";

// Nuxt UI's dark-mode values (its `.dark` block), reused for `?theme=auto`
// inside a prefers-color-scheme query.
const DARK_VARS = `
  --ui-text-dimmed: var(--ui-color-neutral-500);
  --ui-text-muted: var(--ui-color-neutral-400);
  --ui-text-toned: var(--ui-color-neutral-300);
  --ui-text: var(--ui-color-neutral-200);
  --ui-text-highlighted: #fff;
  --ui-text-inverted: var(--ui-color-neutral-900);
  --ui-bg: var(--ui-color-neutral-900);
  --ui-bg-muted: var(--ui-color-neutral-800);
  --ui-bg-elevated: var(--ui-color-neutral-800);
  --ui-bg-accented: var(--ui-color-neutral-700);
  --ui-bg-inverted: #fff;
  --ui-border: var(--ui-color-neutral-800);
  --ui-border-muted: var(--ui-color-neutral-700);
  --ui-border-accented: var(--ui-color-neutral-700);
  --ui-border-inverted: #fff;
  --embed-accent: var(--ui-color-primary-400);
`;

/**
 * Shared page setup for the /embed/* iframes.
 *
 * The host page picks the card's look with `?theme=`:
 * - `light` (default): white card
 * - `dark`: dark card
 * - `auto`: follows the visitor's system setting
 *
 * The page itself stays transparent, so only the card shows on the host site.
 */
export function useEmbedTheme() {
  const route = useRoute();

  const theme = computed<EmbedTheme>(() => {
    const value = route.query.theme;

    return value === "dark" || value === "auto" ? value : "light";
  });

  useHead({
    htmlAttrs: {
      class: computed(() => `embed-iframe embed-theme-${theme.value}`),
    },
    bodyAttrs: { class: "embed-iframe" },
    style: [
      {
        textContent: `
          html.embed-iframe, body.embed-iframe {
            margin: 0;
            padding: 0;
            overflow: hidden;
            background: transparent !important;
          }
          /* Match whatever scheme the host page uses, so browsers don't paint
             an opaque backdrop behind the iframe on dark sites. */
          html.embed-iframe {
            color-scheme: light dark;
            --embed-accent: var(--ui-color-primary-700);
          }
          html.embed-iframe.embed-theme-dark {
            ${DARK_VARS}
          }
          @media (prefers-color-scheme: dark) {
            html.embed-iframe.embed-theme-auto {
              ${DARK_VARS}
            }
          }
        `,
      },
    ],
  });

  return { theme };
}
