"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  GitBranch,
  LoaderCircle,
  Monitor,
  RefreshCw,
  Smartphone,
} from "lucide-react";

const RELEASES_API =
  "https://api.github.com/repos/hemanth174/HOME_AUTOMATION/releases?per_page=20";
const RELEASES_PAGE =
  "https://github.com/hemanth174/HOME_AUTOMATION/releases";

function getInstallerAsset(release) {
  return release.assets?.find((asset) =>
    /^VikaTech-Setup-.*\.exe$/i.test(asset.name || ""),
  );
}

function formatReleaseDate(value) {
  if (!value) return "Release date unavailable";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(new Date(value));
  } catch {
    return "Release date unavailable";
  }
}

export default function LandingDownloadCenter() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [appInstalled, setAppInstalled] = useState(false);
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [releases, setReleases] = useState([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState("");
  const [releaseStatus, setReleaseStatus] = useState("loading");

  const loadReleases = useCallback(async () => {
    setReleaseStatus("loading");
    try {
      const response = await fetch(RELEASES_API, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store",
      });
      if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
      const data = await response.json();
      const publishedReleases = Array.isArray(data)
        ? data
            .filter((release) => !release.draft && !release.prerelease)
            .map((release) => ({
              ...release,
              installer: getInstallerAsset(release),
            }))
            .filter((release) => release.installer?.browser_download_url)
        : [];

      setReleases(publishedReleases);
      setSelectedReleaseId((current) =>
        publishedReleases.some((release) => String(release.id) === current)
          ? current
          : String(publishedReleases[0]?.id || ""),
      );
      setReleaseStatus(publishedReleases.length ? "ready" : "empty");
    } catch {
      setReleases([]);
      setSelectedReleaseId("");
      setReleaseStatus("error");
    }
  }, []);

  useEffect(() => {
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      Boolean(window.navigator.standalone);
    setAppInstalled(Boolean(isStandalone));

    if (window.__vikatechInstallPrompt) {
      setInstallPrompt(window.__vikatechInstallPrompt);
    }

    const captureInstallPrompt = (event) => {
      event.preventDefault();
      window.__vikatechInstallPrompt = event;
      setInstallPrompt(event);
    };
    const handleInstalled = () => {
      window.__vikatechInstallPrompt = null;
      setInstallPrompt(null);
      setAppInstalled(true);
      setShowInstallHelp(false);
    };

    window.addEventListener("beforeinstallprompt", captureInstallPrompt);
    window.addEventListener("appinstalled", handleInstalled);
    loadReleases();

    return () => {
      window.removeEventListener("beforeinstallprompt", captureInstallPrompt);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, [loadReleases]);

  const selectedRelease =
    releases.find((release) => String(release.id) === selectedReleaseId) ||
    releases[0];

  const handleInstallClick = async () => {
    if (appInstalled) return;
    const prompt = installPrompt || window.__vikatechInstallPrompt;
    if (!prompt) {
      setShowInstallHelp(true);
      return;
    }

    window.__vikatechInstallPrompt = null;
    setInstallPrompt(null);
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice?.outcome === "accepted") setAppInstalled(true);
    } catch {
      setShowInstallHelp(true);
    }
  };

  return (
    <section
      id="downloads"
      className="scroll-mt-24 border-t border-lp-outline-variant bg-lp-surface-lowest px-5 py-12 md:px-6 md:py-20"
    >
      <div className="mx-auto max-w-7xl">
        <div className="mb-8 flex flex-col gap-5 md:mb-10 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 className="font-headline-md text-2xl font-extrabold text-lp-on-surface md:text-4xl">
              Get VikaTech on your devices
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-lp-on-surface-variant md:text-[15px]">
              Use the installable web app for quick access anywhere, or download
              the focused Windows desktop app for your control room.
            </p>
          </div>
          <a
            href={RELEASES_PAGE}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-fit items-center gap-2 rounded border border-lp-outline-variant px-4 py-2.5 font-label-caps text-[10px] font-bold text-lp-on-surface transition-colors hover:border-lp-primary-container hover:text-lp-primary-container"
          >
            <GitBranch size={14} aria-hidden="true" />
            GitHub releases
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        </div>

        <div className="grid gap-4 md:grid-cols-2 md:gap-6">
          <article className="relative overflow-hidden rounded border border-lp-outline-variant bg-lp-surface p-5 md:p-7">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-lp-primary-container/30 bg-lp-primary-container/10 text-lp-primary-container">
                <Smartphone size={20} aria-hidden="true" />
              </div>
              <span className="rounded-full border border-lp-primary-container/25 bg-lp-primary-container/10 px-2.5 py-1 font-label-caps text-[9px] font-bold text-lp-primary-container">
                PWA
              </span>
            </div>
            <h3 className="font-headline-md text-xl font-extrabold text-lp-on-surface">
              Install the web app
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-lp-on-surface-variant">
              Keep VikaTech one tap away with a fast, update-free install from
              your browser. Your dashboard stays connected to the same account.
            </p>
            <button
              type="button"
              onClick={handleInstallClick}
              disabled={appInstalled}
              className="mt-6 inline-flex min-h-11 items-center gap-2 rounded bg-lp-primary-container px-4 py-3 font-label-caps text-[11px] font-bold text-lp-on-primary-container transition-all hover:shadow-[0_0_20px_rgba(0,255,65,0.2)] disabled:cursor-default disabled:opacity-70"
            >
              {appInstalled ? (
                <CheckCircle2 size={16} aria-hidden="true" />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              {appInstalled ? "Installed on this device" : "Install VikaTech"}
            </button>
            {showInstallHelp && !appInstalled && (
              <p className="mt-4 max-w-md text-xs leading-relaxed text-lp-on-surface-variant">
                Use your browser menu and choose <strong>Install app</strong> or
                <strong> Add to Home Screen</strong>. On iPhone or iPad, open
                VikaTech in Safari and choose <strong>Share → Add to Home Screen</strong>.
              </p>
            )}
          </article>

          <article className="relative overflow-hidden rounded border border-lp-outline-variant bg-lp-surface p-5 md:p-7">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-lp-primary-container/30 bg-lp-primary-container/10 text-lp-primary-container">
                <Monitor size={20} aria-hidden="true" />
              </div>
              <span className="rounded-full border border-lp-outline-variant bg-lp-surface-low px-2.5 py-1 font-label-caps text-[9px] font-bold text-lp-on-surface-variant">
                WINDOWS DESKTOP
              </span>
            </div>
            <h3 className="font-headline-md text-xl font-extrabold text-lp-on-surface">
              Download the desktop app
            </h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-lp-on-surface-variant">
              Choose a published version below. The list reads from GitHub, so
              new installer releases appear here without changing this page.
            </p>

            {releaseStatus === "loading" && (
              <div className="mt-6 flex items-center gap-2 text-xs font-bold text-lp-on-surface-variant" role="status">
                <LoaderCircle size={15} className="animate-spin text-lp-primary-container" aria-hidden="true" />
                Checking GitHub releases…
              </div>
            )}

            {releaseStatus === "ready" && selectedRelease && (
              <div className="mt-6 space-y-3">
                <label
                  htmlFor="vikatech-desktop-version"
                  className="block font-label-caps text-[10px] font-bold text-lp-on-surface-variant"
                >
                  Installer version
                </label>
                <div className="relative">
                  <select
                    id="vikatech-desktop-version"
                    value={selectedReleaseId}
                    onChange={(event) => setSelectedReleaseId(event.target.value)}
                    className="min-h-11 w-full appearance-none rounded border border-lp-outline-variant bg-lp-surface-low px-3 pr-10 text-sm font-bold text-lp-on-surface outline-none transition-colors focus:border-lp-primary-container"
                  >
                    {releases.map((release) => (
                      <option key={release.id} value={String(release.id)}>
                        {release.name || release.tag_name} · {release.tag_name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-lp-on-surface-variant"
                    aria-hidden="true"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-lp-on-surface-variant">
                    Published {formatReleaseDate(selectedRelease.published_at)}
                  </span>
                  <a
                    href={selectedRelease.installer.browser_download_url}
                    className="inline-flex min-h-11 items-center gap-2 rounded bg-lp-primary-container px-4 py-3 font-label-caps text-[11px] font-bold text-lp-on-primary-container transition-all hover:shadow-[0_0_20px_rgba(0,255,65,0.2)]"
                  >
                    <Download size={16} aria-hidden="true" />
                    Download .exe
                  </a>
                </div>
              </div>
            )}

            {releaseStatus === "empty" && (
              <div className="mt-6 flex gap-3 rounded border border-lp-outline-variant bg-lp-surface-low p-3 text-xs leading-relaxed text-lp-on-surface-variant">
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-lp-primary-container" aria-hidden="true" />
                <span>
                  No desktop installer release is published yet. The version
                  dropdown will appear after a VikaTech installer is attached to
                  a GitHub Release.
                </span>
              </div>
            )}

            {releaseStatus === "error" && (
              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded border border-lp-outline-variant bg-lp-surface-low p-3 text-xs text-lp-on-surface-variant">
                <span className="flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0 text-amber-300" aria-hidden="true" />
                  GitHub releases are temporarily unavailable.
                </span>
                <button
                  type="button"
                  onClick={loadReleases}
                  className="inline-flex items-center gap-1.5 font-bold text-lp-primary-container hover:underline"
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  Retry
                </button>
              </div>
            )}
          </article>
        </div>
      </div>
    </section>
  );
}
