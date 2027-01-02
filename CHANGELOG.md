# Changelog

All notable changes to os-sizer are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

---

## [2.4.0] — 2027-01-02

New errors and larger control planes can appear on existing sessions and links.

### Fixed

- Compact, SNO, two-node arbiter and fencing topologies now raise an error when the pod workload exceeds the minimum nodes they are sized with (previously ignored).
- A VM larger than one worker node (RAM plus KubeVirt overhead) is now an error, in virtualization mode and with the virt add-on.
- Control plane (and infra) sizing counts the add-on worker pools: virtualization, GPU, ODF and RHACM.
- PPTX and CSV exports carry the same warnings as the results screen.

### Security

- Full npm refresh: `dompurify` 3.4.16, `brace-expansion` 5.0.12 and others (7 of 8 OSV findings). `braces` 3.0.3 (GHSA-vfj7-8cjw-p6xm) has no fix and is waived as dev-only until 2026-12-31 in `osv-scanner.toml`.

### Fixed

- The `addOnField` setter in `Step2WorkloadForm.vue` accepted only `boolean | number`, but the GPU mode, GPU model and MIG profile selects assign strings. vue-tsc 3.3.13 reported it.

---

## [2.3.3] — 2026-09-13

### Security
- Replaced `pptxgenjs` with `pptxgenjs-plus`, dropping the two HIGH advisories against the
  transitive `image-size@1.2.1` (**GHSA-5p2g-fcmc-qvqq**, **GHSA-w3rx-r6r6-pgpr**), which had no
  fixed version upstream. `image-size` leaves the dependency tree entirely.
- Bumped `postcss-selector-parser` to 7.1.5, resolving **GHSA-w9m9-85wc-3x92** (LOW).

### Changed
- Resynced `biome.json`'s `$schema` with the installed Biome CLI version (config only; no source
  reformat).

---

## [2.3.0] — 2026-06-03

### Added — Virtualization (OVE) headroom & storage visibility
- Configurable **target utilization** (default 80%, RAM + CPU) so virt-worker sizing leaves operational headroom instead of packing to ~95% RAM. Exposed as a slider on the Architecture step (50–95%), persisted in the URL/session schema, and applied in `sizeVirtWorkers` while utilization metrics stay measured against true capacity.
- Dedicated **VM Storage** line (usable + raw) in BOM, CSV, PDF, and PPTX exports — the VM disk requirement is no longer hidden behind the per-node OS disk. ODF shows usable + raw (replica-3 @ 85%); external-RWX shows usable (provider-managed array).

See ADR-0009.

---

## [2.2.0] — 2026-06-03

### Added — Virtualization (OVE) sizing mode

A first-class **Virtualization (OpenShift Virtualization Engine)** sizing path alongside the existing
container flow. Grounded in current Red Hat best practice (see ADR-0007, ADR-0008).

- **Mode selector** on Step 1 — Container platform vs Virtualization (OVE).
- **VM-centric engine** (`src/engine/virtualization/`): VM size classes → aggregate demand →
  per-node VM capacity (CPU overcommit per thread, system-reserved + KubeVirt infra reservations,
  per-VM memory overhead) → worker count with limiting-resource + achieved metrics → full
  `ClusterSizing` assembly (control plane + virt workers + ODF).
- **Wizard**: VM size-classes table, bare-metal node shape, CPU overcommit (1/4/10) and N+1/N+2
  redundancy selectors, ODF/external-RWX storage choice; results page shows a virtualization
  metrics card (achieved overcommit, VMs/node, limiting resource, CPU/RAM utilization).
- **Exports**: retired Red Hat red in favour of an **Executive Navy** palette (PPTX + PDF), shared
  with the vatlas tool; virt decks add a VM-class breakdown slide + metrics strip; CSV adds a
  VM-class section.
- **Validation**: empty-VMs, overcommit-out-of-range, and "ODF not included in OVE" warnings.
- **Backward compatible**: `mode`/`virt` are optional; existing sessions and shared URLs load
  unchanged (default `mode: container`).

---

## [2.1.2] — 2026-06-03

### Security — Dependency patches (`npm audit fix`, lockfile-only)

