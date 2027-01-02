// Input validation for ClusterConfig — zero Vue imports (ENG-09)
// Returns ValidationWarning[] — never throws.
import type { ClusterConfig, ValidationWarning } from './types'
import {
  WORKER_MIN,
  KUBEVIRT_INFRA_RAM_PER_NODE_GB,
  MAX_PODS_PER_NODE,
  TARGET_UTILIZATION,
} from './constants'
import { calcCluster } from './calculators'
import { allocatableRamGB } from './formulas'
import { perVmMemoryOverheadMiB } from './shared/reservations'
import { createDefaultVirtConfig } from './defaults'

/**
 * Validate ClusterConfig inputs and return warnings/errors.
 * All messageKey values are i18n keys (no English strings).
 */
export function validateInputs(config: ClusterConfig): ValidationWarning[] {
  const warnings: ValidationWarning[] = []

  if (config.workload.totalPods < 0) {
    warnings.push({
      code: 'NEGATIVE_PODS',
      severity: 'error',
      messageKey: 'validation.negativePods',
    })
  }

  if (config.workload.nodeRamGB < WORKER_MIN.ramGB) {
    warnings.push({
      code: 'WORKER_RAM_BELOW_MIN',
      severity: 'warning',
      messageKey: 'validation.workerRamBelowMin',
    })
  }

  if (config.workload.nodeVcpu < WORKER_MIN.vcpu) {
    warnings.push({
      code: 'WORKER_CPU_BELOW_MIN',
      severity: 'warning',
      messageKey: 'validation.workerCpuBelowMin',
    })
  }

  if (
    config.workload.totalPods === 0 &&
    (config.workload.podCpuMillicores > 0 || config.workload.podMemMiB > 0)
  ) {
    warnings.push({
      code: 'ZERO_PODS_WITH_RESOURCES',
      severity: 'warning',
      messageKey: 'validation.zeroPodsWithResources',
    })
  }

  if (
    config.addOns.odfEnabled &&
    ['sno', 'microshift', 'managed-cloud'].includes(config.topology)
  ) {
    warnings.push({
      code: 'ODF_INCOMPATIBLE_TOPOLOGY',
      severity: 'error',
      messageKey: 'validation.odfIncompatibleTopology',
    })
  }

  if (config.addOns.rhacmEnabled && config.addOns.rhacmManagedClusters <= 0) {
    warnings.push({
      code: 'RHACM_NO_CLUSTERS',
      severity: 'warning',
      messageKey: 'validation.rhacmNoClusters',
    })
  }

  // WARN-04: RWX storage required for live migration
  // Warn when virt is enabled but neither ODF nor any other RWX storage class is available.
  // For SNO topology, suppress this warning and emit SNO_VIRT_NO_LIVE_MIGRATION instead
  // (SNO + ODF is incompatible per existing ODF_INCOMPATIBLE_TOPOLOGY check).
  if (
    config.addOns.virtEnabled &&
    !config.addOns.odfEnabled &&
    !config.addOns.rwxStorageAvailable &&
    config.topology !== 'sno'
  ) {
    warnings.push({
      code: 'VIRT_RWX_STORAGE_REQUIRED',
      severity: 'warning',
      messageKey: 'warnings.virt.rwxStorageRequired',
    })
  }
  // SNO_VIRT_NO_LIVE_MIGRATION fires on virtEnabled+sno regardless of snoVirtMode.
  // Live migration is architecturally impossible on single-node — this is a topology constraint,
  // not a hardware profile constraint.
  if (config.addOns.virtEnabled && config.topology === 'sno') {
    warnings.push({
      code: 'SNO_VIRT_NO_LIVE_MIGRATION',
      severity: 'warning',
      messageKey: 'warnings.sno.virtNoLiveMigration',
    })
  }

  // WARN-01: GPU passthrough permanently blocks live migration on affected nodes.
  // vfio-pci binds the PCI device exclusively to a VM — VMs with PCIDevice passthrough cannot be live-migrated.
  // Source: KubeVirt host devices guide + Harvester live migration docs
  if (config.addOns.gpuEnabled && config.addOns.gpuMode === 'passthrough') {
    warnings.push({
      code: 'GPU_PASSTHROUGH_BLOCKS_LIVE_MIGRATION',
      severity: 'warning',
      messageKey: 'warnings.gpu.passthroughBlocksLiveMigration',
    })
  }

  // WARN-03: MIG-backed vGPU combined with KubeVirt VMs is unsupported by the standard GPU Operator.
  // Source: NVIDIA GPU Operator + OpenShift Virtualization docs (24.9.2): "MIG-backed vGPUs are not supported"
  // Red Hat Customer Portal article 7115541 describes a workaround using a custom DaemonSet.
  if (config.addOns.gpuEnabled && config.addOns.migProfile !== '' && config.addOns.virtEnabled) {
    warnings.push({
      code: 'MIG_PROFILE_WITH_KUBEVIRT_UNSUPPORTED',
      severity: 'warning',
      messageKey: 'warnings.gpu.migProfileWithKubevirtUnsupported',
    })
  }

  // Virtualization-mode checks (Phase 2)
  if (config.mode === 'virtualization' && config.virt) {
    const v = config.virt
    if (v.vmClasses.length === 0 || v.vmClasses.every((c) => c.count === 0)) {
      warnings.push({
        code: 'VIRT_NO_VMS',
        severity: 'warning',
        messageKey: 'validation.virtNoVms',
      })
    }
    if (v.cpuOvercommitRatio < 1 || v.cpuOvercommitRatio > 10) {
      warnings.push({
        code: 'VIRT_OVERCOMMIT_OUT_OF_RANGE',
        severity: 'warning',
        messageKey: 'validation.virtOvercommitRange',
      })
    }
    if (v.storageBackend === 'odf') {
      warnings.push({
        code: 'VIRT_ODF_NOT_IN_OVE',
        severity: 'warning',
        messageKey: 'warnings.virt.odfNotInOve',
      })
    }
  }

  if (exceedsFixedNodes(config)) {
    warnings.push({
      code: 'WORKLOAD_EXCEEDS_FIXED_NODES',
      severity: 'error',
      messageKey: 'validation.workloadExceedsFixedNodes',
    })
  }

  if (hasVmLargerThanNode(config)) {
    warnings.push({
      code: 'VM_EXCEEDS_NODE',
      severity: 'error',
      messageKey: 'validation.vmExceedsNode',
    })
  }

  return warnings
}

