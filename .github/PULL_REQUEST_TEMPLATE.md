## Summary

<!-- Describe what changed and why in plain English. -->

Fixes #

## Release Notes

<!-- Group user-facing or operational changes for SemVer GitHub Releases (delete unused sections). -->

### Server / API
-

### Client / UI
-

### Database / Ops
-

## Verification Checklist

### Code & Tests
- [ ] `pnpm check` passes (app + test tsconfigs)
- [ ] `pnpm lint` and `pnpm format:check` pass
- [ ] `pnpm test` passes (new/updated tests added for changed behavior)
- [ ] `pnpm build` passes

### Database & Migrations (skip if no schema change)
- [ ] Generated forward-only migration in `migrations/` and reviewed SQL line by line
- [ ] `pnpm db:check` passes
- [ ] `pnpm db:check-drift` passes locally
- [ ] Additive / rollback-safe, or pre-migration duplicate check / reconciliation documented

### Security, Privacy & UI
- [ ] Auth, ownership checks, Zod validation, and rate limits intact on touched routes
- [ ] PostHog events contain zero PII and only 5xx errors call `captureServerException`
- [ ] Checked UI on desktop and mobile widths (attach screenshots if visual changes)