- **vite** 8.0.3 → 8.0.16 (high): path traversal in optimized-deps `.map`, `server.fs.deny`
  bypass, and dev-server WebSocket arbitrary file read.
- **dompurify** → 3.4.7 (moderate, via jspdf): FORBID_TAGS/SAFE_FOR_TEMPLATES bypasses and
  prototype-pollution XSS.
- **postcss** → 8.5.15 (moderate): XSS via unescaped `</style>` in stringify output.
- **brace-expansion** → 5.0.6 (moderate): ReDoS via large numeric range.

All within existing semver ranges (no `package.json` changes); `npm audit` now reports 0
vulnerabilities.

---

## [2.1.1] — 2026-06-03

### Changed — Stack rules aligned with vatlas

- **PPTX fonts**: presentation now uses **Arial** for all prose (titles, KPI labels,
  table labels, chart titles/axes/legend) and **Consolas** for numeric/metric values
  (KPI numbers, table data cells, chart value-axis & data-labels), matching the vatlas
  deck idiom. PPTX styling tokens centralized in `src/composables/pptx/theme.ts`.
- **Formatter**: adopted **Biome** as the formatter for `.ts`/`.json`/`.css`
  (Prettier retained for `.vue` templates, which Biome cannot format). Added
  `format`/`format:check` scripts and a CI format-check gate.
- **Lint**: added `no-console` (allow `warn`/`error`) and `no-non-null-assertion`
  (warn) rules.
- **TypeScript**: bumped target to **ES2022** and enabled
  **`noUncheckedIndexedAccess`**; hardened indexed-access call sites across export
  composables, stores, and engine with explicit guards/invariants.

---

## [2.1.0] — 2026-04-06

### Added — Multi-Cluster, Session Portability & Export Redesign

#### Multi-Cluster Sizing (Phase 18)
- Cluster tab bar with add/remove/rename for up to 5 independent clusters
- Cluster role tagging: hub, spoke, or standalone — displayed on tab and in exports
- Side-by-side comparison table (rows = metrics, columns = clusters, max 5)
- `addCluster()` copies active cluster config for consistent defaults

#### Session Portability (Phase 15)
- Download current sizing session as `.json` file from export toolbar
- Load previously saved `.json` session with Zod schema validation and user-friendly error messages

#### Aggregate Exports (Phase 19)
- PPTX: per-cluster slides + aggregate summary slide with totals
- PDF: per-cluster sections with headers + aggregate total row
- CSV: per-cluster grouping rows with repeated headers + aggregate totals

#### PPTX Export Redesign (Phase 16)
- Consolidated single-slide PPTX with title, KPI summary, chart, and BoM table
- Vertical bar chart of node counts grouped by node pool type (native pptxgenjs BAR)
- Stacked bar chart showing vCPU distribution when ≥3 node pool types

#### PDF Export Redesign (Phase 17)
- Bar chart of node counts displayed above BoM table
- KPI summary callout box (total vCPU, RAM, Storage) between chart and BoM
- Unicode-capable embedded font for FR/DE/IT locale rendering
- Validation warnings rendered inline with severity-appropriate color and icon

#### Validation Fix (Phase 14)
- Live migration warning triggers on virt enabled + no RWX storage (not just ODF absence)
- Warning code updated from `VIRT_RWX_REQUIRES_ODF` to `VIRT_RWX_STORAGE_REQUIRED` across all 4 locales

#### Foundation Infrastructure (Phase 13)
- Chart.js integration with `useChartData` composable for offscreen canvas rendering
- Shared chart helpers for BoM visualization

### Changed
- `ClusterConfig` extended with `id`, `name`, `role` fields for multi-cluster support
- `inputStore` manages `clusters[]` array and `activeClusterIndex` via Pinia
- `calculationStore` computes `clusterResults[]` and `aggregateTotals` reactively
- ClusterTabBar moved from Results page to App layout (accessible from all wizard steps)
- Test suite expanded from 256 to 349 tests

### Fixed
- `addCluster()` now copies active cluster config instead of creating blank defaults
- Duplicate `role` field removed from `ClusterConfig` type (merge artifact)
- Warning code/i18n keys/test fixtures updated consistently across EN/FR/DE/IT

---

## [2.0.0] — 2026-04-04

### Added — OpenShift Virtualization + AI Sizing