const FIXED_TOPOLOGIES = ['compact-3node', 'sno', 'two-node-arbiter', 'two-node-fencing']

/** These topologies are sized at the Red Hat minimum: check the pods actually fit on it. */
function exceedsFixedNodes(config: ClusterConfig): boolean {
  if (config.mode === 'virtualization' || !FIXED_TOPOLOGIES.includes(config.topology)) return false
  const { totalPods, podCpuMillicores, podMemMiB } = config.workload
  const nodes = calcCluster(config).sizing.masterNodes
  return (
    totalPods > nodes.count * MAX_PODS_PER_NODE ||
    (totalPods * podCpuMillicores) / 1000 > nodes.count * nodes.vcpu * TARGET_UTILIZATION ||
    (totalPods * podMemMiB) / 1024 >
      nodes.count * allocatableRamGB(nodes.ramGB) * TARGET_UTILIZATION
  )
}

/** A VM cannot span nodes: its guest RAM plus overhead must fit on one. */
function hasVmLargerThanNode(config: ClusterConfig): boolean {
  const withOverhead = (vcpu: number, ramGB: number) =>
    ramGB + perVmMemoryOverheadMiB(vcpu, ramGB) / 1024
  if (config.mode === 'virtualization') {
    const virt = config.virt ?? createDefaultVirtConfig()
    const room = allocatableRamGB(virt.nodeShape.ramGB) - KUBEVIRT_INFRA_RAM_PER_NODE_GB
    return virt.vmClasses.some((c) => c.count > 0 && withOverhead(c.vcpu, c.ramGB) > room)
  }
  const { virtEnabled, vmCount, virtAvgVmVcpu, virtAvgVmRamGB } = config.addOns
  return (
    virtEnabled &&
    vmCount > 0 &&
    withOverhead(virtAvgVmVcpu, virtAvgVmRamGB) > allocatableRamGB(config.workload.nodeRamGB)
  )
}
