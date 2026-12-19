# Qurated Frontend

Frontend application for **Qurated Data**, built with **React 19**, **TypeScript**, **Vite**, and **Tailwind CSS**, following the **G1** design system and connected directly to the live Qurated **B1** (Ingestion) and **B2** (Product Data Models) backend APIs.

---

## Tech Stack & Commands

- **Framework:** React 19 + TypeScript + Vite 8
- **Styling:** Tailwind CSS v4 (G1 tokens)
- **Icons:** `lucide-react`
- **Linting:** `oxlint`

```bash
npm install
npm run dev        # Start local Vite dev server (with BFF-style API proxy)
npm run lint       # Run oxlint
npm run typecheck  # Run TypeScript compiler check (tsc --noEmit)
npm run build      # Production build (vite build)
```

---

## What Has Been Implemented

### Security & Proxy Architecture
- Removed `VITE_API_KEY` and `VITE_MERCHANT_ID` from the client bundle so credentials and tenant identifiers are not exposed in browser JavaScript.
- API requests route through the server-side proxy configuration using unprefixed environment variables (`.env`) to inject `x-api-key` and `x-merchant-id` headers in a BFF-style pattern.
- Enforces **HTTPS** and **SFTP** only for supplier source connections (`secure: true` for SFTP, `https://` required for API endpoints).

### Milestone F2 — Ingestion Sources & Run History (B1)
- **F2.1 — Source Library (`src/pages/SourceLibraryPage.tsx`, `src/hooks/useIngestionSources.ts`):**
  - Live `GET /api/sources` integration with **Active** and **Archived** tabs, search filtering, loading skeletons, empty state CTA, and non-blocking API error banner with retry.
  - Displays connection type badges, compact target paths, last resolved filename, schedule frequency, relative/exact timestamps, and G1 status badges (`Never run`, `Fetching...` with `>15s` slow warning, `Success`, `Warning`, `Failed`).
- **F2.2 & F2.3 — Source Setup & Configuration (`src/components/SourceFormModal.tsx`):**
  - Protocol selector supporting **SFTP** and **HTTPS API** endpoints, dynamic fields, wildcard file pattern (`*`) support with helper text, CSV delimiter options, schedule selector, and **Test Connection**.
  - Inline client-side validation for required fields, URL/hostname format, port bounds (`1–65535`), and path traversal (`..`).
- **F2.4 — Edit, Archive & Restore:**
  - Pre-populates non-sensitive settings on edit; keeps password/token blank with masked placeholder so untouched credentials are preserved on `PATCH`/`PUT`.
  - Archive confirmation modal and Restore action from the Archived tab.
- **F2.5 — Manual Fetch & Polling (`src/services/api.ts`):**
  - Single-flight **Sync Now** / **Retry Sync** button, `409 Conflict` attachment to active runs, bounded polling with deadline/timeout handling, and completion toasts.
- **F2.6 — Actionable Diagnostics (`formatFetchError`):**
  - Translates fetch failures/warnings into plain-English titles and suggested fixes with a collapsible technical details view and quick-fix settings shortcut.
- **F2.7 — Run History (`src/pages/RunHistoryPage.tsx`):**
  - Chronological fetch run history (`GET /api/sources/:id/runs`), trigger type, resolved filename, duration, status badge, rows processed, and inline error inspection.

### Milestone F3 — Product Data Models & Schema Versioning (B2)
- **F3.1 — Models List (`src/pages/ProductModelsPage.tsx`, `src/hooks/useProductModels.ts`):**
  - Fetches live models from `GET /api/models` (including shared global templates), displaying name, current version (`vX`), status (`Active` / `Archived`), attribute count, and last updated timestamp, with **Show Archived** toggle, search, loading, error/retry, and empty state.
- **F3.2 — Create & Edit Model (`src/components/ProductModelFormModal.tsx`, `src/components/ProductModelDetailView.tsx`):**
  - Create modal (`POST /api/models`) with inline validation (3–100 char name, optional 500 char description) and `409` duplicate-name handling.
  - Inline header editor on the detail view updating name/description without mutating attribute definitions.
