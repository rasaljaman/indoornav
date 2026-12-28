# Supabase RLS & Draft Exposure Review — Migration & Test Plan

> **Scope:** Read-only audit of `supabase/migrations/*.sql`. No remote schema, policy, or credential changes were applied.

## Findings in Existing Migrations

1. **Unscoped `compound_manage` & `feature_manage` (`20261125201149_compound_maps.sql`, lines 35–40)**
   - Current policies allow `for all to authenticated using (true) with check (true)`, which permits any authenticated user (including an org admin of Org A) to mutate `compounds` and `compound_features` belonging to Org B.
   - **Planned fix:** Restrict `compound_manage` to `org_id` matching the authenticated admin's `admins.org_id` (or `super_admin`), and restrict `feature_manage` via `EXISTS (SELECT 1 FROM compounds c JOIN admins a ON a.org_id = c.org_id WHERE c.id = compound_features.compound_id AND a.user_id = auth.uid())`.

2. **Public read of unpublished/draft maps (`001_initial_schema.sql`, lines 164–320 & `002_walls_and_doors.sql`)**
   - `orgs_public_read`, `buildings_public_read`, `floors_public_read`, `rooms_public_read`, `nodes_public_read`, `edges_public_read`, `walls_public_read`, `doors_public_read`, `qr_public_read`, `compound_read`, `feature_read` all use `USING (true)`. Any half-built or unscaled floor/building is immediately visible to anonymous visitors.
   - **Planned fix:** Add `is_published boolean NOT NULL DEFAULT true` (backfilling existing live venues to `true`, new drafts to `false`) on `buildings` / `floors` / `compounds`, and update `*_public_read` policies to require `is_published = true` for `anon`, while `org_admin` and `super_admin` retain full read/write access to their own `org_id`.

3. **Client-side defensive safeguards (already active in `src/lib/offlineCache.js`)**
   - `CACHE_SCHEMA_VERSION = 2` and strict `orgSlug` matching prevent stale or cross-tenant IndexedDB bundles from hydrating another venue.

## Rollout & Verification Plan (Manual Staging Only)

1. Apply migration in a **staging** Supabase branch/project first (never directly on production without backup).
2. Run SQL policy tests with two disposable test users (`org_admin_a`, `org_admin_b`) and `anon`:
   - `org_admin_a` **can** insert/update/delete `compounds` and `compound_features` for `org_a`, and **receives 0 rows / RLS error** when targeting `org_b`.
   - `anon` **cannot** select rows where `is_published = false`, and **can** select rows where `is_published = true`.
3. Verify `OrgVisitorPage` and `MapEditor` against staging before promoting to production.
