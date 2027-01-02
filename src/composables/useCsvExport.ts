// CSV export composable — plain TypeScript, no external libraries
import { useInputStore } from '@/stores/inputStore'
import { i18n } from '@/i18n'
import type { ValidationWarning } from '@/engine/types'
import { useCalculationStore } from '@/stores/calculationStore'
import type { ClusterSizing, NodeSpec, VmClass } from '@/engine/types'
import { downloadBlob } from './utils/download'

export function buildVmClassCsv(vmClasses: VmClass[]): string {
  const header = 'VM Class,Count,Total vCPU,Total RAM (GB),Total Disk (GB)'
  const rows = vmClasses.map(
    (c) => `${c.name},${c.count},${c.count * c.vcpu},${c.count * c.ramGB},${c.count * c.diskGB}`,
  )
  return [header, ...rows].join('\n')
}

type VirtStoragePlan = NonNullable<ClusterSizing['virtStorage']>

export function buildVirtStorageRows(plan: VirtStoragePlan | null | undefined): string[] {
  if (!plan) return []
  if (plan.backend === 'odf') {
    return [
      `VM Storage (usable),—,—,—,${Math.round(plan.usableGB)}`,
      `VM Storage (raw, replica-3 @ 85%),—,—,—,${Math.round(plan.rawGB)}`,
    ]
  }
  return [`VM Storage (usable, provider-managed array),—,—,—,${Math.round(plan.usableGB)}`]
}

type NodeEntry = { label: string; spec: NodeSpec }

function getNodeEntries(sizing: ClusterSizing): NodeEntry[] {
  return [
    { label: 'Control Plane', spec: sizing.masterNodes },
    ...(sizing.workerNodes ? [{ label: 'Workers', spec: sizing.workerNodes }] : []),
    ...(sizing.infraNodes ? [{ label: 'Infra Nodes', spec: sizing.infraNodes }] : []),
    ...(sizing.odfNodes ? [{ label: 'ODF Storage', spec: sizing.odfNodes }] : []),
    ...(sizing.rhacmWorkers ? [{ label: 'RHACM Hub', spec: sizing.rhacmWorkers }] : []),
    ...(sizing.virtWorkerNodes ? [{ label: 'Virt Workers', spec: sizing.virtWorkerNodes }] : []),
    ...(sizing.gpuNodes ? [{ label: 'GPU Nodes', spec: sizing.gpuNodes }] : []),
  ]
}

export function buildCsvContent(sizing: ClusterSizing): string {
  const header = 'Node Type,Count,vCPU,RAM (GB),Storage (GB)'
  const rows = getNodeEntries(sizing).map(
    (e) => `${e.label},${e.spec.count},${e.spec.vcpu},${e.spec.ramGB},${e.spec.storageGB}`,
  )
  const rhoaiRow = sizing.rhoaiOverhead
    ? [
        `RHOAI Overhead (KServe / DS Pipelines / Model Registry),—,+${sizing.rhoaiOverhead.vcpu},+${sizing.rhoaiOverhead.ramGB},—`,
      ]
    : []
  return [header, ...rows, ...rhoaiRow, ...buildVirtStorageRows(sizing.virtStorage)].join('\n')
}

export function buildMultiClusterCsvContent(
  clusters: { name: string }[],
  clusterSizings: ClusterSizing[],
  aggregateTotals: { vcpu: number; ramGB: number; storageGB: number },
): string {
  const header = 'Node Type,Count,vCPU,RAM (GB),Storage (GB)'
  const sections: string[] = []

  for (let i = 0; i < clusters.length; i++) {
    const cluster = clusters[i]
    const sizing = clusterSizings[i]
    if (!cluster || !sizing) continue
    const clusterName = cluster.name

    // Cluster name grouping row (D-09): name in col A, rest empty
    // Escape cluster names containing commas (Pitfall 4 from RESEARCH.md)
    const safeName = clusterName.includes(',') ? `"${clusterName}"` : clusterName
    sections.push(`${safeName},,,,`)

    // Header row repeated per cluster (D-11 + Claude discretion: repeat for Excel readability)
    sections.push(header)

    // Data rows (reuse getNodeEntries pattern)
    const entries = getNodeEntries(sizing)
    for (const e of entries) {
      sections.push(`${e.label},${e.spec.count},${e.spec.vcpu},${e.spec.ramGB},${e.spec.storageGB}`)
    }

    // RHOAI overhead row if present
    if (sizing.rhoaiOverhead) {
      sections.push(
        `RHOAI Overhead (KServe / DS Pipelines / Model Registry),—,+${sizing.rhoaiOverhead.vcpu},+${sizing.rhoaiOverhead.ramGB},—`,
      )
    }

    // VM Storage line(s) for virtualization-mode clusters
    for (const row of buildVirtStorageRows(sizing.virtStorage)) {
      sections.push(row)
    }

    // Blank row separator between clusters (D-11)
    sections.push('')
  }

  // Remove last blank separator before aggregate (D-11: "except before aggregate")
  if (sections.length > 0 && sections[sections.length - 1] === '') {
    sections.pop()
  }

  // Aggregate totals row (D-10)
  sections.push(
    `AGGREGATE TOTAL,,${aggregateTotals.vcpu},${aggregateTotals.ramGB},${aggregateTotals.storageGB}`,
  )

  return sections.join('\n')
}

/** Same warnings as the results screen. */
export function buildWarningsCsv(warnings: { severity: string; text: string }[]): string {
  return [
    'Severity,Message',
    ...warnings.map((w) => `${w.severity},"${w.text.replace(/"/g, '""')}"`),
  ].join('\n')
}

function warningsSection(results: { validationErrors: ValidationWarning[] }[], names: string[]) {
  const rows = results.flatMap((r, i) =>
    r.validationErrors.map((w) => ({
      severity: w.severity,
      text: (names.length > 1 ? `${names[i]}: ` : '') + i18n.global.t(w.messageKey),
    })),
  )
  return rows.length ? `\n\n${buildWarningsCsv(rows)}` : ''
}

export function generateCsvReport(): void {
  const input = useInputStore()
  const calc = useCalculationStore()

  if (input.clusters.length >= 2) {
    // Multi-cluster path
    const clusterSizings = calc.clusterResults.map((r) => r.sizing)
    const csv =
      buildMultiClusterCsvContent(input.clusters, clusterSizings, calc.aggregateTotals) +
      warningsSection(
        calc.clusterResults,
        input.clusters.map((c) => c.name),
      )
    const filename = `os-sizer-all-clusters-${new Date().toISOString().split('T')[0]}.csv`
    downloadBlob(csv, filename, 'text/csv; charset=utf-8')
  } else {
    // Single-cluster path (existing behavior unchanged)
    const clusterIdx = input.activeClusterIndex
    const cluster = input.clusters[clusterIdx] ?? input.clusters[0]
    const result = calc.clusterResults[clusterIdx] ?? calc.clusterResults[0]
    if (!cluster || !result) return
    const csv =
      cluster.mode === 'virtualization' && cluster.virt
        ? `${buildVmClassCsv(cluster.virt.vmClasses)}\n\n${buildCsvContent(result.sizing)}`
        : buildCsvContent(result.sizing)
    const filename = `os-sizer-${cluster.name.replace(/\s+/g, '-').toLowerCase()}-${new Date().toISOString().split('T')[0]}.csv`
    downloadBlob(
      csv + warningsSection([result], [cluster.name]),
      filename,
      'text/csv; charset=utf-8',
    )
  }
}
