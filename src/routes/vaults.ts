import { Router } from 'express'
import { db, updateAnalyticsSummary, initializeDatabase } from '../db/database.js'
import type { Vault, VaultStatusUpdate, VaultStatus } from '../types/vault.js'
import { VAULT_STATUSES } from '../types/vault.js'
import { validateTransition, executeTransition } from '../services/vaultTransitions.js'

export const vaultsRouter = Router()

// Initialize database on first request
let dbInitialized = false

function ensureDbInitialized() {
  if (!dbInitialized) {
    initializeDatabase()
    dbInitialized = true
  }
}

// Convert DB row to Vault object
function rowToVault(row: Record<string, unknown>): Vault {
  return {
    id: row.id as string,
    creator: row.creator as string,
    amount: row.amount as string,
    startTimestamp: row.start_timestamp as string,
    endTimestamp: row.end_timestamp as string,
    successDestination: row.success_destination as string,
    failureDestination: row.failure_destination as string,
    status: row.status as Vault['status'],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }
}

/**
 * GET /api/vaults
 * Get all vaults
 */
vaultsRouter.get('/', (_req, res) => {
  ensureDbInitialized()
  try {
    const rows = db.prepare('SELECT * FROM vaults ORDER BY created_at DESC').all() as Record<string, unknown>[]
    const vaults = rows.map(rowToVault)
    res.json({ vaults })
  } catch (error) {
    console.error('Error fetching vaults:', error)
    res.status(500).json({ error: 'Failed to fetch vaults' })
  }
})

/**
 * POST /api/vaults
 * Create a new vault
 */
vaultsRouter.post('/', (req, res) => {
  ensureDbInitialized()
  const {
    creator,
    amount,
    endTimestamp,
    successDestination,
    failureDestination,
  } = req.body as Record<string, string>

  if (!creator || !amount || !endTimestamp || !successDestination || !failureDestination) {
    res.status(400).json({
      error: 'Missing required fields: creator, amount, endTimestamp, successDestination, failureDestination',
    })
    return
  }

  try {
    const id = `vault-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    const startTimestamp = new Date().toISOString()
    const now = startTimestamp
    const status: Vault['status'] = 'active'

    db.prepare(`
      INSERT INTO vaults (id, creator, amount, start_timestamp, end_timestamp, success_destination, failure_destination, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, creator, amount, startTimestamp, endTimestamp, successDestination, failureDestination, status, now, now)

    // Update analytics summary
    updateAnalyticsSummary()

    const vault: Vault = {
      id,
      creator,
      amount,
      startTimestamp,
      endTimestamp,
      successDestination,
      failureDestination,
      status,
      createdAt: now,
      updatedAt: now,
    }

    res.status(201).json(vault)
  } catch (error) {
    console.error('Error creating vault:', error)
    res.status(500).json({ error: 'Failed to create vault' })
  }
})

/**
 * GET /api/vaults/:id
 * Get a specific vault by ID
 */
vaultsRouter.get('/:id', (req, res) => {
  ensureDbInitialized()
  try {
    const row = db.prepare('SELECT * FROM vaults WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined

    if (!row) {
      res.status(404).json({ error: 'Vault not found' })
      return
    }

    res.json(rowToVault(row))
  } catch (error) {
    console.error('Error fetching vault:', error)
    res.status(500).json({ error: 'Failed to fetch vault' })
  }
})

/**
 * PATCH /api/vaults/:id
 * Update vault status (e.g., mark as completed or failed)
 */
vaultsRouter.patch('/:id', (req, res) => {
  ensureDbInitialized()
  const { status } = req.body as VaultStatusUpdate

  if (!status || !VAULT_STATUSES.includes(status)) {
    res.status(400).json({
      error: `Invalid status. Must be one of: ${VAULT_STATUSES.join(', ')}`,
    })
    return
  }

  try {
    const vaultRow = db.prepare('SELECT * FROM vaults WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined

    if (!vaultRow) {
      res.status(404).json({ error: 'Vault not found' })
      return
    }

    const currentStatus = vaultRow.status as VaultStatus
    const validation = validateTransition(currentStatus, status)

    if (!validation.valid) {
      executeTransition(req.params.id, currentStatus, status)
      res.status(409).json({
        error: validation.reason,
        currentStatus,
        requestedStatus: status,
      })
      return
    }

    const now = new Date().toISOString()
    db.prepare(`
      UPDATE vaults SET status = ?, updated_at = ? WHERE id = ?
    `).run(status, now, req.params.id)

    // Update analytics summary
    updateAnalyticsSummary()

    // Log successful transition with metrics
    executeTransition(req.params.id, currentStatus, status)

    const row = db.prepare('SELECT * FROM vaults WHERE id = ?').get(req.params.id) as Record<string, unknown>
    res.json(rowToVault(row))
  } catch (error) {
    console.error('Error updating vault:', error)
    res.status(500).json({ error: 'Failed to update vault' })
  }
})

/**
 * DELETE /api/vaults/:id
 * Delete a vault
 */
vaultsRouter.delete('/:id', (req, res) => {
  ensureDbInitialized()
  try {
    const result = db.prepare('DELETE FROM vaults WHERE id = ?').run(req.params.id)

    if (result.changes === 0) {
      res.status(404).json({ error: 'Vault not found' })
      return
    }

    // Update analytics summary
    updateAnalyticsSummary()

    res.status(204).send()
  } catch (error) {
    console.error('Error deleting vault:', error)
    res.status(500).json({ error: 'Failed to delete vault' })
  }
})
