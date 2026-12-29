import type { Metadata } from "next";

import { InstalledPwaOnly } from "@/components/installed-pwa-only";
import {
  ProfileAvatarForm,
  ProfileDetailsForm,
  ProfileEmailForm,
  ProfileOfflineForm,
  ProfilePasswordForm,
  ProfileThemeForm,
} from "@/components/profile-forms";
import { ProfileDeleteAccount } from "@/components/profile-delete-account";
import { PwaInstallCard } from "@/components/pwa-install";
import { UserAvatar } from "@/components/user-avatar";
import { he } from "@/lib/i18n/he";
import { requireUser } from "@/server/auth/current-user";

export const metadata: Metadata = { title: he.profile.title };

export default async function ProfileSettingsPage() {
  const user = await requireUser();

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <header className="card flex flex-wrap items-center gap-4 p-5">
        <UserAvatar
          avatar={user.avatar}
          displayName={user.displayName}
          username={user.username}
          className="size-16 text-2xl"
        />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold text-ink">{user.displayName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
            <span dir="ltr">@{user.username}</span>
            <span aria-hidden="true">·</span>
            <span dir="ltr">{user.email}</span>
          </p>
        </div>
      </header>

      <p className="text-sm leading-relaxed text-muted">{he.profile.subtitle}</p>

      <div className="grid gap-4 md:grid-cols-2 md:items-start">
        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.profile.avatarTitle}</h2>
          <p className="hint">{he.profile.avatarHint}</p>
          <ProfileAvatarForm avatar={user.avatar} />
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.profile.detailsTitle}</h2>
          <ProfileDetailsForm username={user.username} displayName={user.displayName} />
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.profile.emailTitle}</h2>
          <ProfileEmailForm email={user.email} />
        </section>

        <section className="card flex flex-col gap-3 p-5">
          <h2 className="section-title">{he.profile.passwordTitle}</h2>
          <ProfilePasswordForm />
        </section>

        <section className="card flex flex-col gap-3 p-5 md:col-span-2 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-1">
            <h2 className="section-title">{he.profile.themeTitle}</h2>
            <p className="hint">{he.profile.themeHint}</p>
          </div>
          <ProfileThemeForm />
        </section>

        <InstalledPwaOnly>
          <section className="card flex flex-col gap-3 p-5 md:col-span-2">
            <div className="flex flex-col gap-1">
              <h2 className="section-title">{he.offline.title}</h2>
              <p className="hint">{he.offline.hint}</p>
            </div>
            <ProfileOfflineForm enabled={user.offlineEnabled} />
          </section>
        </InstalledPwaOnly>

        <PwaInstallCard />

        <section className="card flex flex-col gap-3 border-danger/30 p-5 md:col-span-2">
          <div className="flex flex-col gap-1">
            <h2 className="section-title text-danger">{he.profile.deleteAccountTitle}</h2>
            <p className="hint">{he.profile.deleteAccountHint}</p>
          </div>
          <ProfileDeleteAccount />
        </section>
      </div>
    </div>
  );
}
