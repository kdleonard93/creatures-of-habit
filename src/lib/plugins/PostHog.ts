import type { PostHogConfig } from 'posthog-js';
import { PUBLIC_POSTHOG_KEY } from '$env/static/public';

export const POSTHOG_INGEST_HOST = 'https://us.i.posthog.com';
export const POSTHOG_ASSETS_HOST = 'https://us-assets.i.posthog.com';
export const POSTHOG_UI_HOST = 'https://us.posthog.com';
// Same-origin proxy path (see hooks.server.ts), so ad blockers don't drop events.
export const POSTHOG_PROXY_PATH = '/ingest';

export const posthogConfig: Partial<PostHogConfig> = {
    api_host: POSTHOG_PROXY_PATH,
    ui_host: POSTHOG_UI_HOST,
    capture_pageview: 'history_change',
    capture_pageleave: true,
    capture_exceptions: true,
    capture_performance: { web_vitals: true, network_timing: false },
    person_profiles: 'identified_only',
    disable_session_recording: true,
    enable_heatmaps: false,
    autocapture: false,
    debug: false
};

export const getPostHogKey = (): string => PUBLIC_POSTHOG_KEY ?? '';
