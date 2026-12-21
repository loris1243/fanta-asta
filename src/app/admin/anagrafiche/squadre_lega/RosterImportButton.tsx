'use client'

import { useState } from 'react'
import {
  AlertCircle,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react'

import { importTeamRoster } from '../../../actions/admin'
import { parseRosterCsv, type RosterCsvRow } from '../../../../lib/rosterCsv'

interface ImportResult {
  inserted: number
  totalCost: number
  remainingBudget: number
}

interface RosterImportButtonProps {
  teamId: string
  teamName: string
  onImported: (result: ImportResult) => void
}

export default function RosterImportButton({
  teamId,
  teamName,
  onImported,
}: RosterImportButtonProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [rows, setRows] = useState<RosterCsvRow[]>([])
  const [fileName, setFileName] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isImporting, setIsImporting] = useState(false)

  const totalCost = rows.reduce((total, row) => total + row.price, 0)

  const closeDialog = () => {
    if (isImporting) return
    setIsOpen(false)
    setRows([])
    setFileName('')
    setErrorMessage(null)
  }

  const handleFileUpload = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0]
    if (!file) return

    setErrorMessage(null)
    setRows([])
    setFileName('')

    try {
      setRows(parseRosterCsv(await file.text()))
      setFileName(file.name)
    } catch (error) {
      console.error('Errore lettura CSV rose:', error)
      setErrorMessage(
        error instanceof Error ? error.message : 'Impossibile leggere il CSV.'
      )
    } finally {
      event.target.value = ''
    }
  }

  const handleImport = async () => {
    if (rows.length === 0) return

    const confirmed = window.confirm(
      `La rosa attuale di "${teamName}" verrà sostituita completamente. ` +
      `Il budget residuo sarà ricalcolato dal budget iniziale meno il costo totale di ${totalCost} FM. Continuare?`
    )
    if (!confirmed) return

    setIsImporting(true)
    setErrorMessage(null)

    try {
      const result = await importTeamRoster(teamId, rows)

      if (!result.success) {
        setErrorMessage(result.error)
        return
      }

      onImported({
        inserted: result.inserted,
        totalCost: result.totalCost,
        remainingBudget: result.remainingBudget,
      })
      setIsOpen(false)
      setRows([])
      setFileName('')
    } catch (error) {
      console.error('Errore importazione rosa:', error)
      setErrorMessage(
        error instanceof Error ? error.message : 'Errore durante l’importazione.'
      )
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setErrorMessage(null)
          setIsOpen(true)
        }}
        aria-label={`Importa rosa per ${teamName}`}
        title={`Importa rosa per ${teamName}`}
        className="w-6 h-6 rounded-lg flex items-center justify-center text-muted-2 hover:text-primary hover:bg-primary/10"
      >
        <Upload className="w-3.5 h-3.5" />
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeDialog()
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="roster-import-title"
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border bg-surface-elevated p-5 shadow-2xl md:p-7"
          >
            <header className="mb-5 flex items-start justify-between gap-4">
              <div>
                <p className="mb-1 text-[10px] font-black uppercase tracking-[0.18em] text-primary">
                  Importazione rosa
                </p>
                <h2
                  id="roster-import-title"
                  className="text-xl font-black text-white"
                >
                  {teamName}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Carica il CSV e controlla i dati prima di sostituire la rosa.
                </p>
              </div>
              <button
                type="button"
                onClick={closeDialog}
                disabled={isImporting}
                aria-label="Chiudi"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-surface-hover hover:text-white disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            {errorMessage && (
              <div className="mb-4 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
                <p role="alert" className="text-xs text-danger">
                  {errorMessage}
                </p>
              </div>
            )}

            <label className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border-strong bg-background/40 p-5 text-center transition hover:border-primary/60 hover:bg-primary/5">
              <Upload className="mb-2 h-7 w-7 text-primary" />
              <span className="text-sm font-bold text-white">
                {fileName || 'Seleziona un file CSV'}
              </span>
              <span className="mt-1 text-xs text-muted">
                Separato da punto e virgola; colonne Ruolo, Nome, Squadra e Costo
                d’acquisto
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileUpload}
                disabled={isImporting}
                className="hidden"
              />
            </label>

            <p className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-relaxed text-muted">
              L’importazione sostituisce l’intera rosa e ricalcola il budget
              residuo dal budget iniziale meno il costo totale. I giocatori
              devono essere presenti nel listone e non assegnati a un’altra
              squadra.
            </p>

            {rows.length > 0 && (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white">
                    {rows.length} giocatori · {totalCost} FM totali
                  </span>
                  <span className="text-muted">Anteprima CSV</span>
                </div>
                <div className="max-h-56 overflow-auto rounded-xl border border-border">
                  <table className="w-full min-w-[480px] text-left text-xs">
                    <thead className="sticky top-0 bg-surface">
                      <tr className="text-[10px] uppercase tracking-wider text-muted">
                        <th className="px-3 py-2.5">Ruolo</th>
                        <th className="px-3 py-2.5">Nome</th>
                        <th className="px-3 py-2.5">Squadra</th>
                        <th className="px-3 py-2.5 text-right">Costo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {rows.map((row, index) => (
                        <tr key={`${row.name}-${index}`} className="text-white">
                          <td className="px-3 py-2">{row.role}</td>
                          <td className="px-3 py-2 font-semibold">{row.name}</td>
                          <td className="px-3 py-2 text-muted">{row.team}</td>
                          <td className="px-3 py-2 text-right">{row.price} FM</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleImport}
              disabled={rows.length === 0 || isImporting}
              className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isImporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
              {isImporting
                ? 'Importazione in corso...'
                : 'Importa e sostituisci rosa'}
            </button>
          </section>
        </div>
      )}
    </>
  )
}