#### Virtualization (OpenShift Virtualization / KubeVirt)
- `calcVirt()` engine function applies KubeVirt per-worker overhead: +2 vCPU/node plus per-VM formula (218 MiB base + 8 MiB × vCPUs + 0.2% guest RAM)
- Wizard Step2: OpenShift Virtualization toggle with VM count, VMs per worker, average VM vCPU/RAM inputs
- Wizard Step3: Virt sub-inputs shown when `virtEnabled` and topology is standard-ha or compact-3node
- Recommendation engine boosts standard-ha score by +25 when VM workloads are present
- SNO-with-Virt profile: enforces 14 vCPU / 32 GB RAM / 170 GB storage (120 GB root + 50 GB second disk)
- `ValidationWarning` emitted when virt is active without ODF enabled (RWX storage required for live migration)
- `virtWorkerNodes` row in BoM table and all exports (CSV, PPTX, PDF)

#### GPU Node Pool
- `calcGpuNodes()` engine function: user-specified dedicated GPU node pool, enforces hardware minimums (16 vCPU / 64 GB RAM / 200 GB storage)
- Wizard Step2: GPU pool toggle with node count, GPU mode (container / passthrough / vGPU), GPU model (A100-40GB / A100-80GB / H100-80GB), MIG profile cascade select
- MIG profile lookup table for A100-40GB (1g.5gb→7, 2g.10gb→3, 3g.20gb→2, 7g.40gb→1 instances), A100-80GB, H100-80GB
- Static vGPU density reference table per GPU model (clearly marked as estimated, driver-version dependent)
- `ValidationWarning` emitted when GPU passthrough mode is active (live migration permanently blocked)
- `ValidationWarning` emitted when MIG profile combined with KubeVirt VMs (unsupported by GPU Operator)
- `gpuNodes` row in BoM table and all exports (CSV, PPTX, PDF)

#### Red Hat OpenShift AI (RHOAI)
- `calcRHOAI()` engine function: enforces 8 vCPU / 32 GB RAM per-worker floor; adds +4 vCPU / +16 GB RAM infra overhead
- Wizard Step2: RHOAI add-on toggle
- BoM shows RHOAI overhead row with KServe, Data Science Pipelines, Model Registry component breakdown

#### i18n
- 31 new i18n keys across all four locales (EN, FR, DE, IT)
- 5 pre-existing missing warning/recommendation keys backfilled in all locales

### Changed
- `ClusterSizing` type extended with `virtWorkerNodes`, `gpuNodes`, `virtStorageGB`, `rhoaiOverhead` fields
- `AddOnConfig` extended with 13 new fields (virt × 6, GPU × 6, rhoaiEnabled × 1)
- `sumTotals()` now aggregates `virtWorkerNodes` and `gpuNodes` alongside existing pools

### Fixed
- All export composables (CSV, PPTX, PDF) now include virtWorkerNodes and gpuNodes rows

---

## [1.0.0] — 2026-04-01

### Added — Full OpenShift Sizer

#### Sizing Engine
- Multi-topology calculator: standard-ha, compact-3node, SNO, HCP, stretched-metro, single-site-ha
- Add-on engines: `calcODF()`, `calcRHACM()` post-dispatch pattern
- Recommendation engine with topology scoring and justification keys
- ValidationWarning system for incompatible topology/add-on combinations
- URL state serialization (LZ-compressed, shareable links)

#### Wizard UI
- 3-step wizard: Environment → Workload → Architecture
- WizardStepper with step state management
- NumberSliderInput, RecommendationCard, WarningBanner shared components
- Full dark mode support (Tailwind v4 class-based)

#### Results & Exports
- BoM table with per-pool NodeSpec rows (worker, infra, ODF, RHACM, control plane)
- TotalsSummaryCard and ArchOverviewCard
- CSV export (downloadable)
- PPTX export (slide deck via pptxgenjs)
- PDF export (via jsPDF + autotable)
- Shareable URL via clipboard

#### i18n
- Full EN, FR, DE, IT locale support
- vue-i18n v11 with compile-time optimization

#### Tech
- Vue 3.5 + TypeScript + Vite 8 + Tailwind v4 + Pinia + vue-i18n
- 186 Vitest unit tests at release
