import { describe, it, expect } from 'vitest'
import { validateInputs } from './validation'
import { calcCluster } from './calculators'
import { createDefaultClusterConfig, createDefaultVirtConfig } from './defaults'
import { buildWarningsCsv } from '../composables/useCsvExport'
import type { ClusterConfig, TopologyType } from './types'

const cfg = (topology: TopologyType, pods = 10): ClusterConfig => {
  const c = createDefaultClusterConfig(0)
  return {
    ...c,
    topology,
    workload: { ...c.workload, totalPods: pods, podCpuMillicores: 500, podMemMiB: 512 },
  }
}
const codes = (c: ClusterConfig) => validateInputs(c).map((w) => w.code)

// Same formula as workers (70% target, hardware-sizing.md 3.2) on the fixed Red Hat minimum nodes.
// Compact: 3 x 4 vCPU x 0.7 = 8.4 vCPU -> 16 pods x 500m = 8 fit, 17 = 8.5 do not.
describe('fixed-size topologies', () => {
  it('flag a workload beyond the minimum nodes', () => {
    expect(codes(cfg('compact-3node', 16))).not.toContain('WORKLOAD_EXCEEDS_FIXED_NODES')
    expect(codes(cfg('compact-3node', 17))).toContain('WORKLOAD_EXCEEDS_FIXED_NODES')
    for (const t of ['sno', 'two-node-arbiter', 'two-node-fencing'] as const)
      expect(codes(cfg(t, 1000))).toContain('WORKLOAD_EXCEEDS_FIXED_NODES')
    expect(codes(cfg('standard-ha', 1000))).not.toContain('WORKLOAD_EXCEEDS_FIXED_NODES')
  })
})

// 512 GB node: allocatable 479.64 GB (section 3.1) - 2 GB KubeVirt = 477.64 GB for one VM + its overhead.
describe('VM larger than a node', () => {
  const virt = (ramGB: number) => {
    const v = createDefaultVirtConfig()
    return {
      ...cfg('standard-ha'),
      mode: 'virtualization' as const,
      virt: {
        ...v,
        nodeShape: { physicalCores: 64, threadsPerCore: 2, ramGB: 512 },
        vmClasses: [{ id: 'x', name: 'big', vcpu: 8, ramGB, diskGB: 100, count: 2 }],
      },
    }
  }
  it('is an error in virtualization mode', () => {
    expect(codes(virt(470))).not.toContain('VM_EXCEEDS_NODE')
    expect(codes(virt(477))).toContain('VM_EXCEEDS_NODE')
    expect(codes(virt(2048))).toContain('VM_EXCEEDS_NODE')
  })
  it('is an error for the virt add-on too', () => {
    const c = cfg('standard-ha')
    c.addOns = { ...c.addOns, virtEnabled: true, virtAvgVmRamGB: 64 } // node: 32 GB
    expect(codes(c)).toContain('VM_EXCEEDS_NODE')
  })
})

describe('control plane and infra sizing include add-on workers', () => {
  it('150 VMs of 8 GB on 32 GB nodes (64 virt workers): control plane 8 / 32, infra 8 / 48', () => {
    const c = cfg('standard-ha')
    c.addOns = {
      ...c.addOns,
      virtEnabled: true,
      vmCount: 150,
      vmsPerWorker: 10,
      infraNodesEnabled: true,
    }
    const { sizing } = calcCluster(c)
    expect(sizing.virtWorkerNodes?.count).toBeGreaterThan(24)
    expect(sizing.virtWorkerNodes?.count).toBeLessThanOrEqual(115)
    expect([sizing.masterNodes.vcpu, sizing.masterNodes.ramGB]).toEqual([8, 32])
    expect([sizing.infraNodes?.vcpu, sizing.infraNodes?.ramGB]).toEqual([8, 48])
  })
})

describe('warnings in exports', () => {
  it('CSV lists them with their severity', () => {
    expect(buildWarningsCsv([{ severity: 'error', text: 'a, "b"' }])).toBe(
      'Severity,Message\nerror,"a, ""b"""',
    )
  })
})
