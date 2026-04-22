import type { VaultStatus, TransitionResult } from '../types/vault.js'

/**
 * Vault status transition matrix.
 * Terminal states (completed, failed, cancelled) have no outgoing transitions.
 * active -> active is allowed as an idempotent no-op.
 */
const TRANSITION_MATRIX: Record<VaultStatus, VaultStatus[]> = {
    active: ['active', 'completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
}

/**
 * Human-readable reason messages for invalid transitions.
 */
const TERMINAL_STATE_REASON = 'Transition rejected: source status is terminal and cannot be changed.'
const INVALID_TRANSITION_REASON = (from: VaultStatus, to: VaultStatus): string =>
    `Transition from '${from}' to '${to}' is not permitted.`

interface TransitionMetrics {
    attempted: number
    succeeded: number
    failed: number
    byPair: Record<string, number>
}

const metrics: TransitionMetrics = {
    attempted: 0,
    succeeded: 0,
    failed: 0,
    byPair: {},
}

function pairKey(from: VaultStatus, to: VaultStatus): string {
    return `${from}->${to}`
}

/**
 * Check whether a transition from one status to another is valid.
 */
export function isValidTransition(from: VaultStatus, to: VaultStatus): boolean {
    return TRANSITION_MATRIX[from].includes(to)
}

/**
 * Get the list of statuses that can be transitioned to from the given status.
 */
export function getAllowedTransitions(status: VaultStatus): VaultStatus[] {
    return [...TRANSITION_MATRIX[status]]
}

/**
 * Validate a transition and return a structured result with an optional reason.
 */
export function validateTransition(
    from: VaultStatus,
    to: VaultStatus
): { valid: boolean; reason?: string } {
    if (isValidTransition(from, to)) {
        return { valid: true }
    }

    const isTerminal = TRANSITION_MATRIX[from].length === 0
    const reason = isTerminal ? TERMINAL_STATE_REASON : INVALID_TRANSITION_REASON(from, to)
    return { valid: false, reason }
}

/**
 * Execute a transition for a specific vault.
 * Performs validation, logs the outcome (no PII), and updates metrics.
 */
export function executeTransition(
    vaultId: string,
    from: VaultStatus,
    to: VaultStatus
): TransitionResult {
    const timestamp = new Date().toISOString()
    metrics.attempted += 1

    const validation = validateTransition(from, to)

    if (!validation.valid) {
        metrics.failed += 1
        const key = pairKey(from, to)
        metrics.byPair[key] = (metrics.byPair[key] || 0) + 1

        console.warn(`[VaultTransition] REJECTED vaultId=${vaultId} from=${from} to=${to} reason="${validation.reason}" timestamp=${timestamp}`)

        return {
            success: false,
            from,
            to,
            vaultId,
            timestamp,
            reason: validation.reason,
        }
    }

    metrics.succeeded += 1
    const key = pairKey(from, to)
    metrics.byPair[key] = (metrics.byPair[key] || 0) + 1

    console.log(`[VaultTransition] ACCEPTED vaultId=${vaultId} from=${from} to=${to} timestamp=${timestamp}`)

    return {
        success: true,
        from,
        to,
        vaultId,
        timestamp,
    }
}

/**
 * Retrieve current transition metrics.
 */
export function getMetrics(): Readonly<TransitionMetrics> {
    return {
        attempted: metrics.attempted,
        succeeded: metrics.succeeded,
        failed: metrics.failed,
        byPair: { ...metrics.byPair },
    }
}

/**
 * Reset transition metrics. Primarily intended for test isolation.
 */
export function resetMetrics(): void {
    metrics.attempted = 0
    metrics.succeeded = 0
    metrics.failed = 0
    metrics.byPair = {}
}