- **F3.3 — Archive Model (`src/components/ArchiveModelModal.tsx`):**
  - Archive action from both the list row and detail header, confirmation modal explaining read-only status, linked sources/products warning count, and `DELETE /api/models/:id`.
- **F3.4 — Attribute Schema View (`src/components/ProductModelDetailView.tsx`):**
  - Fetches live attributes via `GET /api/models/:id/attributes` (with archived fallback), rendering Attribute Name/key, mapped Data Type badges (`Text`, `Number`, `True/False`, `Choice`), Required/Optional badges, compact validation rule summaries, and empty state.
- **F3.5 — Draft Attribute Management (`src/components/AttributeEditorDrawer.tsx`):**
  - Shared side drawer for adding and editing attributes (Name with case-insensitive uniqueness check, Data Type, optional Description, Required toggle defaulting to Optional).
  - Removal confirmation prompt noting that removal takes effect in the next model version.
  - Local unsaved draft state visually highlighting **Added**, **Modified**, and **Pending removal** rows with a **Restore** option.
- **F3.6 — Type-Specific Validation Rules:**
  - **Text:** Optional `Min length`, `Max length` (`>= Min length`), and `Pattern / Regex` (syntax-validated).
  - **Number:** `Number format` (`Whole number` / `Decimal`), optional `Min value`, and `Max value` (`>= Min value`).
  - **True/False:** Hides incompatible fields and allows optional `Default value` (`None`, `True`, `False`).
- **F3.7 — Choice Allowed Values Editor:**
  - Add (input + `Enter`), inline edit, reorder (up/down), and remove options for `Choice` (`list_of_values`) attributes.
  - Enforces at least one non-empty option, prevents case-insensitive duplicates with inline warnings, and provides a `Single select` / `Multi-select` toggle.
- **F3.8 — Immutable Versioning & Version History:**
  - **Save as New Version** (`PUT /api/models/:id` with `attributes`) and **Discard Changes** controls when draft edits exist, preserving draft state on API errors and showing confirmation toasts.
  - Navigation guard modal + `beforeunload` prompt when leaving with unsaved changes.
  - Version selector (`GET /api/models/:id/versions` and `GET /api/models/:id?version=`) displaying older snapshots in read-only mode with `"Viewing v[X] (read-only). Latest version is v[Y]."` banner.
- **F3.9 — Downstream Usage Panel (`getProductModelUsage`):**
  - **Usage** tab on model detail showing filterable **Sources** and **Products** lists, bound Model Versions, total counts, and empty state.

### Accessibility (WCAG 2.1 AA)
- Keyboard-focusable model selection buttons inside table rows with `focus-visible` focus rings.
- Full ARIA `role="tablist"` / `role="tab"` / `role="tabpanel"` semantics on model detail tabs.
- `aria-describedby` error associations on form inputs, `role="group"` labels on option button groups, `aria-label`s on row actions/search inputs, and `aria-hidden="true"` on decorative icons.

---

## Backend Mismatches & Missing Backend Capabilities

Based on `backend_docs/API_CONTRACT.md`, the following gaps currently exist between the frontend requirements and the live B1/B2 backend:

### Authentication & Multi-Tenancy
- **Client-supplied tenant header (`x-merchant-id`):** Currently required by the backend on `/api/*`. In production, the backend should authenticate users (e.g., JWT/session) and derive `merchant_id` server-side instead of trusting a request header.

### B1 (Ingestion Sources) Gaps
1. **Wildcard File Patterns & Resolved Filename:**
   - The frontend supports `*` wildcard patterns in SFTP paths (e.g., `/exports/catalog_*.csv`), but B1 must resolve wildcard patterns to the newest matching file and return `last_resolved_file` / `resolved_filename` on source/run responses.
2. **Direct CSV File Drop / File Swap:**
   - Uploading/dropping a CSV directly in the Source Library or swapping a file version requires a dedicated backend upload/replace endpoint.
3. **Structured Run Diagnostics:**
   - `API_CONTRACT.md` currently returns raw `last_run_error` / `error_message` strings rather than structured `{ user_title, suggested_fix, technical_detail }` fields. The frontend currently maps common errors client-side via `formatFetchError`.
