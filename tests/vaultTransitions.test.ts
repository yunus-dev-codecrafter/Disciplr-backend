import {
    isValidTransition,
    getAllowedTransitions,
    validateTransition,
    executeTransition,
    getMetrics,
    resetMetrics,
} from '../src/services/vaultTransitions.js'
import type { VaultStatus } from '../src/types/vault.js'

describe('Vault Transitions Service', () => {
    let consoleLogSpy: jest.SpyInstance
    let consoleWarnSpy: jest.SpyInstance

    beforeEach(() => {
        resetMetrics()
        consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {})
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
        consoleLogSpy.mockRestore()
        consoleWarnSpy.mockRestore()
    })

    describe('isValidTransition', () => {
        it('should allow active -> active', () => {
            expect(isValidTransition('active', 'active')).toBe(true)
        })

        it('should allow active -> completed', () => {
            expect(isValidTransition('active', 'completed')).toBe(true)
        })

        it('should allow active -> failed', () => {
            expect(isValidTransition('active', 'failed')).toBe(true)
        })

        it('should allow active -> cancelled', () => {
            expect(isValidTransition('active', 'cancelled')).toBe(true)
        })

        it('should deny completed -> active', () => {
            expect(isValidTransition('completed', 'active')).toBe(false)
        })

        it('should deny completed -> failed', () => {
            expect(isValidTransition('completed', 'failed')).toBe(false)
        })

        it('should deny completed -> cancelled', () => {
            expect(isValidTransition('completed', 'cancelled')).toBe(false)
        })

        it('should deny failed -> active', () => {
            expect(isValidTransition('failed', 'active')).toBe(false)
        })

        it('should deny failed -> completed', () => {
            expect(isValidTransition('failed', 'completed')).toBe(false)
        })

        it('should deny failed -> cancelled', () => {
            expect(isValidTransition('failed', 'cancelled')).toBe(false)
        })

        it('should deny cancelled -> active', () => {
            expect(isValidTransition('cancelled', 'active')).toBe(false)
        })

        it('should deny cancelled -> completed', () => {
            expect(isValidTransition('cancelled', 'completed')).toBe(false)
        })

        it('should deny cancelled -> failed', () => {
            expect(isValidTransition('cancelled', 'failed')).toBe(false)
        })

        it('should deny terminal self-transitions (completed -> completed)', () => {
            expect(isValidTransition('completed', 'completed')).toBe(false)
        })

        it('should deny terminal self-transitions (failed -> failed)', () => {
            expect(isValidTransition('failed', 'failed')).toBe(false)
        })

        it('should deny terminal self-transitions (cancelled -> cancelled)', () => {
            expect(isValidTransition('cancelled', 'cancelled')).toBe(false)
        })
    })

    describe('getAllowedTransitions', () => {
        it('should return all statuses for active', () => {
            const allowed = getAllowedTransitions('active')
            expect(allowed).toEqual(['active', 'completed', 'failed', 'cancelled'])
        })

        it('should return empty array for completed', () => {
            const allowed = getAllowedTransitions('completed')
            expect(allowed).toEqual([])
        })

        it('should return empty array for failed', () => {
            const allowed = getAllowedTransitions('failed')
            expect(allowed).toEqual([])
        })

        it('should return empty array for cancelled', () => {
            const allowed = getAllowedTransitions('cancelled')
            expect(allowed).toEqual([])
        })

        it('should return a copy (mutating does not affect internal state)', () => {
            const allowed = getAllowedTransitions('active')
            allowed.push('invalid' as VaultStatus)
            expect(getAllowedTransitions('active')).toEqual(['active', 'completed', 'failed', 'cancelled'])
        })
    })

    describe('validateTransition', () => {
        it('should return valid=true for allowed transitions', () => {
            const result = validateTransition('active', 'completed')
            expect(result.valid).toBe(true)
            expect(result.reason).toBeUndefined()
        })

        it('should return valid=false with reason for terminal source', () => {
            const result = validateTransition('completed', 'active')
            expect(result.valid).toBe(false)
            expect(result.reason).toContain('terminal')
        })

        it('should return valid=false with reason for disallowed non-terminal transition', () => {
            // All transitions from active are allowed, so we test from a terminal state
            const result = validateTransition('failed', 'completed')
            expect(result.valid).toBe(false)
            expect(result.reason).toContain("not permitted")
        })
    })

    describe('executeTransition', () => {
        it('should succeed for valid transition and log to console', () => {
            const result = executeTransition('vault-123', 'active', 'completed')

            expect(result.success).toBe(true)
            expect(result.from).toBe('active')
            expect(result.to).toBe('completed')
            expect(result.vaultId).toBe('vault-123')
            expect(result.timestamp).toMatch(/\d{4}-\d{2}-\d{2}T/)
            expect(result.reason).toBeUndefined()

            expect(consoleLogSpy).toHaveBeenCalledTimes(1)
            expect(consoleLogSpy).toHaveBeenCalledWith(
                expect.stringContaining('[VaultTransition] ACCEPTED')
            )
        })

        it('should fail for invalid transition and warn to console', () => {
            const result = executeTransition('vault-456', 'completed', 'active')

            expect(result.success).toBe(false)
            expect(result.from).toBe('completed')
            expect(result.to).toBe('active')
            expect(result.vaultId).toBe('vault-456')
            expect(result.reason).toContain('terminal')

            expect(consoleWarnSpy).toHaveBeenCalledTimes(1)
            expect(consoleWarnSpy).toHaveBeenCalledWith(
                expect.stringContaining('[VaultTransition] REJECTED')
            )
        })

        it('should include vaultId in log without PII', () => {
            executeTransition('vault-789', 'active', 'failed')
            const logCall = consoleLogSpy.mock.calls[0][0] as string
            expect(logCall).toContain('vaultId=vault-789')
            expect(logCall).not.toContain('creator')
            expect(logCall).not.toContain('amount')
            expect(logCall).not.toContain('destination')
        })
    })

    describe('metrics', () => {
        it('should track attempted transitions', () => {
            executeTransition('v1', 'active', 'completed')
            executeTransition('v2', 'completed', 'active')
            const m = getMetrics()
            expect(m.attempted).toBe(2)
        })

        it('should track succeeded transitions', () => {
            executeTransition('v1', 'active', 'completed')
            executeTransition('v2', 'active', 'failed')
            const m = getMetrics()
            expect(m.succeeded).toBe(2)
        })

        it('should track failed transitions', () => {
            executeTransition('v1', 'completed', 'active')
            executeTransition('v2', 'failed', 'cancelled')
            const m = getMetrics()
            expect(m.failed).toBe(2)
        })

        it('should track counts by pair', () => {
            executeTransition('v1', 'active', 'completed')
            executeTransition('v2', 'active', 'completed')
            executeTransition('v3', 'active', 'failed')
            executeTransition('v4', 'completed', 'active')

            const m = getMetrics()
            expect(m.byPair['active->completed']).toBe(2)
            expect(m.byPair['active->failed']).toBe(1)
            expect(m.byPair['completed->active']).toBe(1)
        })

        it('should reset metrics to zero', () => {
            executeTransition('v1', 'active', 'completed')
            expect(getMetrics().attempted).toBe(1)
            resetMetrics()
            const m = getMetrics()
            expect(m.attempted).toBe(0)
            expect(m.succeeded).toBe(0)
            expect(m.failed).toBe(0)
            expect(Object.keys(m.byPair)).toHaveLength(0)
        })

        it('should return a copy of metrics that cannot mutate internal state', () => {
            executeTransition('v1', 'active', 'completed')
            const m = getMetrics()
            m.byPair['active->completed'] = 999
            expect(getMetrics().byPair['active->completed']).toBe(1)
        })
    })

    describe('complete transition table coverage', () => {
        const statuses: VaultStatus[] = ['active', 'completed', 'failed', 'cancelled']
        const expectedValid: [VaultStatus, VaultStatus][] = [
            ['active', 'active'],
            ['active', 'completed'],
            ['active', 'failed'],
            ['active', 'cancelled'],
        ]

        it('covers every permutation in the 4x4 transition table', () => {
            for (const from of statuses) {
                for (const to of statuses) {
                    const isExpectedValid = expectedValid.some(
                        ([eFrom, eTo]) => eFrom === from && eTo === to
                    )
                    expect(isValidTransition(from, to)).toBe(isExpectedValid)
                }
            }
        })
    })
})
