<script setup lang="ts">
useSeoMeta({
  title: "Privacy Policy",
  description:
    "Privacy Policy explaining how Scholar Data collects, uses, and protects your information.",
});

useScholarOgImage({
  title: "Privacy Policy",
  description:
    "Privacy Policy explaining how Scholar Data collects, uses, and protects your information.",
});
</script>

<template>
  <UContainer class="py-12">
    <div class="mx-auto max-w-3xl">
      <div class="mb-10 text-center">
        <h1 class="mb-4 text-3xl font-bold">Privacy Policy</h1>

        <p class="text-muted text-base">
          This Privacy Policy explains how Scholar Data ("we", "our", or "us")
          collects, uses, and protects information when you use our platform and
          related services. By using Scholar Data, you agree to the practices
          described in this policy.
        </p>
      </div>

      <div class="space-y-10">
        <section>
          <h2 class="mb-4 text-xl font-semibold">1. What We Collect</h2>

          <p class="text-muted mb-3 text-sm">
            We may collect the following types of information when you use
            Scholar Data:
          </p>

          <ul class="text-muted list-disc space-y-2 pl-6 text-sm">
            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Account information:</span
              >
              such as your name, email address, ORCID, institutional
              affiliation, and password when you create an account.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >ORCID sign-in information:</span
              >
              if you sign in with ORCID or connect it to your account, we
              receive your ORCID iD, your name, and your email address if you
              have made it public on your ORCID record. We never receive your
              ORCID password.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Profile information:</span
              >
              details you provide when building your researcher profile,
              including datasets you claim as yours.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Anonymous usage analytics:</span
              >
              aggregated, non-personally-identifiable data about how the
              platform is used, such as page views and general navigation
              patterns. We use
              <a
                href="https://umami.is"
                target="_blank"
                rel="noopener noreferrer"
                class="text-primary font-medium hover:underline"
                >Umami</a
              >, a privacy-focused analytics tool that does not collect personal
              information, does not use cookies, and does not track users across
              sites.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Support and feedback:</span
              >
              information you provide if you contact us with questions,
              feedback, or bug reports (for example via the contact form or
              GitHub issues).
            </li>
          </ul>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">
            2. How We Use Your Information
          </h2>

          <p class="text-muted mb-3 text-sm">
            We use the information we collect for purposes including:
          </p>

          <ul class="text-muted list-disc space-y-2 pl-6 text-sm">
            <li>Creating and managing your user account;</li>

            <li>
              Signing you in, including through ORCID if you choose to use it,
              and showing your ORCID iD on your public profile;
            </li>

            <li>
              Operating, maintaining, and improving Scholar Data and its
              features;
            </li>

            <li>
              Computing and displaying your S-index and dataset impact metrics;
            </li>

            <li>
              Monitoring service performance and security (for example, using
              logs and anonymous analytics); and
            </li>

            <li>
              Communicating with you about your account or updates to our
              services and policies.
            </li>
          </ul>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">3. Cookies and Analytics</h2>

          <p class="text-muted text-sm">
            Scholar Data uses cookies strictly to sign you in, keep you logged
            in, and remember your preferences. This includes a temporary cookie
            that holds your ORCID sign-in details while you finish signing in or
            signing up. For usage analytics, we use
            <a
              href="https://umami.is"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary font-medium hover:underline"
              >Umami</a
            >, a privacy-focused, open-source analytics platform. Umami does not
            collect any personally identifiable information (PII), does not use
            cookies for tracking, and does not track users across sites or
            sessions. The analytics data we collect is fully anonymous and used
            only to understand general usage patterns and improve the platform.
            We do not sell your personal information.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">4. Sharing of Information</h2>

          <p class="text-muted mb-3 text-sm">
            We may share information in the following situations:
          </p>

          <ul class="text-muted list-disc space-y-2 pl-6 text-sm">
            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Team members:</span
              >
              with members of the Scholar Data Team as needed to operate and
              improve the platform.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Service providers:</span
              >
              with trusted third-party vendors that provide infrastructure or
              related services (for example, cloud hosting) under appropriate
              agreements.
            </li>

            <li>
              <span class="font-medium text-gray-900 dark:text-gray-100"
                >Legal or safety reasons:</span
              >
              if we are required to do so by law, regulation, or valid legal
              process, or if we believe disclosure is necessary to protect the
              rights, safety, or security of users or our collaborators.
            </li>
          </ul>

          <p class="text-muted mt-4 text-sm">
            We do not sell or rent your personal information to third parties.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">5. Data Security</h2>

          <p class="text-muted text-sm">
            We use technical and organizational measures to help protect
            information processed through Scholar Data, including encrypted
            connections (HTTPS/TLS) and regularly updated systems. However, no
            method of transmission or storage is completely secure, and we
            cannot guarantee absolute security.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">6. Data Retention</h2>

          <p class="text-muted text-sm">
            We retain information for as long as reasonably necessary to operate
            the platform and meet legal or institutional requirements. When
            information is no longer needed, we aim to delete or anonymize it in
            a reasonable timeframe.
          </p>

          <p class="text-muted mt-4 text-sm">
            If you connect ORCID, we keep that connection until you disconnect
            it, reset your password by email, or delete your account.
            Disconnecting ORCID does not remove the ORCID iD shown on your
            public profile, which you can edit or remove separately in your
            profile settings.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">7. Your Choices and Rights</h2>

          <p class="text-muted mb-3 text-sm">
            Depending on your location and applicable laws, you may have certain
            rights regarding your personal information, such as:
          </p>

          <ul class="text-muted list-disc space-y-2 pl-6 text-sm">
            <li>Requesting access to the information we hold about you;</li>

            <li>
              Requesting corrections to inaccurate or incomplete information;
            </li>

            <li>
              Requesting deletion of certain information, where appropriate; and
            </li>

            <li>
              Limiting or objecting to certain types of processing, where
              permitted by law.
            </li>
          </ul>

          <p class="text-muted mt-4 text-sm">
            To exercise these rights or ask questions about your data, you can
            contact us using the details below.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">
            8. Third-Party Links and Services
          </h2>

          <p class="text-muted text-sm">
            Scholar Data links to and aggregates data from external services
            including DataCite, EMDB, OpenAlex, Make Data Count, F-UJI, Software
            Heritage, and Hugging Face. This Privacy Policy applies only to
            Scholar Data. We are not responsible for the privacy practices of
            third-party sites or services.
          </p>

          <p class="text-muted mt-4 text-sm">
            If you choose to sign in with ORCID, you are sent to ORCID's website
            to confirm your identity. ORCID handles your information there under
            the
            <a
              href="https://info.orcid.org/privacy-policy/"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary font-medium hover:underline"
              >ORCID Privacy Policy</a
            >.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">9. Changes to This Policy</h2>

          <p class="text-muted text-sm">
            We may update this Privacy Policy from time to time to reflect
            changes to our practices or legal requirements. When we do, we will
            update the "Last updated" date below. Your continued use of Scholar
            Data after changes are posted means you accept the updated policy.
          </p>
        </section>

        <USeparator />

        <section>
          <h2 class="mb-4 text-xl font-semibold">10. Contact Us</h2>

          <p class="text-muted text-sm">
            If you have questions about this Privacy Policy or how your
            information is handled, please contact us through our
            <a
              href="https://tally.so/r/jaJR2Y"
              target="_blank"
              rel="noopener noreferrer"
              class="text-primary font-medium hover:underline"
              >contact form</a
            >.
          </p>
        </section>

        <USeparator />

        <p class="text-muted text-center text-xs">
          Last updated: December 12, 2026
        </p>
      </div>
    </div>
  </UContainer>
</template>