4. **Stored Credential Indicators:**
   - `GET /api/sources` redacts sensitive keys as `"********"`; explicit boolean flags like `has_password` / `has_credentials` would make edit-form state cleaner.

### B2 (Product Data Models) Gaps
1. **Extended Attribute Metadata & Validation Rules:**
   - `API_CONTRACT.md` currently documents `name`, `key`, `data_type` (`string | integer | boolean | list_of_values`), `is_required`, `unit_type`, `allowed_values`, and `list_of_values`.
   - The following fields serialized by F3.5–F3.7 are **not yet documented in B2**:
     - `description` on attributes
     - `validation_rules`: `min_length`, `max_length`, `pattern`, `number_format` (`decimal` vs `integer`), `min_value`, `max_value`, `default_value` (boolean), and `allow_multiple` (multi-select Choice).
   - B2 needs to persist and enforce these fields in `product_model_attributes`, `product_model_versions` snapshots, and extraction validation.
2. **Dedicated Model Usage Endpoint (`GET /api/models/:id/usage`):**
   - B2 does not yet expose `GET /api/models/:id/usage`. Currently, the frontend attempts `GET /api/models/:id/usage` and on `404` falls back to aggregating `GET /api/sources` (`default_model_id`) and `GET /api/products?limit=100` (`model_version_id`).
   - Adding `GET /api/models/:id/usage` (and returning `linked_sources_count` / `linked_products_count` on `GET /api/models`) is needed for accurate totals beyond 100 products and complete archive impact warnings.
3. **Archived Model Lookup:**
   - `GET /api/models/:id` and `GET /api/models/:id/attributes` currently return `404` for archived models. The frontend currently relies on the `attributes` array returned by `GET /api/models?status=ARCHIVED` to view archived models in read-only mode.

---

## Remaining Dummy Data & Disconnected Views (Pending F4 / F5)

All **F2** (`SourceLibraryPage.tsx`, `RunHistoryPage.tsx`) and **F3** (`ProductModelsPage.tsx`) screens are 100% connected to live B1/B2 APIs with zero dummy data. The following files still use `DUMMY_SNAPSHOT` / local defaults because **F4** and **F5** have not been implemented yet:

- **`src/services/api.ts` (`DUMMY_SNAPSHOT`, `fetchWorkspaceSnapshot`):** Hardcoded dummy `products`, `sources`, `runs`, and `preferences` still exist for legacy F4/F5 placeholder screens.
- **`src/context/WorkspaceContext.tsx`:** Still initializes `products`, `sources`, `runs`, and `preferences` from `DUMMY_SNAPSHOT`.
- **`src/pages/QueuePage.tsx`:** Reads `products` from `WorkspaceContext` instead of `GET /api/products`.
- **`src/pages/ProductReviewPage.tsx`:** Reads `products` from `WorkspaceContext` instead of `GET /api/products/:id`, `PUT /api/products/:id/attributes`, and `GET /api/extraction/products/:id/gaps`.
- **`src/pages/EvidenceDossierPage.tsx`:** Reads `products` from `WorkspaceContext` instead of `GET /api/products/:id` and `GET /api/lineage/:documentId`.
- **`src/pages/UserSettingsPage.tsx`:** Reads/saves `preferences` via `WorkspaceContext` + `localStorage` (no user-preferences backend endpoint exists in `backend_docs/API_CONTRACT.md`).

---

## Next Steps: Follow User Stories in F4 and F5

To continue building cleanly and predictably, **follow the User Stories defined in F4 and F5**:
1. **Implement one user story per stacked PR** to keep reviews focused and diff sizes small.
2. **Verify against `backend_docs/API_CONTRACT.md` before coding** each F4/F5 story, surfacing any new backend contract gaps early (such as `TAXONOMY_MISMATCH` gap details or product extraction/review fields).
3. **Maintain zero mock data** in production views—wire directly to the live B1/B2/extraction APIs with loading, empty, and retryable error states.
4. **Preserve G1 design tokens and WCAG 2.1 AA standards** (keyboard navigation, ARIA roles/labels, `aria-describedby` error links, and `focus-visible` states) on all new F4 and F5 screens.
5. **Run verification before every PR:**
   ```bash
   npm run lint
   npm run typecheck
   npm run build
   ```
